/**
 * 双端共享实时遥测状态仓底座（有界单槽原地合并缓冲区 + `boot_epoch_id / snapshot_seq / generated_at_ms` 权威单调门禁）。
 * 核心守恒与活性不变量：
 * 1. 进程重启自愈（Boot Epoch Reset）：当 `incoming.boot_epoch_id` 与当前已水合 `boot_epoch_id` 不一致时，
 *    立即重置旧水位接纳新纪元状态并通知上层触发全量 HTTP 重水合，根治后端重启后计数器归零引发的永久假活冻结。
 * 2. 切页零丢帧（Authoritative Sequence Guard）：同一 `boot_epoch_id` 内只要新旧帧均携带 `snapshot_seq`，
 *    唯一以 `incoming.snapshot_seq < current.snapshot_seq` 判定乱序旧帧，严禁退回从 `books[]` 或 `exchange_ledger` 拼凑时间水位。
 * 3. `O(1)` 恒定内存（Single-Slot Coalescing Buffer）：彻底废除无界 `pendingPatches` 数组；无论后台标签页 `rAF` 暂停多久、
 *    涌入多少万帧，始终原地归并至唯一 `stagedSnapshot` 槽位（槽位数恒为 `0` 或 `1`），配合 `document.hidden` / 100ms 兜底定时器
 *    与 `visibilitychange` 切回前台瞬间 `O(1)` 单次原子提交，实现零卡顿、零丢字段、零 OOM。
 */

import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { SharedTelemetryStateView } from '../types/shared';

export const TELEMETRY_BG_FALLBACK_FLUSH_MS = 100;

export interface TelemetrySnapshotApplyOptions {
  requestWsSeq?: number;
  requestStartedAtMs?: number;
}

export interface TelemetryWatermark {
  bootEpochId: string | null;
  snapshotSeq: number | null;
  generatedAtMs: number | null;
  configVersion: number | null;
  marketUpdatesTotal: number | null;
}

export interface TelemetryStoreState<TState extends SharedTelemetryStateView> {
  snapshot: TState | null;
  lastFrameAtMs: number;
  lastWsFrameAtMs: number;
  lastHeartbeatAtMs: number;
  wsSeq: number;
  applyFullSnapshot: (next: TState, opts?: TelemetrySnapshotApplyOptions) => void;
  applyMergedFrame: (patch: Partial<TState>) => void;
  resetTelemetry: () => void;
}

export interface TelemetryCoalescerDiagnostics {
  /** 当前挂起缓冲区占用的槽位数量：恒为 0 或 1，绝不随入队帧数线性增长。 */
  pendingSlotCount: 0 | 1;
  /** 当前唯一合并槽位中已原地折叠的累计帧数（尚未刷入 Zustand state）。 */
  coalescedFramesInSlot: number;
}

const ENVELOPE_ONLY_KEYS = new Set([
  '_heartbeat',
  '_partial',
  '_view',
  'op',
  'type',
  'ping',
  'pong',
  'boot_epoch_id',
  'snapshot_seq',
  'generated_at_ms',
  'timestamp_ms',
  'snapshot_at_ms',
]);

/**
 * 严格充要判定下行 JSON 对象是否为不含任何业务切片的纯保活心跳/信封控制帧：
 * 仅当对象非空且全部键名均属于 `ENVELOPE_ONLY_KEYS` 时才返回 `true`；
 * 只要夹带 `risk`、`stats` 等任何业务切片键（即使同时携带 `_heartbeat: true`），一律返回 `false` 走常规业务归并，严防熔断告警丢失。
 */
export function isHeartbeatOnlyTelemetryFrame(
  frame: Record<string, unknown> | null | undefined
): boolean {
  if (!frame || typeof frame !== 'object') return false;
  const keys = Object.keys(frame);
  return keys.length > 0 && keys.every((k) => ENVELOPE_ONLY_KEYS.has(k));
}

/**
 * 提取顶层权威单调水位信封（严禁从被视图裁剪的 `books[]`、`recent_executions[]` 或 `exchange_ledger` 拼凑水位）。
 */
