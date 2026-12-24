/**
 * 只读观测台按需裁剪 WebSocket 客户端薄封装（复用 `@arb/web-core` 10 秒断流看门狗与活跃 Socket 实例竞态守卫）。
 */

import {
  buildConsoleWsSubscribeFrame,
  ingestConsoleWsRawMessage,
  useScopedConsoleWebSocket,
  WS_STALE_WATCHDOG_TIMEOUT_MS,
  type ConsoleWsConnectionStatus,
} from '@arb/web-core';
import { toDeskWsBaseUrl } from '../config/deskApiOrigin';
import {
  enqueueCoalescedDeskWsFrame,
  mergeDeskTelemetryFrame,
} from '../store/deskTelemetryStore';
import type { DeskStatePayload } from '../types/deskDomain';
import { deskApiFetch, type DeskApiClientConfig } from './deskHttpClient';

export type DeskWsStatus = ConsoleWsConnectionStatus;

export const DESK_WS_FRAME_STALE_TIMEOUT_MS = WS_STALE_WATCHDOG_TIMEOUT_MS;

/**
 * 构造符合 `arb-desk-api` `ws_scope.rs` 契约的视图订阅控制帧。
 */
export function buildDeskWsSubscribeFrame(view: string): string {
  return buildConsoleWsSubscribeFrame(view);
}

/**
 * 合并观测台下行增量或全量帧。
 */
export function mergeIncomingDeskWsFrame(
  prev: DeskStatePayload | null,
  incoming: Partial<DeskStatePayload>
): DeskStatePayload {
  return mergeDeskTelemetryFrame(prev, incoming);
}

/**
 * 将收到的原始观测 WS JSON 消息送入 `O(1)` 单槽原地合并缓冲区。
 */
export function ingestDeskWsRawMessage(
  rawData: string,
  onCustomFrame?: (updater: (prev: DeskStatePayload | null) => DeskStatePayload) => void
): void {
  ingestConsoleWsRawMessage(
    rawData,
    (patch) => enqueueCoalescedDeskWsFrame(patch),
    mergeDeskTelemetryFrame,
    onCustomFrame
  );
}

/**
 * 建立观测台只读按需裁剪 WebSocket 连接（10,000ms 看门狗超时 + 严格实例守卫）。
 */
export function useScopedDeskWebSocket(params: {
  enabled: boolean;
  apiConfig: DeskApiClientConfig;
  activeView: string;
  onFrame?: (updater: (prev: DeskStatePayload | null) => DeskStatePayload) => void;
}): { wsStatus: DeskWsStatus } {
  const { enabled, apiConfig, activeView, onFrame } = params;
  return useScopedConsoleWebSocket<DeskStatePayload>({
    enabled,
    apiConfig,
    activeView,
    fetchTicket: async (cfg) => {
      const tkt = await deskApiFetch<{ ok: boolean; ticket: string }>(
        cfg,
        '/api/desk/auth/ws-ticket',
        { method: 'POST', body: '{}' }
      );
      return tkt.ticket;
    },
    resolveWsBaseUrl: toDeskWsBaseUrl,
    ingestRawMessage: ingestDeskWsRawMessage,
    onFrame,
  });
}
