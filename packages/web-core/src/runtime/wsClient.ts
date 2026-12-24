/**
 * 双端共享按需裁剪 WebSocket 客户端（10 秒看门狗超时对齐后端 3 秒心跳、严格活跃实例守卫防 Zombie WS 竞态、指数退避重连）。
 * 核心安全与存活契约：
 * 1. 心跳与看门狗周期：后端统一每 `3,000ms` 发送保活心跳；前端连续超过 `10,000ms` 未收到任何下行帧立即降级 `'stale'` 并主动重连。
 * 2. 活跃 Socket 实例强守卫：在 `onopen / onmessage / onerror / onclose` 及看门狗超时入口强制核验 `wsRef.current === ws`，
 *    彻底根除旧半开连接延迟触发 `onclose` 时误杀新连接看门狗或拉起并行僵尸连接的竞态缺陷。
 */

import { useEffect, useRef, useState } from 'react';
import type { SharedTelemetryStateView } from '../types/shared';
import type { ConsoleApiClientConfig } from './httpClient';

export type ConsoleWsConnectionStatus =
  | 'connecting'
  | 'live'
  | 'stale'
  | 'reconnecting'
  | 'disconnected';

/** 后端权威保活心跳周期（3,000ms）。 */
export const WS_SERVER_HEARTBEAT_INTERVAL_MS = 3_000;
/** 前端权威静默断流看门狗超时（10,000ms，留足 > 3 个心跳周期网络抖动裕度，消除 6s vs 15s 断线风暴）。 */
export const WS_STALE_WATCHDOG_TIMEOUT_MS = 10_000;

const RECONNECT_BASE_DELAY_MS = 1_200;
const RECONNECT_MAX_DELAY_MS = 15_000;

/**
 * 构造符合后端 `ws_scope.rs` `ClientWsControlMessage` 契约的视图级按需订阅控制帧。
 */
export function buildConsoleWsSubscribeFrame(view: string): string {
  return JSON.stringify({ op: 'subscribe', view });
}

/**
 * 解析原始 WS JSON 文本并送入单槽原地合并缓冲区或自定义帧处理器（忽略非 JSON 帧）。
 */
export function ingestConsoleWsRawMessage<TState extends SharedTelemetryStateView>(
  rawData: string,
  enqueueFrame: (patch: Partial<TState>) => void,
  mergeFrame: (prev: TState | null, incoming: Partial<TState>) => TState,
  onCustomFrame?: (updater: (prev: TState | null) => TState) => void
): void {
  try {
    const parsed = JSON.parse(rawData) as Partial<TState>;
    if (!parsed || typeof parsed !== 'object') return;
    if (onCustomFrame) {
      onCustomFrame((prev) => mergeFrame(prev, parsed));
    } else {
      enqueueFrame(parsed);
    }
  } catch {
    // 忽略非 JSON 文本帧
  }
}

export interface UseScopedConsoleWebSocketParams<TState extends SharedTelemetryStateView> {
  enabled: boolean;
  apiConfig: ConsoleApiClientConfig;
  activeView: string;
  fetchTicket: (config: ConsoleApiClientConfig) => Promise<string>;
  resolveWsBaseUrl: (apiOrigin: string) => string;
  ingestRawMessage: (
    rawData: string,
    onCustomFrame?: (updater: (prev: TState | null) => TState) => void
  ) => void;
  onFrame?: (updater: (prev: TState | null) => TState) => void;
}

/**
 * 建立按需裁剪的实时 WebSocket 连接，内置活跃实例竞态守卫与 10 秒看门狗重连。
 */
