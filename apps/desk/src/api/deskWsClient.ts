/**
 * 只读观测台带短效单次 Ticket 鉴权、视图级订阅裁剪（Scoped WS）、6 秒断流看门狗与多帧顺序无损合并队列的 WebSocket 客户端。
 * 协议契约：上行视图切换帧严格发送 `{"op":"subscribe","view":...}`（对齐后端 `arb-desk-api/src/ws_scope.rs`）。
 * 存活红线：连续超过 `6,000ms` 未收到任何下行帧立即将状态降级为 `'stale'` 并主动断开重连。
 */

import { useEffect, useRef, useState } from 'react';
import { toDeskWsBaseUrl } from '../config/deskApiOrigin';
import {
  enqueueCoalescedDeskWsFrame,
  mergeDeskTelemetryFrame,
} from '../store/deskTelemetryStore';
import type { DeskStatePayload } from '../types/deskDomain';
import { deskApiFetch, type DeskApiClientConfig } from './deskHttpClient';

export type DeskWsStatus = 'connecting' | 'live' | 'stale' | 'reconnecting' | 'disconnected';

export const DESK_WS_FRAME_STALE_TIMEOUT_MS = 6_000;
const RECONNECT_BASE_DELAY_MS = 1200;
const RECONNECT_MAX_DELAY_MS = 15_000;

/**
 * 构造符合后端 `arb-desk-api` `ws_scope.rs` 契约的视图订阅控制帧。
 */
export function buildDeskWsSubscribeFrame(view: string): string {
  return JSON.stringify({ op: 'subscribe', view });
}

export function mergeIncomingDeskWsFrame(
  prev: DeskStatePayload | null,
  incoming: Partial<DeskStatePayload>
): DeskStatePayload {
  return mergeDeskTelemetryFrame(prev, incoming);
}

/**
 * 将收到的原始观测 WS JSON 消息推入 16ms 顺序合并队列（供实时链路与多帧单元测试共用）。
 */
export function ingestDeskWsRawMessage(
  rawData: string,
  onCustomFrame?: (updater: (prev: DeskStatePayload | null) => DeskStatePayload) => void
): void {
  try {
    const parsed = JSON.parse(rawData) as Partial<DeskStatePayload>;
    if (onCustomFrame) {
      onCustomFrame((prev) => mergeIncomingDeskWsFrame(prev, parsed));
    } else {
      enqueueCoalescedDeskWsFrame(parsed, mergeIncomingDeskWsFrame);
    }
  } catch {
    // 忽略非 JSON 心跳帧
  }
}

/**
 * 建立观测台只读按需裁剪 WebSocket 连接，并在断流超过 6,000ms 时标记 `'stale'` 触发重连。
 */
export function useScopedDeskWebSocket(params: {
  enabled: boolean;
  apiConfig: DeskApiClientConfig;
  activeView: string;
  onFrame?: (updater: (prev: DeskStatePayload | null) => DeskStatePayload) => void;
}): { wsStatus: DeskWsStatus } {
  const { enabled, apiConfig, activeView, onFrame } = params;
  const [wsStatus, setWsStatus] = useState<DeskWsStatus>('disconnected');
  const wsRef = useRef<WebSocket | null>(null);
  const viewRef = useRef(activeView);
  const onFrameRef = useRef(onFrame);

  viewRef.current = activeView;
  onFrameRef.current = onFrame;

  useEffect(() => {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(buildDeskWsSubscribeFrame(activeView));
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
      const delay = Math.min(
        RECONNECT_MAX_DELAY_MS,
        RECONNECT_BASE_DELAY_MS * Math.pow(1.6, Math.min(attempt, 6))
      );
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, delay);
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
          // 忽略僵尸连接关闭异常
        }
        scheduleReconnect(true);
      }, DESK_WS_FRAME_STALE_TIMEOUT_MS + 1);
    };

    const connect = async () => {
      if (cancelled) return;
      if (!staleTripped) {
        setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      }

      try {
        const tkt = await deskApiFetch<{ ok: boolean; ticket: string }>(
          apiConfig,
          '/api/desk/auth/ws-ticket',
          { method: 'POST', body: '{}' }
        );
        if (cancelled) return;

        const wsUrl = `${toDeskWsBaseUrl(apiConfig.apiOrigin)}/ws?ticket=${encodeURIComponent(
          tkt.ticket
        )}&view=${encodeURIComponent(viewRef.current)}`;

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
          ws.send(buildDeskWsSubscribeFrame(viewRef.current));
        };

        ws.onmessage = (ev) => {
          if (cancelled) return;
          staleTripped = false;
          setWsStatus('live');
          armStaleWatchdog(ws);
          ingestDeskWsRawMessage(String(ev.data), onFrameRef.current);
        };

        ws.onerror = () => ws.close();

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
