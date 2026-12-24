/**
 * 管控面后端（`arb-control-plane`，端口 `:8080`）连接源薄封装配置（复用 `@arb/web-core` 安全校验单一事实源）。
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
    __ARB_RUNTIME_CONFIG__?: {
      controlPlaneOrigin?: string;
    };
  }
}

export const ADMIN_API_ORIGIN_STORAGE_KEY = 'arb_admin_api_origin_v1';
export const ADMIN_SESSION_STORAGE_KEY = 'arb_admin_session_v1';
const ADMIN_SERVICE_LABEL = '管控面';
const ADMIN_DEFAULT_PORT = 8080;
const ADMIN_DEV_PROXY_PORTS = ['3000', '5173', '4173'] as const;

export type { ApiOriginValidationResult };

/**
 * 严格校验并规范化管控面 API Origin。
 */
export function validateAdminApiOriginInput(raw: string): ApiOriginValidationResult {
  return validateConsoleApiOriginInput(raw, ADMIN_SERVICE_LABEL);
}

/**
 * 规范化用户输入的管控端 API Origin；校验失败时抛出明确异常阻断发包。
 */
export function normalizeApiOriginInput(raw: string): string {
  return normalizeConsoleApiOriginInput(raw, ADMIN_SERVICE_LABEL);
}

/**
 * 计算当前环境下默认管控面 Origin。
 */
export function computeDefaultAdminApiOrigin(): string {
  const envMap = (import.meta as unknown as { env?: Record<string, string> }).env;
  return computeDefaultConsoleApiOrigin({
    storageKey: ADMIN_API_ORIGIN_STORAGE_KEY,
    runtimeOrigin:
      typeof window !== 'undefined'
        ? window.__ARB_RUNTIME_CONFIG__?.controlPlaneOrigin
        : undefined,
    envCandidates: [envMap?.VITE_CONTROL_PLANE_ORIGIN, envMap?.VITE_ARB_ADMIN_API_URL],
    devProxyPorts: ADMIN_DEV_PROXY_PORTS,
    defaultLocalPort: ADMIN_DEFAULT_PORT,
    serviceLabel: ADMIN_SERVICE_LABEL,
  });
}

/**
 * 将管控面 HTTP Origin 转换为 `ws://` 或 `wss://` WebSocket 基础地址。
 */
export function toWsBaseUrl(apiOrigin: string): string {
  return toConsoleWsBaseUrl(apiOrigin, ADMIN_DEFAULT_PORT, ADMIN_SERVICE_LABEL);
}
