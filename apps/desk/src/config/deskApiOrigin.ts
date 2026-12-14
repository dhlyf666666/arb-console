/**
 * 物理隔离只读观测网关（`arb-desk-api`，端口 `:8081`）连接源解析、严格 URL 校验与本地存储。
 * 安全红线：
 * 1. 严禁从任何 URL Query 参数读取或覆盖 API Origin，杜绝钓鱼链接诱导 Bearer 令牌外泄。
 * 2. 仅允许 `http:` / `https:` 协议，禁止内嵌凭据、查询参数、片段或非根路径；
 *    在非本地 HTTPS 生产页面上下文中，除 `localhost` / `127.0.0.1` 外严禁降级连接明文 `http:`。
 */

declare global {
  interface Window {
    __ARB_DESK_RUNTIME_CONFIG__?: {
      deskApiOrigin?: string;
    };
  }
}

export const DESK_API_ORIGIN_STORAGE_KEY = 'arb_desk_api_origin_v1';
export const DESK_SESSION_STORAGE_KEY = 'arb_desk_session_v1';

export type DeskOriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; error: string };

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

/**
 * 严格校验并规范化观测网关 API Origin：拒绝危险协议、内嵌账密、非根路径及生产 HTTPS 明文降级。
 */
export function validateDeskApiOriginInput(raw: string): DeskOriginValidationResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: true, origin: '' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(candidate)) {
    if (candidate.includes(':')) {
      const schemeProbe = candidate.split(':')[0].toLowerCase();
      if (['javascript', 'data', 'vbscript', 'file', 'ws', 'wss', 'ftp'].includes(schemeProbe)) {
        return { ok: false, error: '仅允许 http:// 或 https:// 观测网关地址' };
      }
    }
    const hostPart = candidate.split('/')[0].split(':')[0];
    const defaultScheme = isLoopbackHost(hostPart) ? 'http://' : 'https://';
    candidate = `${defaultScheme}${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: '无效的观测网关 URL 格式' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅允许 http:// 或 https:// 协议' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '禁止在 API 地址中内嵌用户名或密码凭据' };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: 'API Origin 不允许包含查询参数或锚点' };
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath !== '' && cleanPath !== '/api') {
    return { ok: false, error: 'API Origin 仅允许根域名与端口（不含额外子路径）' };
  }

  if (
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:' &&
    !isLoopbackHost(window.location.hostname) &&
    parsed.protocol === 'http:' &&
    !isLoopbackHost(parsed.hostname)
  ) {
    return { ok: false, error: 'HTTPS 生产环境严禁连接非本地明文 http:// 观测网关' };
  }

  return { ok: true, origin: parsed.origin };
}

/**
 * 规范化观测网关 API Origin；校验失败时抛出异常阻断请求发送。
 */
export function normalizeDeskApiOriginInput(raw: string): string {
  const res = validateDeskApiOriginInput(raw);
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.origin;
}

export function computeDefaultDeskApiOrigin(): string {
  const tryAccept = (candidate: string | undefined | null): string | null => {
    if (!candidate || !candidate.trim()) return null;
    const check = validateDeskApiOriginInput(candidate);
    return check.ok && check.origin ? check.origin : null;
  };

  try {
    const saved = tryAccept(localStorage.getItem(DESK_API_ORIGIN_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // 隐私模式跳过
  }

  if (typeof window !== 'undefined') {
    const runtimeAccepted = tryAccept(window.__ARB_DESK_RUNTIME_CONFIG__?.deskApiOrigin);
    if (runtimeAccepted) return runtimeAccepted;
  }

  const envMap = (import.meta as unknown as { env?: Record<string, string> }).env;
  const envAccepted =
    tryAccept(envMap?.VITE_DESK_API_ORIGIN) ??
    tryAccept(envMap?.VITE_ARB_DESK_API_URL);
  if (envAccepted) return envAccepted;

  if (typeof window !== 'undefined') {
    const { protocol, hostname, port } = window.location;
    if (port === '3001' || port === '5174' || port === '4174') {
      return '';
    }
    if (hostname === '127.0.0.1' || hostname === 'localhost') {
      return `${protocol}//${hostname}:8081`;
    }
    return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
  }

  return 'http://127.0.0.1:8081';
}

export function toDeskWsBaseUrl(apiOrigin: string): string {
  if (!apiOrigin && typeof window !== 'undefined') {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${window.location.host}`;
  }
  const check = validateDeskApiOriginInput(apiOrigin);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const base = check.origin || 'http://127.0.0.1:8081';
  if (base.startsWith('https://')) {
    return `wss://${base.slice('https://'.length)}`;
  }
  if (base.startsWith('http://')) {
    return `ws://${base.slice('http://'.length)}`;
  }
  return base;
}