export function useScopedConsoleWebSocket<TState extends SharedTelemetryStateView>(
  params: UseScopedConsoleWebSocketParams<TState>
): { wsStatus: ConsoleWsConnectionStatus } {
  const {
    enabled,
    apiConfig,
    activeView,
    fetchTicket,
    resolveWsBaseUrl,
    ingestRawMessage,
    onFrame,
  } = params;

  const [wsStatus, setWsStatus] = useState<ConsoleWsConnectionStatus>('disconnected');
  const wsRef = useRef<WebSocket | null>(null);
  const activeViewRef = useRef(activeView);
  const onFrameRef = useRef(onFrame);
  const fetchTicketRef = useRef(fetchTicket);
  const resolveWsBaseUrlRef = useRef(resolveWsBaseUrl);
  const ingestRawMessageRef = useRef(ingestRawMessage);

  activeViewRef.current = activeView;
  onFrameRef.current = onFrame;
  fetchTicketRef.current = fetchTicket;
  resolveWsBaseUrlRef.current = resolveWsBaseUrl;
  ingestRawMessageRef.current = ingestRawMessage;

  useEffect(() => {
    const sock = wsRef.current;
    if (sock && sock.readyState === WebSocket.OPEN) {
      sock.send(buildConsoleWsSubscribeFrame(activeView));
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
    let connectEpoch = 0;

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
        staleTimer = null;
      }
      staleTimer = setTimeout(() => {
        // 严格校验当前活跃 Socket 实例，杜绝过期的定时器误杀后续已建立的新连接
        if (cancelled || wsRef.current !== ws) return;
        staleTimer = null;
        staleTripped = true;
        wsRef.current = null;
        setWsStatus('stale');
        try {
          ws.close();
        } catch {
          // 忽略底层关闭异常
        }
        scheduleReconnect(true);
      }, WS_STALE_WATCHDOG_TIMEOUT_MS + 1);
    };

    const connect = async () => {
      if (cancelled) return;
      const myEpoch = ++connectEpoch;
      if (!staleTripped) {
        setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      }

      try {
        const ticket = await fetchTicketRef.current(apiConfig);
        if (cancelled || myEpoch !== connectEpoch) return;

        // 建立新 Socket 前先摘除并关闭可能残存的旧实例，确保单时刻唯一活跃连接
        if (wsRef.current) {
          const prevSocket = wsRef.current;
          wsRef.current = null;
          try {
            prevSocket.close();
          } catch {
            // 忽略旧实例关闭异常
          }
        }

        const wsUrl = `${resolveWsBaseUrlRef.current(
          apiConfig.apiOrigin
        )}/ws?ticket=${encodeURIComponent(ticket)}&view=${encodeURIComponent(
          activeViewRef.current
        )}`;

        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled || wsRef.current !== ws) {
            try {
              ws.close();
            } catch {
              // 忽略淘汰连接关闭异常
            }
            return;
          }
          attempt = 0;
          staleTripped = false;
          setWsStatus('live');
          armStaleWatchdog(ws);
          ws.send(buildConsoleWsSubscribeFrame(activeViewRef.current));
        };

        ws.onmessage = (ev) => {
          if (cancelled || wsRef.current !== ws) return;
          staleTripped = false;
          setWsStatus('live');
          armStaleWatchdog(ws);
          ingestRawMessageRef.current(String(ev.data), onFrameRef.current);
        };

        ws.onerror = () => {
          if (cancelled || wsRef.current !== ws) return;
          try {
            ws.close();
          } catch {
            // 忽略异常连接关闭错误
          }
        };

        ws.onclose = () => {
          // 关键实例守卫：已被看门狗淘汰或被新重连替换的旧 Socket 延迟触发 onclose 时必须立即退出，
          // 严禁清除新 Socket 的 staleTimer 或调度重复重连！
          if (cancelled || wsRef.current !== ws) return;
          wsRef.current = null;
          if (staleTimer !== null) {
            clearTimeout(staleTimer);
            staleTimer = null;
          }
          scheduleReconnect(staleTripped);
        };
      } catch {
        if (cancelled || myEpoch !== connectEpoch) return;
        scheduleReconnect(staleTripped);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      connectEpoch += 1;
      clearTimers();
      if (wsRef.current) {
        const sock = wsRef.current;
        wsRef.current = null;
        try {
          sock.close();
        } catch {
          // 忽略卸载清理关闭异常
        }
      }
    };
  }, [enabled, apiConfig.apiOrigin, apiConfig.token]);

  return { wsStatus };
}
