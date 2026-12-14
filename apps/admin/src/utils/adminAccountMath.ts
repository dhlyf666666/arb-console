/**
 * 管理端专属策略默认杠杆推荐、账户池配额超配核算与交易所账户区域/密钥核验状态推导辅助函数。
 */

import { parseStrictFiniteNumber } from '@arb/web-core';
import type { AccountPoolUsageView, ExchangeAccount } from '../types/domain';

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
      return 3;
    case 'dislocation_wick_sniper':
    case 'quant_hl_cascade':
    case 'quant_obi_reversal':
    case 'quant_vol_breakout':
    case 'quant_xs_momentum':
    case 'quant_ml_gbdt':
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

/**
 * 评估交易所账户的真实 API 鉴权核验状态。
 */
export function evaluateAccountAccessStatus(
  acc: Partial<ExchangeAccount>,
  isEn = false
): { tone: AccountToneLevel; label: string; checkedNote: string } {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  if (acc.enabled === false) {
    return { tone: 'muted', label: tr('账户停用', 'Disabled'), checkedNote: '' };
  }
  if (!acc.has_credentials && !acc.masked_api_key) {
    return { tone: 'muted', label: tr('未配置', 'Not Configured'), checkedNote: '' };
  }
  // 部分账户快照只带检查时间，等待明确的鉴权结果后再展示成功。
  if (!acc.last_auth_check_ms || acc.last_auth_ok == null) {
    return { tone: 'warning', label: tr('待验证', 'Unverified'), checkedNote: '' };
  }
  if (acc.last_auth_ok === false) {
    return {
      tone: 'negative',
      label: tr('访问异常', 'Auth Failed'),
      checkedNote: acc.last_auth_message || '',
    };
  }
  if (Date.now() - acc.last_auth_check_ms > ACCESS_FRESH_WINDOW_MS) {
    return { tone: 'warning', label: tr('待复查', 'Recheck Due'), checkedNote: '' };
  }
  return {
    tone: 'positive',
    label: tr('正常', 'Verified'),
    checkedNote: acc.last_auth_message || '',
  };
}

export interface EvaluatedAccountPoolRow extends AccountPoolUsageView {
  isOverAllocated: boolean;
}

/**
 * 评估同账户池多策略分配资金与真实钱包权益的超配比率。
 */
export function evaluateAccountPoolRows(
  rows: readonly AccountPoolUsageView[]
): EvaluatedAccountPoolRow[] {
  return rows.map((r) => {
    const ratio = parseStrictFiniteNumber(r.over_allocation_ratio) ?? 0;
    const allocated = parseStrictFiniteNumber(r.total_allocated_usd) ?? 0;
    const equity = parseStrictFiniteNumber(r.wallet_equity_usd) ?? 0;
    return {
      ...r,
      isOverAllocated: ratio > 1.05 || (equity > 0 && allocated > equity * 1.05),
    };
  });
}
