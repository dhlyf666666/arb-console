/**
 * 观测台只读 Zustand 细粒度实时遥测状态仓（带 `requestAnimationFrame` 16ms 多帧顺序合并缓冲队列与单调时间戳防回退门禁）。
 * 严守两项核心不变量：
 * 1. 零丢帧：同一 16ms 渲染周期内到达的多个不同 `_partial` 增量帧按到达顺序逐一合并。
 * 2. 单调性（Monotonic Snapshot Guard）：慢速 HTTP `/api/desk/state` 响应绝不允许覆盖更新的 WS 状态帧。
 */

import { create } from 'zustand';
import type { DeskStatePayload } from '../types/deskDomain';

export interface DeskSnapshotApplyOptions {
  requestWsSeq?: number;
  requestStartedAtMs?: number;
}

export interface DeskTelemetryStoreState {
  snapshot: DeskStatePayload | null;
  lastFrameAtMs: number;
  lastWsFrameAtMs: number;
  wsSeq: number;
  applyFullSnapshot: (next: DeskStatePayload, opts?: DeskSnapshotApplyOptions) => void;
  applyMergedFrame: (patch: Partial<DeskStatePayload>) => void;
  resetTelemetry: () => void;
}

interface DeskSnapshotWatermark {
  timestampMs: number | null;
  configVersion: number | null;
  marketUpdatesTotal: number | null;
}

/**
 * 提取观测快照或增量帧的单调水位线（显式时间戳、配置版本与累计行情更新数）。
 */
export function extractDeskSnapshotWatermark(
  snap: Partial<DeskStatePayload> | null | undefined
): DeskSnapshotWatermark {
  if (!snap) {
    return { timestampMs: null, configVersion: null, marketUpdatesTotal: null };
  }
  const explicitTs = snap.timestamp_ms ?? snap.snapshot_at_ms ?? snap.generated_at_ms;
  let maxDomainTs =
    typeof explicitTs === 'number' && Number.isFinite(explicitTs) && explicitTs > 0
      ? explicitTs
      : null;

  const observeTs = (val: number | undefined | null) => {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      maxDomainTs = maxDomainTs === null ? val : Math.max(maxDomainTs, val);
    }
  };
  if (maxDomainTs === null) {
    for (const b of snap.books ?? []) observeTs(b.timestamp_ms);
    for (const ex of snap.recent_executions ?? []) observeTs(ex.timestamp_ms);
    for (const op of snap.recent_opportunities ?? []) observeTs(op.detected_at_ms);
    observeTs(snap.exchange_ledger?.last_synced_at_ms);
  }

  const cfgVer = snap.stats?.config_version;
  const updates = snap.stats?.market_updates_total;
  return {
    timestampMs: maxDomainTs,
    configVersion: typeof cfgVer === 'number' && Number.isFinite(cfgVer) ? cfgVer : null,
    marketUpdatesTotal: typeof updates === 'number' && Number.isFinite(updates) ? updates : null,
  };
}

function isDeskWatermarkOlder(incoming: DeskSnapshotWatermark, current: DeskSnapshotWatermark): boolean {
  if (
    incoming.timestampMs !== null &&
    current.timestampMs !== null &&
    incoming.timestampMs < current.timestampMs
  ) {
    return true;
  }
  if (
    incoming.configVersion !== null &&
    current.configVersion !== null &&
    incoming.configVersion < current.configVersion
  ) {
    return true;
  }
  if (
    incoming.marketUpdatesTotal !== null &&
    current.marketUpdatesTotal !== null &&
    incoming.marketUpdatesTotal < current.marketUpdatesTotal
  ) {
    return true;
  }
  return false;
}

function backfillDeskMissingSlicesOnly(
  newerCurrent: DeskStatePayload,
  staleFull: DeskStatePayload
): DeskStatePayload {
  const merged: Record<string, unknown> = { ...staleFull };
  for (const [k, v] of Object.entries(newerCurrent)) {
    if (v !== undefined) {
      merged[k] = v;
    }
  }
  return merged as unknown as DeskStatePayload;
}

