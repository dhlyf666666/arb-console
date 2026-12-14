/**
 * 管控端带一次性短效 Ticket 鉴权、视图级订阅裁剪（Scoped WS）、6 秒静默断流看门狗与多帧无损合并队列的 WebSocket 客户端。
 * 协议契约：上行视图切换帧严格发送 `{"op":"subscribe","view":...}`（对齐后端 `ws_scope.rs`）。
 * 存活红线：连续超过 `6,000ms` 未收到任何下行帧立即将状态降级为 `'stale'` 并主动断开重连，严禁假绿灯常亮。
 */

import { useEffect, useRef, useState } from 'react';
import { toWsBaseUrl } from '../config/apiOrigin';
import {
  enqueueCoalescedAdminWsFrame,
  mergeTelemetryFrame,
} from '../store/telemetryStore';
import type { DashboardStatePayload } from '../types/domain';
import { adminApiFetch, type ApiClientConfig } from './httpClient';

export type WsConnectionStatus = 'connecting' | 'live' | 'stale' | 'reconnecting' | 'disconnected';

export const WS_FRAME_STALE_TIMEOUT_MS = 6_000;
const RECONNECT_BASE_DELAY_MS = 1200;
const RECONNECT_MAX_DELAY_MS = 15_000;

/**
 * 构造符合后端 `ws_scope.rs` `ClientWsControlMessage` 契约的视图订阅控制帧。
 */
export function buildAdminWsSubscribeFrame(view: string): string {
  return JSON.stringify({ op: 'subscribe', view });
}

/**
 * 合并后端视图级局部裁剪推送帧（`_partial: true`）至前端全局状态快照。
 */
export function mergeIncomingWsFrame(
  prev: DashboardStatePayload | null,
  incoming: Partial<DashboardStatePayload>
): DashboardStatePayload {
  return mergeTelemetryFrame(prev, incoming);
}

/**
 * 将收到的一批原始 WS JSON 消息推入 16ms 有序合并队列（供实时链路与单元测试复用）。
 */
export function ingestAdminWsRawMessage(
  rawData: string,
  onCustomFrame?: (updater: (prev: DashboardStatePayload | null) => DashboardStatePayload) => void
): void {
  try {
    const parsed = JSON.parse(rawData) as Partial<DashboardStatePayload>;
    if (onCustomFrame) {
      onCustomFrame((prev) => mergeIncomingWsFrame(prev, parsed));
    } else {
      enqueueCoalescedAdminWsFrame(parsed, mergeIncomingWsFrame);
    }
  } catch {
    // 忽略非 JSON 控制帧
  }
}

/**
 * 建立按需裁剪的管理台 WebSocket 连接，并在无下行帧超过 6,000ms 时执行 Fail-Closed 陈旧告警与自动重连。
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
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const wsRef = useRef<WebSocket | null>(null);
  const activeViewRef = useRef(activeView);
  const onFrameRef = useRef(onFrame);

  activeViewRef.current = activeView;
  onFrameRef.current = onFrame;

  useEffect(() => {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(buildAdminWsSubscribeFrame(activeView));
    }
  }, [activeView]);

  useEffect(() => {
    if (!enabled) {
      setWsStatus('disconnected');
      return undefined;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let staleTimer: ReturnType<typeof setTimeout> | null = null;
    let staleTripped = false;
    let attempt = 0;

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (staleTimer !== null) {
        clearTimeout(staleTimer);
        staleTimer = null;
      }
    };

    const scheduleReconnect = (preserveStaleBadge: boolean) => {
      if (cancelled || reconnectTimer !== null) return;
      setWsStatus(preserveStaleBadge ? 'stale' : 'reconnecting');
      attempt += 1;
      const delayMs = Math.min(
        RECONNECT_MAX_DELAY_MS,
        RECONNECT_BASE_DELAY_MS * Math.pow(1.6, Math.min(attempt, 6))
      );
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, delayMs);
    };

    const armStaleWatchdog = (ws: WebSocket) => {
      if (staleTimer !== null) {
        clearTimeout(staleTimer);
      }
      staleTimer = setTimeout(() => {
        if (cancelled) return;
        staleTripped = true;
        setWsStatus('stale');
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        try {
          ws.close();
        } catch {
          // 忽略僵尸连接关闭错误
        }
        scheduleReconnect(true);
      }, WS_FRAME_STALE_TIMEOUT_MS + 1);
    };

    const connect = async () => {
      if (cancelled) return;
      if (!staleTripped) {
        setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      }

      try {
        const ticketRes = await adminApiFetch<{ ok: boolean; ticket: string }>(
          apiConfig,
          '/api/auth/ws-ticket',
          { method: 'POST', body: '{}' }
        );
        if (cancelled) return;

        const wsUrl = `${toWsBaseUrl(apiConfig.apiOrigin)}/ws?ticket=${encodeURIComponent(
          ticketRes.ticket
        )}&view=${encodeURIComponent(activeViewRef.current)}`;

        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          attempt = 0;
          staleTripped = false;
          setWsStatus('live');
          armStaleWatchdog(ws);
          ws.send(buildAdminWsSubscribeFrame(activeViewRef.current));
        };

        ws.onmessage = (ev) => {
          if (cancelled) return;
          staleTripped = false;
          setWsStatus('live');
          armStaleWatchdog(ws);
          ingestAdminWsRawMessage(String(ev.data), onFrameRef.current);
        };

        ws.onerror = () => {
          ws.close();
        };

        ws.onclose = () => {
          if (cancelled) return;
          if (staleTimer !== null) {
            clearTimeout(staleTimer);
            staleTimer = null;
          }
          scheduleReconnect(staleTripped);
        };
      } catch {
        if (cancelled) return;
        scheduleReconnect(staleTripped);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      clearTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [enabled, apiConfig.apiOrigin, apiConfig.token]);

  return { wsStatus };
}
