/**
 * 管控面后端（`arb-control-plane`，端口 `:8080`）连接源解析、严格 URL 安全校验与本地存储管理。
 * 安全红线：
 * 1. 严禁从 URL Query 参数（如 `?admin_api=`）自动读取或覆盖后端地址，防止钓鱼链接劫持 Bearer Token。
 * 2. 仅允许 `http:` / `https:` 协议且禁止内嵌凭据、查询参数、片段或非根业务路径；
 *    在非本地 HTTPS 生产页面上下文中，除 `localhost` / `127.0.0.1` 外严禁降级连接明文 `http:`。
 */

declare global {
  interface Window {
    __ARB_RUNTIME_CONFIG__?: {
      controlPlaneOrigin?: string;
    };
  }
}

export const ADMIN_API_ORIGIN_STORAGE_KEY = 'arb_admin_api_origin_v1';
export const ADMIN_SESSION_STORAGE_KEY = 'arb_admin_session_v1';

export type ApiOriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; error: string };

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

/**
 * 严格校验并规范化管控面 API Origin：拒绝危险协议、内嵌账密、非根路径及生产 HTTPS 明文降级。
 */
export function validateAdminApiOriginInput(raw: string): ApiOriginValidationResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: true, origin: '' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(candidate)) {
    if (candidate.includes(':')) {
      const schemeProbe = candidate.split(':')[0].toLowerCase();
      if (['javascript', 'data', 'vbscript', 'file', 'ws', 'wss', 'ftp'].includes(schemeProbe)) {
        return { ok: false, error: '仅允许 http:// 或 https:// 管控面地址' };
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
    return { ok: false, error: '无效的管控面 URL 格式' };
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
    return { ok: false, error: 'HTTPS 生产环境严禁连接非本地明文 http:// 管控面' };
  }

  return { ok: true, origin: parsed.origin };
}

/**
 * 规范化用户输入的管控端 API Origin；校验失败时抛出明确异常以阻断请求发送。
 */
export function normalizeApiOriginInput(raw: string): string {
  const res = validateAdminApiOriginInput(raw);
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.origin;
}

/**
 * 计算当前环境下默认管控面 Origin（支持本地 `:5173` Vite 代理与跨子域独立部署，并执行安全校验）。
 */
export function computeDefaultAdminApiOrigin(): string {
  const tryAccept = (candidate: string | undefined | null): string | null => {
    if (!candidate || !candidate.trim()) return null;
    const check = validateAdminApiOriginInput(candidate);
    return check.ok && check.origin ? check.origin : null;
  };

  try {
    const saved = tryAccept(localStorage.getItem(ADMIN_API_ORIGIN_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // 隐私模式或测试沙箱跳过
  }

  if (typeof window !== 'undefined') {
    const runtimeAccepted = tryAccept(window.__ARB_RUNTIME_CONFIG__?.controlPlaneOrigin);
    if (runtimeAccepted) return runtimeAccepted;
  }

  const envMap = (import.meta as unknown as { env?: Record<string, string> }).env;
  const envAccepted =
    tryAccept(envMap?.VITE_CONTROL_PLANE_ORIGIN) ??
    tryAccept(envMap?.VITE_ARB_ADMIN_API_URL);
  if (envAccepted) return envAccepted;

  if (typeof window !== 'undefined') {
    const { protocol, hostname, port } = window.location;
    if (port === '3000' || port === '5173' || port === '4173') {
      return '';
    }
    if (hostname === '127.0.0.1' || hostname === 'localhost') {
      return `${protocol}//${hostname}:8080`;
    }
    return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
  }

  return 'http://127.0.0.1:8080';
}

/**
 * 将 HTTP Origin 转换为对应的 WebSocket 基础 URL（`ws://` 或 `wss://`）。
 */
export function toWsBaseUrl(apiOrigin: string): string {
  if (!apiOrigin && typeof window !== 'undefined') {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${window.location.host}`;
  }
  const check = validateAdminApiOriginInput(apiOrigin);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const base = check.origin || 'http://127.0.0.1:8080';
  if (base.startsWith('https://')) {
    return `wss://${base.slice('https://'.length)}`;
  }
  if (base.startsWith('http://')) {
    return `ws://${base.slice('http://'.length)}`;
  }
  return base;
}
