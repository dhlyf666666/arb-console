/**
 * 管控端带 Bearer 会话鉴权、严格 Origin 校验与统一错误处理的 HTTP 客户端。
 */

import { validateAdminApiOriginInput } from '../config/apiOrigin';

export class AdminApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

export interface ApiClientConfig {
  apiOrigin: string;
  token: string | null;
  onUnauthorized?: () => void;
}

/**
 * 向 `arb-control-plane` 发起 JSON 或文本 API 请求，在发包前强制校验 `apiOrigin` 安全性。
 */
export async function adminApiFetch<T = unknown>(
  config: ApiClientConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const originCheck = validateAdminApiOriginInput(config.apiOrigin);
  if (!originCheck.ok) {
    throw new AdminApiError(400, originCheck.error);
  }

  const headers = new Headers(init.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (config.token) {
    headers.set('Authorization', `Bearer ${config.token}`);
  }

  const url = `${originCheck.origin}${path}`;
  const resp = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });

  if (resp.status === 401) {
    const isLoginAttempt =
      path.startsWith('/api/auth/login') ||
      path.startsWith('/api/auth/totp/') ||
      path.startsWith('/api/auth/passkey/login/');
    if (!isLoginAttempt) {
      config.onUnauthorized?.();
    }
  }

  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data?.ok === false) {
      const msg =
        (typeof data?.error === 'string' && data.error) ||
        (typeof data?.message === 'string' && data.message) ||
        `HTTP ${resp.status}`;
      throw new AdminApiError(resp.status, msg);
    }
    return data as T;
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new AdminApiError(resp.status, text || `HTTP ${resp.status}`);
  }
  return text as unknown as T;
}
