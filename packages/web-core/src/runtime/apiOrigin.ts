/**
 * 双端共享 API Origin 解析、严格安全校验与 WebSocket 基础 URL 转换底座（零管理面私有耦合）。
 * 安全不变量：
 * 1. 严禁从任何浏览器 URL 查询参数读取或覆盖后端地址，防止钓鱼链接诱导 Bearer 令牌外泄。
 * 2. 仅允许 `http:` / `https:` 协议，拒绝内嵌凭据、查询参数、锚点及非根子路径。
 * 3. 在非本地 HTTPS 生产页面上下文中，除回环地址外严禁降级连接明文 `http:`。
 */

export type ApiOriginValidationResult =
  | { ok: true; origin: string }
  | { ok: false; error: string };

const FORBIDDEN_SCHEMES = new Set([
  'javascript',
  'data',
  'vbscript',
  'file',
  'ws',
  'wss',
  'ftp',
]);

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

/**
 * 严格校验并规范化控制台后端 API Origin：拦截危险协议、内嵌账密、非根路径及生产 HTTPS 明文降级。
 */
export function validateConsoleApiOriginInput(
  raw: string,
  serviceLabel = '后端服务'
): ApiOriginValidationResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: true, origin: '' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(candidate)) {
    if (candidate.includes(':')) {
      const schemeProbe = candidate.split(':')[0].toLowerCase();
      if (FORBIDDEN_SCHEMES.has(schemeProbe)) {
        return { ok: false, error: `仅允许 http:// 或 https:// ${serviceLabel}地址` };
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
    return { ok: false, error: `无效的${serviceLabel} URL 格式` };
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
    return { ok: false, error: `HTTPS 生产环境严禁连接非本地明文 http:// ${serviceLabel}` };
  }

  return { ok: true, origin: parsed.origin };
}

/**
 * 规范化用户输入的 API Origin；校验失败时立即抛出明确错误阻断请求。
 */
export function normalizeConsoleApiOriginInput(
  raw: string,
  serviceLabel = '后端服务'
): string {
  const res = validateConsoleApiOriginInput(raw, serviceLabel);
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.origin;
}

export interface ComputeDefaultOriginOptions {
  storageKey: string;
  runtimeOrigin?: string;
  envCandidates?: ReadonlyArray<string | undefined>;
  devProxyPorts: readonly string[];
  defaultLocalPort: number;
  serviceLabel?: string;
}

/**
 * 按优先级（本地已校验持久化 -> 运行时注入配置 -> 构建期环境变量 -> 本地开发代理 / 默认端口）解析默认 API Origin。
 */
export function computeDefaultConsoleApiOrigin(opts: ComputeDefaultOriginOptions): string {
  const {
    storageKey,
    runtimeOrigin,
    envCandidates = [],
    devProxyPorts,
    defaultLocalPort,
    serviceLabel = '后端服务',
  } = opts;

  const tryAccept = (candidate: string | undefined | null): string | null => {
    if (!candidate || !candidate.trim()) return null;
    const check = validateConsoleApiOriginInput(candidate, serviceLabel);
    return check.ok && check.origin ? check.origin : null;
  };

  try {
    if (typeof localStorage !== 'undefined') {
      const saved = tryAccept(localStorage.getItem(storageKey));
      if (saved) return saved;
    }
  } catch {
    // 浏览器隐私沙箱禁用 localStorage 时继续按运行时配置解析
  }

  const runtimeAccepted = tryAccept(runtimeOrigin);
  if (runtimeAccepted) return runtimeAccepted;

  for (const envVal of envCandidates) {
    const accepted = tryAccept(envVal);
    if (accepted) return accepted;
  }

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port } = window.location;
    if (devProxyPorts.includes(port)) {
      return '';
    }
    if (hostname === '127.0.0.1' || hostname === 'localhost') {
      return `${protocol}//${hostname}:${defaultLocalPort}`;
    }
    return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
  }

  return `http://127.0.0.1:${defaultLocalPort}`;
}

/**
 * 将已校验的 HTTP(S) Origin 转换为对应的 `ws://` 或 `wss://` WebSocket 基础地址。
 */
export function toConsoleWsBaseUrl(
  apiOrigin: string,
  defaultLocalPort: number,
  serviceLabel = '后端服务'
): string {
  if (!apiOrigin && typeof window !== 'undefined' && window.location) {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${window.location.host}`;
  }
  const check = validateConsoleApiOriginInput(apiOrigin, serviceLabel);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const base = check.origin || `http://127.0.0.1:${defaultLocalPort}`;
  if (base.startsWith('https://')) {
    return `wss://${base.slice('https://'.length)}`;
  }
  if (base.startsWith('http://')) {
    return `ws://${base.slice('http://'.length)}`;
  }
  return base;
}
