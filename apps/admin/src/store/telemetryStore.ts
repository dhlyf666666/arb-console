/**
 * 管控端实时遥测状态仓薄封装（复用 `@arb/web-core` 有界单槽原地合并缓冲区与 `boot_epoch_id / snapshot_seq` 权威单调门禁）。
 */

import {
  createTelemetryStore,
  extractTelemetryWatermark,
  type TelemetrySnapshotApplyOptions,
  type TelemetryStoreState,
} from '@arb/web-core';
import type { DashboardStatePayload } from '../types/domain';

export type SnapshotApplyOptions = TelemetrySnapshotApplyOptions;
export type AdminTelemetryStoreState = TelemetryStoreState<DashboardStatePayload>;

const adminTelemetryBundle = createTelemetryStore<DashboardStatePayload>();

export const useAdminTelemetryStore = adminTelemetryBundle.useStore;
export const mergeTelemetryFrame = adminTelemetryBundle.mergeFrame;
export const enqueueCoalescedAdminWsFrame = adminTelemetryBundle.enqueueCoalescedFrame;
export const flushStagedAdminTelemetryNow = adminTelemetryBundle.flushStagedNow;
export const getAdminTelemetryCoalescerDiagnostics = adminTelemetryBundle.getCoalescerDiagnostics;
export const onAdminBootEpochReset = adminTelemetryBundle.onBootEpochReset;
export const disposeAdminTelemetryStore = adminTelemetryBundle.dispose;
export const extractAdminSnapshotWatermark = extractTelemetryWatermark;
