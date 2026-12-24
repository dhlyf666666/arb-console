/**
 * 观测台只读实时遥测状态仓薄封装（复用 `@arb/web-core` 有界单槽原地合并缓冲区与 `boot_epoch_id / snapshot_seq` 权威单调门禁）。
 */

import {
  createTelemetryStore,
  extractTelemetryWatermark,
  type TelemetrySnapshotApplyOptions,
  type TelemetryStoreState,
} from '@arb/web-core';
import type { DeskStatePayload } from '../types/deskDomain';

export type DeskSnapshotApplyOptions = TelemetrySnapshotApplyOptions;
export type DeskTelemetryStoreState = TelemetryStoreState<DeskStatePayload>;

const deskTelemetryBundle = createTelemetryStore<DeskStatePayload>();

export const useDeskTelemetryStore = deskTelemetryBundle.useStore;
export const mergeDeskTelemetryFrame = deskTelemetryBundle.mergeFrame;
export const enqueueCoalescedDeskWsFrame = deskTelemetryBundle.enqueueCoalescedFrame;
export const flushStagedDeskTelemetryNow = deskTelemetryBundle.flushStagedNow;
export const getDeskTelemetryCoalescerDiagnostics = deskTelemetryBundle.getCoalescerDiagnostics;
export const onDeskBootEpochReset = deskTelemetryBundle.onBootEpochReset;
export const disposeDeskTelemetryStore = deskTelemetryBundle.dispose;
export const extractDeskSnapshotWatermark = extractTelemetryWatermark;
