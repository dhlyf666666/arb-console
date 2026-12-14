/**
 * 只读观测台 HTTP 客户端：仅连接独立 `arb-desk-api`（`:8081`）只读网关，发包前强制校验 Origin 安全性。
 */

import { validateDeskApiOriginInput } from '../config/deskApiOrigin';

export class DeskApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DeskApiError';
    this.status = status;
  }
}

export interface DeskApiClientConfig {
  apiOrigin: string;
  token: string | null;
  onUnauthorized?: () => void;
}

export async function deskApiFetch<T = unknown>(
  config: DeskApiClientConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const originCheck = validateDeskApiOriginInput(config.apiOrigin);
  if (!originCheck.ok) {
    throw new DeskApiError(400, originCheck.error);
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

  const resp = await fetch(`${originCheck.origin}${path}`, {
    credentials: 'include',
    ...init,
    headers,
  });

  if (resp.status === 401) {
    const isLoginAttempt =
      path.startsWith('/api/desk/auth/login') ||
      path.startsWith('/api/desk/auth/totp/') ||
      path.startsWith('/api/desk/auth/passkey/login/');
    if (!isLoginAttempt) {
      config.onUnauthorized?.();
    }
  }

  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = (await resp.json()) as Record<string, unknown>;
    if (!resp.ok || data?.ok === false) {
      const msg =
        (typeof data?.error === 'string' && data.error) ||
        (typeof data?.message === 'string' && data.message) ||
        `HTTP ${resp.status}`;
      throw new DeskApiError(resp.status, msg);
    }
    return data as T;
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new DeskApiError(resp.status, text || `HTTP ${resp.status}`);
  }
  return text as unknown as T;
}
