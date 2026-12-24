/**
 * 管控端按需裁剪 WebSocket 客户端薄封装（复用 `@arb/web-core` 10 秒断流看门狗与活跃 Socket 实例竞态守卫）。
 */

import {
  buildConsoleWsSubscribeFrame,
  ingestConsoleWsRawMessage,
  useScopedConsoleWebSocket,
  WS_STALE_WATCHDOG_TIMEOUT_MS,
  type ConsoleWsConnectionStatus,
} from '@arb/web-core';
import { toWsBaseUrl } from '../config/apiOrigin';
import {
  enqueueCoalescedAdminWsFrame,
  mergeTelemetryFrame,
} from '../store/telemetryStore';
import type { DashboardStatePayload } from '../types/domain';
import { adminApiFetch, type ApiClientConfig } from './httpClient';

export type WsConnectionStatus = ConsoleWsConnectionStatus;

export const WS_FRAME_STALE_TIMEOUT_MS = WS_STALE_WATCHDOG_TIMEOUT_MS;

/**
 * 构造符合后端 `ws_scope.rs` `ClientWsControlMessage` 契约的视图订阅控制帧。
 */
export function buildAdminWsSubscribeFrame(view: string): string {
  return buildConsoleWsSubscribeFrame(view);
}

/**
 * 合并后端视图级局部裁剪推送帧（`_partial: true`）或全量帧至前端状态快照。
 */
export function mergeIncomingWsFrame(
  prev: DashboardStatePayload | null,
  incoming: Partial<DashboardStatePayload>
): DashboardStatePayload {
  return mergeTelemetryFrame(prev, incoming);
}

/**
 * 将收到的原始 WS JSON 消息送入 `O(1)` 单槽原地合并缓冲区。
 */
export function ingestAdminWsRawMessage(
  rawData: string,
  onCustomFrame?: (updater: (prev: DashboardStatePayload | null) => DashboardStatePayload) => void
): void {
  ingestConsoleWsRawMessage(
    rawData,
    (patch) => enqueueCoalescedAdminWsFrame(patch),
    mergeTelemetryFrame,
    onCustomFrame
  );
}

/**
 * 建立按需裁剪的管理台 WebSocket 连接（10,000ms 看门狗超时 + 严格实例守卫）。
 */
export function useScopedAdminWebSocket(params: {
  enabled: boolean;
  apiConfig: ApiClientConfig;
  activeView: string;
  onFrame?: (updater: (prev: DashboardStatePayload | null) => DashboardStatePayload) => void;
}): {
  wsStatus: WsConnectionStatus;
} {
  const { enabled, apiConfig, activeView, onFrame } = params;
  return useScopedConsoleWebSocket<DashboardStatePayload>({
    enabled,
    apiConfig,
    activeView,
    fetchTicket: async (cfg) => {
      const ticketRes = await adminApiFetch<{ ok: boolean; ticket: string }>(
        cfg,
        '/api/auth/ws-ticket',
        { method: 'POST', body: '{}' }
      );
      return ticketRes.ticket;
    },
    resolveWsBaseUrl: toWsBaseUrl,
    ingestRawMessage: ingestAdminWsRawMessage,
    onFrame,
  });
}