export function extractTelemetryWatermark(
  snap: Partial<SharedTelemetryStateView> | null | undefined
): TelemetryWatermark {
  if (!snap) {
    return {
      bootEpochId: null,
      snapshotSeq: null,
      generatedAtMs: null,
      configVersion: null,
      marketUpdatesTotal: null,
    };
  }
  const rawEpoch = typeof snap.boot_epoch_id === 'string' ? snap.boot_epoch_id.trim() : '';
  const bootEpochId = rawEpoch.length > 0 ? rawEpoch : null;

  const snapshotSeq =
    typeof snap.snapshot_seq === 'number' && Number.isFinite(snap.snapshot_seq)
      ? snap.snapshot_seq
      : null;

  const rawTs = snap.generated_at_ms ?? snap.timestamp_ms ?? snap.snapshot_at_ms;
  const generatedAtMs =
    typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0 ? rawTs : null;

  const cfgVer = snap.stats?.config_version;
  const updates = snap.stats?.market_updates_total;

  return {
    bootEpochId,
    snapshotSeq,
    generatedAtMs,
    configVersion: typeof cfgVer === 'number' && Number.isFinite(cfgVer) ? cfgVer : null,
    marketUpdatesTotal: typeof updates === 'number' && Number.isFinite(updates) ? updates : null,
  };
}

/**
 * 检测候选帧是否来自全新的后端进程启动纪元（`boot_epoch_id` 发生变化）。
 */
export function hasBootEpochChanged(
  incoming: TelemetryWatermark,
  current: TelemetryWatermark
): boolean {
  return (
    incoming.bootEpochId !== null &&
    current.bootEpochId !== null &&
    incoming.bootEpochId !== current.bootEpochId
  );
}

/**
 * 判定候选帧水位是否严格落后于当前已水合状态：
 * 1. 若 `boot_epoch_id` 发生变化（后端已重启），绝不视为旧帧（返回 `false` 以立即重置水位）。
 * 2. 同纪元内若双方均携带 `snapshot_seq`，唯一以 `incoming.snapshotSeq < current.snapshotSeq` 判定旧帧。
 * 3. 无 `snapshot_seq` 时依次按顶层权威 `generatedAtMs`、`configVersion`、`marketUpdatesTotal` 判定。
 */
