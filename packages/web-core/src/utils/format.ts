/**
 * 金融数值、高精度十进制科学计数法展开、基点（bps）、毫秒时间戳与订单簿/资金费率派生格式化工具函数。
 * 遵循量化防退化规范：缺失、空串、布尔、NaN 或非有限数值一律悲观闭合（Fail-Closed）返回 `'—'`，严禁静默伪造 `0.00`。
 */

const MAX_DECIMAL_EXPONENT = 100;
const SCIENTIFIC_DECIMAL_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

/**
 * 严格校验并解析有限数值；对 `null`、`undefined`、空串、纯空白、布尔值、`NaN`、`±Infinity`、对象与数组返回 `null`。
 */
export function parseStrictFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * 将十进制字符串或有限数字（含 `1.5e-10`、`-2.5E-8`、`1e6` 科学计数法）确定性展开为纯十进制字符串。
 * 非法输入或极端越界指数返回 `null`。
 */
export function expandScientificDecimal(raw: unknown): string | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (Object.is(raw, -0) || raw === 0) return '0';
  } else if (typeof raw !== 'string') {
    return null;
  }

  const text = String(raw).trim();
  if (!text) return null;

  const match = SCIENTIFIC_DECIMAL_PATTERN.exec(text);
  if (!match) return null;

  const sign = match[1] === '-' ? '-' : '';
  const intDigits = match[2] ?? '0';
  const fracDigits = match[3] ?? match[4] ?? '';
  const exp = match[5] !== undefined ? Number.parseInt(match[5], 10) : 0;

  if (!Number.isSafeInteger(exp) || Math.abs(exp) > MAX_DECIMAL_EXPONENT) {
    return null;
  }

  const combined = `${intDigits}${fracDigits}`;
  if (/^0+$/.test(combined)) {
    return '0';
  }

  const decimalPos = intDigits.length + exp;
  if (decimalPos <= 0) {
    const leadingZeros = '0'.repeat(-decimalPos);
    const frac = `${leadingZeros}${combined}`;
    return `${sign}0.${frac}`;
  }
  if (decimalPos >= combined.length) {
    const trailingZeros = '0'.repeat(decimalPos - combined.length);
    const normalizedInt = `${combined}${trailingZeros}`.replace(/^0+(?=\d)/, '');
    return `${sign}${normalizedInt}`;
  }

  const left = combined.slice(0, decimalPos).replace(/^0+(?=\d)/, '') || '0';
  const right = combined.slice(decimalPos);
  return `${sign}${left}.${right}`;
}

/**
 * 将十进制数字或字符串（支持科学计数法）无损缩放为 `10^scale` 定点 `BigInt`。
 * 非法或缺失输入返回 `null`。
 */
export function decimalToScaledBigInt(raw: unknown, scale = 18): bigint | null {
  if (!Number.isInteger(scale) || scale < 0 || scale > MAX_DECIMAL_EXPONENT) {
    return null;
  }
  const expanded = expandScientificDecimal(raw);
  if (expanded === null) return null;

  const neg = expanded.startsWith('-');
  const unsigned = neg ? expanded.slice(1) : expanded;
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const intPart = intPartRaw || '0';
  const scaledFrac = fracPartRaw.padEnd(scale, '0').slice(0, scale);
  const digits = `${intPart}${scaledFrac}`.replace(/^0+(?=\d)/, '') || '0';
  const value = BigInt(digits);
  if (value === 0n) return 0n;
  return neg ? -value : value;
}

/**
 * 将定点 `BigInt` 还原为去除冗余尾零的精确十进制字符串。
 */
export function scaledBigIntToDecimal(value: bigint, scale = 18): string {
  if (value === 0n) return '0';
  const neg = value < 0n;
  const abs = neg ? -value : value;
  if (scale <= 0) {
    return `${neg ? '-' : ''}${abs.toString()}`;
  }
  const padded = abs.toString().padStart(scale + 1, '0');
  const splitIdx = padded.length - scale;
  const intPart = padded.slice(0, splitIdx) || '0';
  const fracPart = padded.slice(splitIdx).replace(/0+$/, '');
  return fracPart ? `${neg ? '-' : ''}${intPart}.${fracPart}` : `${neg ? '-' : ''}${intPart}`;
}

/**
 * 去除数量字符串末尾无效小数零；优先展开科学计数法，绝不截断或篡改指数（如 `1.5e-10` -> `0.00000000015`）。
 */
