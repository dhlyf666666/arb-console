/**
 * 物理隔离只读观测网关（`arb-desk-api`，端口 `:8081`）连接源薄封装配置（复用 `@arb/web-core` 安全校验单一事实源）。
 */

import {
  computeDefaultConsoleApiOrigin,
  normalizeConsoleApiOriginInput,
  toConsoleWsBaseUrl,
  validateConsoleApiOriginInput,
  type ApiOriginValidationResult,
} from '@arb/web-core';

declare global {
  interface Window {
    __ARB_DESK_RUNTIME_CONFIG__?: {
      deskApiOrigin?: string;
    };
  }
}

export const DESK_API_ORIGIN_STORAGE_KEY = 'arb_desk_api_origin_v1';
export const DESK_SESSION_STORAGE_KEY = 'arb_desk_session_v1';
const DESK_SERVICE_LABEL = '观测网关';
const DESK_DEFAULT_PORT = 8081;
const DESK_DEV_PROXY_PORTS = ['3001', '5174', '4174'] as const;

export type DeskOriginValidationResult = ApiOriginValidationResult;

/**
 * 严格校验并规范化观测网关 API Origin。
 */
export function validateDeskApiOriginInput(raw: string): DeskOriginValidationResult {
  return validateConsoleApiOriginInput(raw, DESK_SERVICE_LABEL);
}

/**
 * 规范化观测网关 API Origin；校验失败时抛出异常阻断发包。
 */
export function normalizeDeskApiOriginInput(raw: string): string {
  return normalizeConsoleApiOriginInput(raw, DESK_SERVICE_LABEL);
}

/**
 * 计算当前环境下默认观测网关 API Origin。
 */
export function computeDefaultDeskApiOrigin(): string {
  const envMap = (import.meta as unknown as { env?: Record<string, string> }).env;
  return computeDefaultConsoleApiOrigin({
    storageKey: DESK_API_ORIGIN_STORAGE_KEY,
    runtimeOrigin:
      typeof window !== 'undefined'
        ? window.__ARB_DESK_RUNTIME_CONFIG__?.deskApiOrigin
        : undefined,
    envCandidates: [envMap?.VITE_DESK_API_ORIGIN, envMap?.VITE_ARB_DESK_API_URL],
    devProxyPorts: DESK_DEV_PROXY_PORTS,
    defaultLocalPort: DESK_DEFAULT_PORT,
    serviceLabel: DESK_SERVICE_LABEL,
  });
}

/**
 * 将观测网关 HTTP Origin 转换为 `ws://` 或 `wss://` WebSocket 基础地址。
 */
export function toDeskWsBaseUrl(apiOrigin: string): string {
  return toConsoleWsBaseUrl(apiOrigin, DESK_DEFAULT_PORT, DESK_SERVICE_LABEL);
}
