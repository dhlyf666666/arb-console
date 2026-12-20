/**
 * 管理端专属策略默认杠杆推荐、交易所账户区域/密钥核验状态推导辅助函数。
 */

import type { ExchangeAccount } from '../types/domain';

export type AccountToneLevel = 'positive' | 'warning' | 'negative' | 'cyan' | 'muted';

/**
 * 返回各策略模型推荐的默认最优合约杠杆倍数。
 */
export function defaultOptimalLeverageForArchetype(archetype: string): number {
  switch (archetype) {
    case 'spatial_maker_taker':
    case 'perp_spatial_taker':
    case 'lead_lag_maker_basis_mr':
    case 'quant_ofi_lead_lag':
      return 5;
    case 'derivatives_funding_lifecycle':
    case 'cross_perp_funding_arb':
    case 'perp_basis_mean_reversion':
    case 'quant_funding_snapback':
    case 'quant_adaptive_grid':
    case 'quant_pair_mean_reversion':
    case 'quant_mtf_trend_trailing':
    case 'quant_oi_funding_squeeze':
    case 'quant_cvd_absorption_divergence':
      return 3;
    case 'dislocation_wick_sniper':
    case 'quant_hl_cascade':
    case 'quant_obi_reversal':
    case 'quant_vol_breakout':
    case 'quant_xs_momentum':
    case 'quant_ml_gbdt':
    case 'quant_bollinger_limit_fade':
    case 'quant_as_market_maker':
      return 2;
    default:
      return 1;
  }
}

/**
 * 推导各交易所推荐机房区域与服务器标准时区信息。
 */
export function resolveAccountRegionView(acc: Partial<ExchangeAccount>): {
  regionCode: string;
  regionLabel: string;
  timezone: string;
  utcOffset: string;
} {
  const ex = String(acc.exchange || 'binance').toLowerCase();
  const defaults: Record<string, [string, string, string, string]> = {
    binance: ['ap-northeast-1', '东京 (ap-northeast-1)', 'Asia/Tokyo', 'UTC+9'],
    hyperliquid: ['ap-northeast-1', '东京 (ap-northeast-1)', 'UTC', 'UTC+0'],
    okx: ['ap-east-1', '香港 (ap-east-1)', 'Asia/Hong_Kong', 'UTC+8'],
    bybit: ['ap-southeast-1', '新加坡 (ap-southeast-1)', 'Asia/Singapore', 'UTC+8'],
    hotcoin: ['ap-southeast-1', '新加坡 (ap-southeast-1)', 'Asia/Singapore', 'UTC+8'],
    astralx: ['ap-southeast-1', '新加坡 (ap-southeast-1)', 'Asia/Singapore', 'UTC+8'],
  };
  const [regionCode, regionLabel, timezone, utcOffset] =
    defaults[ex] ?? defaults.binance;
  return {
    regionCode,
    regionLabel,
    timezone,
    utcOffset,
  };
}

const ACCESS_FRESH_WINDOW_MS = 300_000;

/** 按最近一次密钥核验结果与语义分类展示访问状态，严格区分解密失败、瞬态超时与真实鉴权拒绝。 */
export function evaluateAccountAccessStatus(
  acc: Pick<
    ExchangeAccount,
    | 'enabled'
    | 'environment'
    | 'has_api_key'
    | 'credentials_decryptable'
    | 'credential_access'
    | 'last_verify_outcome'
    | 'last_verify_error'
  >,
  isEn = false
): { tone: AccountToneLevel; label: string; hint?: string } {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  if (!acc.enabled) {
    return { tone: 'muted', label: tr('账户停用', 'Disabled') };
  }
  if (acc.environment === 'local_paper') {
    return { tone: 'muted', label: tr('无需验证', 'Not Required') };
  }
  if (
    acc.credentials_decryptable === false ||
    acc.last_verify_outcome === 'decryption_failed'
  ) {
    return {
      tone: 'warning',
      label: tr('密钥需重存', 'Re-save Key'),
      hint: tr('旧密文无法解密，请点编辑重填', 'Legacy ciphertext unreadable; edit to re-save'),
    };
  }
  const access = acc.credential_access;
  if (!access && !acc.has_api_key) {
    return { tone: 'muted', label: tr('未配置', 'Not Configured') };
  }
  if (acc.last_verify_outcome === 'transport_unreachable' && !access?.authenticated) {
    return {
      tone: 'warning',
      label: tr('连接超时', 'Timeout'),
      hint: acc.last_verify_error || tr('交易所接口超时，非密钥错误', 'Exchange timeout, not key error'),
    };
  }
  if (!access?.checked_at_ms || access.authenticated == null) {
    return { tone: 'warning', label: tr('待验证', 'Unverified') };
  }
  if (!access.authenticated) {
    return {
      tone: 'negative',
      label: tr('访问异常', 'Auth Failed'),
      hint: acc.last_verify_error || undefined,
    };
  }
  if (Date.now() - access.checked_at_ms > ACCESS_FRESH_WINDOW_MS) {
    return { tone: 'warning', label: tr('待复查', 'Recheck Due') };
  }
  return { tone: 'positive', label: tr('正常', 'Verified') };
}
