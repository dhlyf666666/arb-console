/**
 * 管控端 Zustand 细粒度实时遥测状态仓（带 `requestAnimationFrame` 16ms 多帧顺序合并缓冲队列与单调时间戳防回退门禁）。
 * 严守两项核心不变量：
 * 1. 零丢帧：同一 16ms 渲染周期内到达的多个不同 `_partial` 增量帧按到达顺序逐一归并。
 * 2. 单调性（Monotonic Snapshot Guard）：慢速 HTTP `/api/state` 响应绝不允许覆盖在途期间已到达的更新 WS 状态帧。
 */

import { create } from 'zustand';
import type { DashboardStatePayload } from '../types/domain';

export interface SnapshotApplyOptions {
  requestWsSeq?: number;
  requestStartedAtMs?: number;
}

export interface AdminTelemetryStoreState {
  snapshot: DashboardStatePayload | null;
  lastFrameAtMs: number;
  lastWsFrameAtMs: number;
  wsSeq: number;
  applyFullSnapshot: (next: DashboardStatePayload, opts?: SnapshotApplyOptions) => void;
  applyMergedFrame: (patch: Partial<DashboardStatePayload>) => void;
  resetTelemetry: () => void;
}

interface SnapshotWatermark {
  timestampMs: number | null;
  configVersion: number | null;
  marketUpdatesTotal: number | null;
}

/**
 * 提取快照或增量帧的单调水位线（显式快照时间戳、配置版本与累计行情更新计数）。
 */
export function extractAdminSnapshotWatermark(
  snap: Partial<DashboardStatePayload> | null | undefined
): SnapshotWatermark {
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

/**
 * 判断候选快照水位是否严格落后于当前已水合的遥测状态。
 */
function isWatermarkOlder(incoming: SnapshotWatermark, current: SnapshotWatermark): boolean {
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

/**
 * 当慢速 HTTP 全量快照晚于更新的 WS 增量帧返回时，仅回填当前尚未水合（`undefined`）的顶层切片，绝不回退已有新数据。
 */
function backfillMissingSlicesOnly(
  newerCurrent: DashboardStatePayload,
  staleFull: DashboardStatePayload
): DashboardStatePayload {
  const merged: Record<string, unknown> = { ...staleFull };
  for (const [k, v] of Object.entries(newerCurrent)) {
    if (v !== undefined) {
      merged[k] = v;
    }
  }
  return merged as unknown as DashboardStatePayload;
}

/**
 * 将后端全量或 `_partial: true` 增量帧无损合并入既有全景状态（顶层与嵌套域细粒度合并并拦截乱序旧帧）。
 */
export function mergeTelemetryFrame(
  prev: DashboardStatePayload | null,
  incoming: Partial<DashboardStatePayload>
): DashboardStatePayload {
  if (!prev) {
    return incoming as DashboardStatePayload;
  }
  const prevWm = extractAdminSnapshotWatermark(prev);
  const incWm = extractAdminSnapshotWatermark(incoming);
  if (isWatermarkOlder(incWm, prevWm)) {
    return prev;
  }
  if (!incoming._partial) {
    return incoming as DashboardStatePayload;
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
  patch: Partial<DashboardStatePayload>;
  mergeFn: (prev: DashboardStatePayload | null, next: Partial<DashboardStatePayload>) => DashboardStatePayload;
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

export const useAdminTelemetryStore = create<AdminTelemetryStoreState>((set) => ({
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
      const curWm = extractAdminSnapshotWatermark(cur.snapshot);
      const nextWm = extractAdminSnapshotWatermark(next);
      if (wsAdvancedInFlight || isWatermarkOlder(nextWm, curWm)) {
        return {
          snapshot: backfillMissingSlicesOnly(cur.snapshot, next),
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
        snapshot: mergeTelemetryFrame(cur.snapshot, patch),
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
 * 将高频 WebSocket JSON 增量帧排入有序 `pendingPatches` 队列，在下一动画帧一次性按序合并提交。
 */
export function enqueueCoalescedAdminWsFrame(
  patch: Partial<DashboardStatePayload>,
  customMerge?: (prev: DashboardStatePayload | null, next: Partial<DashboardStatePayload>) => DashboardStatePayload
): void {
  pendingPatches.push({
    patch,
    mergeFn: customMerge || mergeTelemetryFrame,
  });
  if (rafHandle !== null) return;

  const flush = () => {
    rafHandle = null;
    if (pendingPatches.length === 0) return;
    const batch = pendingPatches;
    pendingPatches = [];

    useAdminTelemetryStore.setState((cur) => {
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