export function isTelemetryWatermarkOlder(
  incoming: TelemetryWatermark,
  current: TelemetryWatermark
): boolean {
  if (hasBootEpochChanged(incoming, current)) {
    return false;
  }
  if (incoming.snapshotSeq !== null && current.snapshotSeq !== null) {
    return incoming.snapshotSeq < current.snapshotSeq;
  }
  if (
    incoming.generatedAtMs !== null &&
    current.generatedAtMs !== null &&
    incoming.generatedAtMs < current.generatedAtMs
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
 * 慢速 HTTP 全量快照晚于更新的同纪元 WS 增量帧返回时，仅回填当前尚未水合（`undefined`）的顶层切片，绝不回退已有新数据。
 */
function backfillMissingTelemetrySlicesOnly<TState extends SharedTelemetryStateView>(
  newerCurrent: TState,
  staleFull: TState
): TState {
  const merged: Record<string, unknown> = { ...(staleFull as Record<string, unknown>) };
  for (const [k, v] of Object.entries(newerCurrent as Record<string, unknown>)) {
    if (v !== undefined) {
      merged[k] = v;
    }
  }
  return merged as unknown as TState;
}

/**
 * 将后端下行全量快照、`_partial: true` 视图增量帧或心跳帧归并入当前遥测状态。
 */
export function mergeCommonTelemetryFrame<TState extends SharedTelemetryStateView>(
  prev: TState | null,
  incoming: Partial<TState>
): TState | null {
  const incomingRecord = incoming as unknown as Record<string, unknown>;
  if (!incomingRecord || typeof incomingRecord !== 'object') {
    return prev;
  }
  const incomingKeys = Object.keys(incomingRecord);
  if (incomingKeys.length === 0) {
    return prev;
  }
  const heartbeatOnly = isHeartbeatOnlyTelemetryFrame(incomingRecord);

  if (!prev) {
    if (heartbeatOnly) {
      return null;
    }
    return incoming as TState;
  }

  const prevWm = extractTelemetryWatermark(prev);
  const incWm = extractTelemetryWatermark(incoming);

  // 后端重启（boot_epoch_id 变更）：立即丢弃旧纪元陈旧水位，以新纪元帧重建基线（若为纯心跳则仅切换纪元信封等待重水合）
  if (hasBootEpochChanged(incWm, prevWm)) {
    if (heartbeatOnly) {
      return {
        boot_epoch_id: incoming.boot_epoch_id,
        ...(incoming.snapshot_seq !== undefined ? { snapshot_seq: incoming.snapshot_seq } : {}),
        ...(incoming.generated_at_ms !== undefined
          ? { generated_at_ms: incoming.generated_at_ms }
          : {}),
      } as TState;
    }
    const {
      _partial: _dropPartial,
      _heartbeat: _dropHb,
      ...cleanReset
    } = incomingRecord;
    return cleanReset as unknown as TState;
  }

  if (isTelemetryWatermarkOlder(incWm, prevWm)) {
    return prev;
  }

  if (heartbeatOnly) {
    const nextSeq = incoming.snapshot_seq ?? prev.snapshot_seq;
    const nextGenTs = incoming.generated_at_ms ?? prev.generated_at_ms;
    const nextEpoch = incoming.boot_epoch_id ?? prev.boot_epoch_id;
    if (
      nextSeq === prev.snapshot_seq &&
      nextGenTs === prev.generated_at_ms &&
      nextEpoch === prev.boot_epoch_id
    ) {
      return prev;
    }
    return {
      ...prev,
      ...(nextEpoch !== undefined ? { boot_epoch_id: nextEpoch } : {}),
      ...(nextSeq !== undefined ? { snapshot_seq: nextSeq } : {}),
      ...(nextGenTs !== undefined ? { generated_at_ms: nextGenTs } : {}),
    };
  }

  // 当帧标记为 _partial: true 或同时携带 _heartbeat: true 夹带业务切片时，均按增量切片归并，绝不清空未携带的其他顶层切片
  const isIncrementalSliceFrame =
    Boolean(incoming._partial) || incomingRecord._heartbeat === true;
  if (!isIncrementalSliceFrame) {
    return incoming as TState;
  }

  const { _heartbeat: _dropMixedHb, ...incomingClean } = incomingRecord;
  const typedIncoming = incomingClean as Partial<TState>;

  return {
    ...prev,
    ...typedIncoming,
    stats: typedIncoming.stats ? { ...prev.stats, ...typedIncoming.stats } : prev.stats,
    risk: typedIncoming.risk ? { ...prev.risk, ...typedIncoming.risk } : prev.risk,
    fleet: typedIncoming.fleet ? { ...prev.fleet, ...typedIncoming.fleet } : prev.fleet,
    cluster: typedIncoming.cluster ? { ...prev.cluster, ...typedIncoming.cluster } : prev.cluster,
    treasury: typedIncoming.treasury
      ? { ...prev.treasury, ...typedIncoming.treasury }
      : prev.treasury,
    subscriptions: typedIncoming.subscriptions
      ? { ...prev.subscriptions, ...typedIncoming.subscriptions }
      : prev.subscriptions,
  };
}

export interface TelemetryStoreBundle<TState extends SharedTelemetryStateView> {
  useStore: UseBoundStore<StoreApi<TelemetryStoreState<TState>>>;
  mergeFrame: (prev: TState | null, incoming: Partial<TState>) => TState;
  enqueueCoalescedFrame: (
    patch: Partial<TState>,
    customMerge?: (prev: TState | null, next: Partial<TState>) => TState
  ) => void;
  flushStagedNow: () => void;
  getCoalescerDiagnostics: () => TelemetryCoalescerDiagnostics;
  onBootEpochReset: (listener: (newBootEpochId: string) => void) => () => void;
  /** 释放挂起定时器与全局 `visibilitychange` 事件监听，防止多实例或热重载泄漏。 */
  dispose: () => void;
}

function isDocumentHidden(): boolean {
  if (typeof document === 'undefined') return false;
  return document.hidden === true || document.visibilityState === 'hidden';
}

/**
 * 创建带 `O(1)` 有界单槽原地合并调度器、后台 `100ms` 兜底刷新、切回前台原子交换及 `dispose()` 生命周期清理的遥测状态仓。
 * 纯保活心跳帧仅更新 `lastHeartbeatAtMs` 与顶层水位信封，绝不推进业务 `wsSeq` 或业务 `lastWsFrameAtMs`。
 */
export function createTelemetryStore<
  TState extends SharedTelemetryStateView,
>(): TelemetryStoreBundle<TState> {
  let hasStagedSlot = false;
  let stagedSnapshot: TState | null = null;
  let stagedFrameCount = 0;
  let stagedBusinessFrameCount = 0;
  let stagedHasHeartbeat = false;
  let stagedEpochResetTo: string | null = null;
  let rafHandle: number | null = null;
  let fallbackTimerHandle: ReturnType<typeof setTimeout> | null = null;
  const epochResetListeners = new Set<(newEpochId: string) => void>();

  const notifyEpochReset = (newEpochId: string | null) => {
    if (!newEpochId) return;
    for (const listener of epochResetListeners) {
      listener(newEpochId);
    }
  };

  const cancelScheduledTimers = () => {
    if (
      rafHandle !== null &&
      typeof window !== 'undefined' &&
      typeof window.cancelAnimationFrame === 'function'
    ) {
      window.cancelAnimationFrame(rafHandle);
    }
    rafHandle = null;
    if (fallbackTimerHandle !== null) {
      clearTimeout(fallbackTimerHandle);
      fallbackTimerHandle = null;
    }
  };

  const mergeFrame = (prev: TState | null, incoming: Partial<TState>): TState => {
    const merged = mergeCommonTelemetryFrame(prev, incoming);
    return (merged ?? prev ?? ({} as TState)) as TState;
  };

  const commitStagedSlot = () => {
    cancelScheduledTimers();
    if (!hasStagedSlot) return;

    const nextSnap = stagedSnapshot;
    const businessCount = stagedBusinessFrameCount;
    const hadHeartbeat = stagedHasHeartbeat;
    const epochChanged = stagedEpochResetTo;

    hasStagedSlot = false;
    stagedSnapshot = null;
    stagedFrameCount = 0;
    stagedBusinessFrameCount = 0;
    stagedHasHeartbeat = false;
    stagedEpochResetTo = null;

    const now = Date.now();
    useStore.setState((cur) => ({
      snapshot: nextSnap,
      lastFrameAtMs: businessCount > 0 ? now : cur.lastFrameAtMs,
      lastWsFrameAtMs: businessCount > 0 ? now : cur.lastWsFrameAtMs,
      lastHeartbeatAtMs: hadHeartbeat ? now : cur.lastHeartbeatAtMs,
      wsSeq: cur.wsSeq + businessCount,
    }));

    notifyEpochReset(epochChanged);
  };

  const useStore = create<TelemetryStoreState<TState>>((set) => ({
    snapshot: null,
    lastFrameAtMs: 0,
    lastWsFrameAtMs: 0,
    lastHeartbeatAtMs: 0,
    wsSeq: 0,
    applyFullSnapshot: (next, opts) => {
      // 先将单槽缓冲区中已到达的在途 WS 增量帧刷入状态，确保单调水位与业务 wsSeq 最新
      if (hasStagedSlot) {
        commitStagedSlot();
      }
      set((cur) => {
        const now = Date.now();
        if (!cur.snapshot) {
          return {
            snapshot: next,
            lastFrameAtMs: now,
          };
        }
        const curWm = extractTelemetryWatermark(cur.snapshot);
        const nextWm = extractTelemetryWatermark(next);

        // next 本身已是全量快照：检测到新 boot_epoch_id 时直接原子替换，不再额外触发 notifyEpochReset 避免重复拉取 /api/state
        if (hasBootEpochChanged(nextWm, curWm)) {
          return {
            snapshot: next,
            lastFrameAtMs: now,
          };
        }

        // 同纪元内权威单调序号 snapshot_seq 优先级高于本地墙钟 wsAdvancedInFlight：只要 next >= cur 即全量应用最新快照
        if (nextWm.snapshotSeq !== null && curWm.snapshotSeq !== null) {
          if (nextWm.snapshotSeq < curWm.snapshotSeq) {
            return {
              snapshot: backfillMissingTelemetrySlicesOnly(cur.snapshot, next),
            };
          }
          return {
            snapshot: next,
            lastFrameAtMs: now,
          };
        }

        const wsAdvancedInFlight =
          (opts?.requestWsSeq !== undefined && cur.wsSeq > opts.requestWsSeq) ||
          (opts?.requestStartedAtMs !== undefined &&
            cur.lastWsFrameAtMs > opts.requestStartedAtMs);

        if (wsAdvancedInFlight || isTelemetryWatermarkOlder(nextWm, curWm)) {
          return {
            snapshot: backfillMissingTelemetrySlicesOnly(cur.snapshot, next),
          };
        }
        return {
          snapshot: next,
          lastFrameAtMs: now,
        };
      });
    },
    applyMergedFrame: (patch) => {
      const patchRecord = patch as unknown as Record<string, unknown>;
      if (!patchRecord || typeof patchRecord !== 'object' || Object.keys(patchRecord).length === 0) {
        return;
      }
      if (hasStagedSlot) {
        commitStagedSlot();
      }
      const heartbeatOnly = isHeartbeatOnlyTelemetryFrame(patchRecord);
      let epochChangedTo: string | null = null;
      set((cur) => {
        const curWm = extractTelemetryWatermark(cur.snapshot);
        const incWm = extractTelemetryWatermark(patch);
        if (hasBootEpochChanged(incWm, curWm)) {
          epochChangedTo = incWm.bootEpochId;
        }
        const merged = mergeCommonTelemetryFrame(cur.snapshot, patch);
        const now = Date.now();
        if (heartbeatOnly) {
          return {
            snapshot: merged,
            lastHeartbeatAtMs: now,
          };
        }
        return {
          snapshot: merged,
          lastFrameAtMs: now,
          lastWsFrameAtMs: now,
          wsSeq: cur.wsSeq + 1,
        };
      });
      notifyEpochReset(epochChangedTo);
    },
    resetTelemetry: () => {
      cancelScheduledTimers();
      hasStagedSlot = false;
      stagedSnapshot = null;
      stagedFrameCount = 0;
      stagedBusinessFrameCount = 0;
      stagedHasHeartbeat = false;
      stagedEpochResetTo = null;
      set({
        snapshot: null,
        lastFrameAtMs: 0,
        lastWsFrameAtMs: 0,
        lastHeartbeatAtMs: 0,
        wsSeq: 0,
      });
    },
  }));

  const scheduleBoundedFlush = () => {
    const hidden = isDocumentHidden();

    if (
      !hidden &&
      rafHandle === null &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function'
    ) {
      rafHandle = window.requestAnimationFrame(() => {
        rafHandle = null;
        commitStagedSlot();
      });
    }

    // 无论前后台均挂载单次 100ms 兜底定时器，防止浏览器挂起或节流 rAF 时状态滞留
    if (fallbackTimerHandle === null) {
      const delayMs =
        !hidden &&
        (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function')
          ? 16
          : TELEMETRY_BG_FALLBACK_FLUSH_MS;
      fallbackTimerHandle = setTimeout(() => {
        fallbackTimerHandle = null;
        commitStagedSlot();
      }, delayMs);
    }
  };

  const visibilityHandler = () => {
    if (!isDocumentHidden() && hasStagedSlot) {
      commitStagedSlot();
    }
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', visibilityHandler);
  }

  const enqueueCoalescedFrame = (
    patch: Partial<TState>,
    customMerge?: (prev: TState | null, next: Partial<TState>) => TState
  ) => {
    const patchRecord = patch as unknown as Record<string, unknown>;
    if (!patchRecord || typeof patchRecord !== 'object' || Object.keys(patchRecord).length === 0) {
      return;
    }
    const heartbeatOnly = isHeartbeatOnlyTelemetryFrame(patchRecord);
    const base = hasStagedSlot ? stagedSnapshot : useStore.getState().snapshot;
    const baseWm = extractTelemetryWatermark(base);
    const incWm = extractTelemetryWatermark(patch);
    if (hasBootEpochChanged(incWm, baseWm)) {
      stagedEpochResetTo = incWm.bootEpochId;
    }

    stagedSnapshot = customMerge
      ? customMerge(base, patch)
      : mergeCommonTelemetryFrame(base, patch);
    hasStagedSlot = true;
    stagedFrameCount += 1;
    if (heartbeatOnly) {
      stagedHasHeartbeat = true;
    } else {
      stagedBusinessFrameCount += 1;
    }

    scheduleBoundedFlush();
  };

  const dispose = () => {
    cancelScheduledTimers();
    hasStagedSlot = false;
    stagedSnapshot = null;
    stagedFrameCount = 0;
    stagedBusinessFrameCount = 0;
    stagedHasHeartbeat = false;
    stagedEpochResetTo = null;
    epochResetListeners.clear();
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', visibilityHandler);
    }
  };

  return {
    useStore,
    mergeFrame,
    enqueueCoalescedFrame,
    flushStagedNow: commitStagedSlot,
    getCoalescerDiagnostics: () => ({
      pendingSlotCount: hasStagedSlot ? 1 : 0,
      coalescedFramesInSlot: stagedFrameCount,
    }),
    onBootEpochReset: (listener) => {
      epochResetListeners.add(listener);
      return () => {
        epochResetListeners.delete(listener);
      };
    },
    dispose,
  };
}
