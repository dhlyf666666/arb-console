/**
 * 管控端带 Bearer 会话鉴权、严格 Origin 校验与统一错误处理的 HTTP 客户端薄封装（复用 `@arb/web-core` 底座）。
 */

import {
  ConsoleApiError,
  consoleApiFetch,
  type ConsoleApiClientConfig,
} from '@arb/web-core';

export class AdminApiError extends ConsoleApiError {
  constructor(status: number, message: string) {
    super(status, message, 'AdminApiError');
  }
}

export type ApiClientConfig = ConsoleApiClientConfig;

const ADMIN_LOGIN_PATH_PREFIXES = [
  '/api/auth/login',
  '/api/auth/totp/',
  '/api/auth/passkey/login/',
] as const;

/**
 * 向 `arb-control-plane` 发起 JSON 或文本 API 请求。
 */
export async function adminApiFetch<T = unknown>(
  config: ApiClientConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  return consoleApiFetch<T>(config, path, init, {
    loginPathPrefixes: ADMIN_LOGIN_PATH_PREFIXES,
    errorName: 'AdminApiError',
    serviceLabel: '管控面',
  });
}