export function trimQuantityZeros(raw: unknown): string {
  const expanded = expandScientificDecimal(raw);
  if (expanded === null) return '—';
  if (!expanded.includes('.')) {
    return expanded === '-0' ? '0' : expanded;
  }
  const trimmed = expanded.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

/**
 * 格式化数值并支持指定小数位数；缺失或非法输入闭合返回 `'—'`。
 */
export function fmtNum(val: unknown, digits = 2): string {
  const n = parseStrictFiniteNumber(val);
  if (n === null) return '—';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * 格式化无符号/带负号美元金额（如 `$1,250.50` 或 `−$12.30`）；缺失或非法输入闭合返回 `'—'`。
 */
export function fmtUsd(val: unknown, digits = 2): string {
  const n = parseStrictFiniteNumber(val);
  if (n === null) return '—';
  const absText = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return n < 0 ? `−$${absText}` : `$${absText}`;
}

/**
 * 格式化显式带正负号的美元损益金额（如 `+$12.3400`、`−$1.0109`）；缺失或非法输入闭合返回 `'—'`。
 */
export function fmtSignedUsd(val: unknown, digits = 4): string {
  const n = parseStrictFiniteNumber(val);
  if (n === null) return '—';
  const abs = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  if (n > 0) return `+$${abs}`;
  if (n < 0) return `−$${abs}`;
  return `$${abs}`;
}

/**
 * 将基点（bps）转换为带百分比对照的可读文本；缺失或非法输入闭合返回 `'—'`。
 */
export function bpsToPctText(bps: unknown, bpsDigits = 2): string {
  const n = parseStrictFiniteNumber(bps);
  if (n === null) return '—';
  const pct = n / 100;
  return `${n.toFixed(bpsDigits)} bps (${pct >= 0 ? '+' : ''}${pct.toFixed(3)}%)`;
}

/**
 * 格式化毫秒时间戳为 `HH:mm:ss` 本地时间。
 */
export function fmtTime(tsMs: number | null | undefined): string {
  if (!tsMs || tsMs <= 0) return '—';
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

/**
 * 格式化毫秒时间戳为 `YYYY-MM-DD HH:mm:ss`。
 */
export function fmtDateTime(tsMs: number | null | undefined): string {
  if (!tsMs || tsMs <= 0) return '—';
  const d = new Date(tsMs);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 将运行时长秒数格式化为紧凑的 `Xd Xh Xm Xs` 视图文本；未水合缺失时闭合返回 `'—'`。
 */
export function fmtUptime(secs: number | null | undefined): string {
  const parsed = parseStrictFiniteNumber(secs);
  if (parsed === null || parsed < 0) return '—';
  const s = Math.floor(parsed);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${rem}s`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

/**
 * HTML 属性与文本安全转义工具。
 */
export function escapeText(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 从后端 `OrderBookSnapshot`（`bids`/`asks` 数组）提取买一、卖一与中间价点差（bps）。
 */
export function extractOrderBookTopMetrics(book: {
  bids?: ReadonlyArray<{ price: string | number; quantity: string | number }>;
  asks?: ReadonlyArray<{ price: string | number; quantity: string | number }>;
  best_bid?: string | number | null;
  best_ask?: string | number | null;
  spread_bps?: string | number | null;
}): {
  bestBid: number | null;
  bestAsk: number | null;
  spreadBps: number | null;
} {
  const bestBid = parseStrictFiniteNumber(book.bids?.[0]?.price ?? book.best_bid);
  const bestAsk = parseStrictFiniteNumber(book.asks?.[0]?.price ?? book.best_ask);
  const explicitSpread = parseStrictFiniteNumber(book.spread_bps);
  if (explicitSpread !== null) {
    return { bestBid, bestAsk, spreadBps: explicitSpread };
  }
  if (bestBid !== null && bestAsk !== null && bestBid > 0 && bestAsk > 0) {
    const mid = (bestBid + bestAsk) / 2;
    const spreadBps = mid > 0 ? ((bestAsk - bestBid) / mid) * 10000 : null;
    return { bestBid, bestAsk, spreadBps };
  }
  return { bestBid, bestAsk, spreadBps: null };
}

/**
 * 根据交易所结算周期计算单次资金费率折合年化收益率百分比（Hyperliquid 1h 结算 = 每日 24 次，其余默认 8h 结算 = 每日 3 次）。
 */
export function computeAnnualizedFundingPct(tick: {
  exchange?: string;
  funding_rate?: string | number | null;
  annualized_pct?: string | number | null;
  funding_interval_hours?: number | null;
}): number | null {
  const explicit = parseStrictFiniteNumber(tick.annualized_pct);
  if (explicit !== null) return explicit;
  const rate = parseStrictFiniteNumber(tick.funding_rate);
  if (rate === null) return null;
  const defaultHours = String(tick.exchange || '').toLowerCase() === 'hyperliquid' ? 1 : 8;
  const intervalHours = Math.min(24, Math.max(1, Number(tick.funding_interval_hours || defaultHours)));
  return rate * (24 / intervalHours) * 365 * 100;
}
