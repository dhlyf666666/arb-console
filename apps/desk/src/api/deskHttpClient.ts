/**
 * 只读观测台 HTTP 客户端薄封装（复用 `@arb/web-core` 统一鉴权与 Origin 校验底座，物理仅连接 `arb-desk-api` `:8081`）。
 */

import {
  ConsoleApiError,
  consoleApiFetch,
  type ConsoleApiClientConfig,
} from '@arb/web-core';

export class DeskApiError extends ConsoleApiError {
  constructor(status: number, message: string) {
    super(status, message, 'DeskApiError');
  }
}

export type DeskApiClientConfig = ConsoleApiClientConfig;

const DESK_LOGIN_PATH_PREFIXES = [
  '/api/desk/auth/login',
  '/api/desk/auth/totp/',
  '/api/desk/auth/passkey/login/',
] as const;

/**
 * 向 `arb-desk-api` 发起只读 API 请求。
 */
export async function deskApiFetch<T = unknown>(
  config: DeskApiClientConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  return consoleApiFetch<T>(config, path, init, {
    loginPathPrefixes: DESK_LOGIN_PATH_PREFIXES,
    errorName: 'DeskApiError',
    serviceLabel: '观测网关',
  });
}
