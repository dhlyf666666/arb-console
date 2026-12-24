/**
 * 双端共享带 Bearer 会话鉴权、发包前强制 Origin 安全校验与统一 401 失效拦截的 HTTP 客户端底座。
 */

import { validateConsoleApiOriginInput } from './apiOrigin';

export class ConsoleApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string, errorName = 'ConsoleApiError') {
    super(message);
    this.name = errorName;
    this.status = status;
  }
}

export interface ConsoleApiClientConfig {
  apiOrigin: string;
  token: string | null;
  onUnauthorized?: () => void;
}

export interface ConsoleApiFetchPolicy {
  /** 登录/挑战校验路径前缀：这些路径返回 401 属于凭证校验失败而非已建立会话过期，不触发全局清会话回调。 */
  loginPathPrefixes: readonly string[];
  errorName?: string;
  serviceLabel?: string;
}

/**
 * 执行带 Origin 校验、Bearer Token 注入与 JSON/文本双模响应解析的 HTTP 请求。
 */
export async function consoleApiFetch<T = unknown>(
  config: ConsoleApiClientConfig,
  path: string,
  init: RequestInit = {},
  policy: ConsoleApiFetchPolicy
): Promise<T> {
  const errorName = policy.errorName || 'ConsoleApiError';
  const originCheck = validateConsoleApiOriginInput(
    config.apiOrigin,
    policy.serviceLabel || '后端服务'
  );
  if (!originCheck.ok) {
    throw new ConsoleApiError(400, originCheck.error, errorName);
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
    const isLoginAttempt = policy.loginPathPrefixes.some((prefix) => path.startsWith(prefix));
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
      throw new ConsoleApiError(resp.status, msg, errorName);
    }
    return data as T;
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new ConsoleApiError(resp.status, text || `HTTP ${resp.status}`, errorName);
  }
  return text as unknown as T;
}