export function mergeDeskTelemetryFrame(
  prev: DeskStatePayload | null,
  incoming: Partial<DeskStatePayload>
): DeskStatePayload {
  if (!prev) {
    return incoming as DeskStatePayload;
  }
  const prevWm = extractDeskSnapshotWatermark(prev);
  const incWm = extractDeskSnapshotWatermark(incoming);
  if (isDeskWatermarkOlder(incWm, prevWm)) {
    return prev;
  }
  if (!incoming._partial) {
    return incoming as DeskStatePayload;
  }
  return {
    ...prev,
    ...incoming,
    stats: incoming.stats ? { ...prev.stats, ...incoming.stats } : prev.stats,
    risk: incoming.risk ? { ...prev.risk, ...incoming.risk } : prev.risk,
    fleet: incoming.fleet ? { ...prev.fleet, ...incoming.fleet } : prev.fleet,
    cluster: incoming.cluster ? { ...prev.cluster, ...incoming.cluster } : prev.cluster,
    treasury: incoming.treasury ? { ...prev.treasury, ...incoming.treasury } : prev.treasury,
    subscriptions: incoming.subscriptions
      ? { ...prev.subscriptions, ...incoming.subscriptions }
      : prev.subscriptions,
  };
}

let pendingPatches: Array<{
  patch: Partial<DeskStatePayload>;
  mergeFn: (prev: DeskStatePayload | null, next: Partial<DeskStatePayload>) => DeskStatePayload;
}> = [];
let rafHandle: number | ReturnType<typeof setTimeout> | null = null;
let rafIsAnimationFrame = false;

function cancelScheduledFlush(): void {
  if (rafHandle === null) return;
  if (
    rafIsAnimationFrame &&
    typeof window !== 'undefined' &&
    typeof window.cancelAnimationFrame === 'function'
  ) {
    window.cancelAnimationFrame(rafHandle as number);
  } else {
    clearTimeout(rafHandle as ReturnType<typeof setTimeout>);
  }
  rafHandle = null;
}

export const useDeskTelemetryStore = create<DeskTelemetryStoreState>((set) => ({
  snapshot: null,
  lastFrameAtMs: 0,
  lastWsFrameAtMs: 0,
  wsSeq: 0,
  applyFullSnapshot: (next, opts) =>
    set((cur) => {
      if (!cur.snapshot) {
        return {
          snapshot: next,
          lastFrameAtMs: Date.now(),
        };
      }
      const wsAdvancedInFlight =
        (opts?.requestWsSeq !== undefined && cur.wsSeq > opts.requestWsSeq) ||
        (opts?.requestStartedAtMs !== undefined && cur.lastWsFrameAtMs > opts.requestStartedAtMs);
      const curWm = extractDeskSnapshotWatermark(cur.snapshot);
      const nextWm = extractDeskSnapshotWatermark(next);
      if (wsAdvancedInFlight || isDeskWatermarkOlder(nextWm, curWm)) {
        return {
          snapshot: backfillDeskMissingSlicesOnly(cur.snapshot, next),
        };
      }
      return {
        snapshot: next,
        lastFrameAtMs: Date.now(),
      };
    }),
  applyMergedFrame: (patch) =>
    set((cur) => {
      const now = Date.now();
      return {
        snapshot: mergeDeskTelemetryFrame(cur.snapshot, patch),
        lastFrameAtMs: now,
        lastWsFrameAtMs: now,
        wsSeq: cur.wsSeq + 1,
      };
    }),
  resetTelemetry: () => {
    cancelScheduledFlush();
    pendingPatches = [];
    set({
      snapshot: null,
      lastFrameAtMs: 0,
      lastWsFrameAtMs: 0,
      wsSeq: 0,
    });
  },
}));

/**
 * 将高频观测 WebSocket JSON 增量帧排入有序队列，在下一 16ms 动画帧按序无损合并提交。
 */
export function enqueueCoalescedDeskWsFrame(
  patch: Partial<DeskStatePayload>,
  customMerge?: (prev: DeskStatePayload | null, next: Partial<DeskStatePayload>) => DeskStatePayload
): void {
  pendingPatches.push({
    patch,
    mergeFn: customMerge || mergeDeskTelemetryFrame,
  });
  if (rafHandle !== null) return;

  const flush = () => {
    rafHandle = null;
    if (pendingPatches.length === 0) return;
    const batch = pendingPatches;
    pendingPatches = [];

    useDeskTelemetryStore.setState((cur) => {
      let next = cur.snapshot;
      for (const item of batch) {
        next = item.mergeFn(next, item.patch);
      }
      const now = Date.now();
      return {
        snapshot: next,
        lastFrameAtMs: now,
        lastWsFrameAtMs: now,
        wsSeq: cur.wsSeq + batch.length,
      };
    });
  };

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    rafIsAnimationFrame = true;
    rafHandle = window.requestAnimationFrame(flush);
  } else {
    rafIsAnimationFrame = false;
    rafHandle = setTimeout(flush, 16);
  }
}
