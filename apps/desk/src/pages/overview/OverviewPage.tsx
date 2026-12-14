/**
 * 观测台全景收益与金库遥测只读首页（`desk-overview`）：
 * 对齐 `treasury.total_protected_nav_usd`、`treasury.wallet_equity_usd` 与 `hlp_vault.deposited_equity_usdc` / `can_withdraw`。
 */

import { AttributionTable } from './AttributionTable';
import React, { useMemo } from 'react';
import {
  computeRealizedCashLedger,
  fmtDateTime,
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function OverviewPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const cash = useMemo(
    () => computeRealizedCashLedger(state?.exchange_ledger, isEn),
    [state?.exchange_ledger, isEn]
  );
  const hlp = state?.treasury?.hlp_vault;
  const activeCount = (state?.live_strategies ?? []).filter((s) => s.enabled).length;

  return (
    <section id="view-desk-overview" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('受保护总资产净值 (Protected NAV)', 'Protected Total NAV')}</span>
          <div className="kpi-value">
            {fmtUsd(state?.treasury?.total_protected_nav_usd, 2)}
          </div>
          <div className="kpi-sub">
            {t('钱包权益: ', 'Wallet: ')}
            {fmtUsd(state?.treasury?.wallet_equity_usd, 2)} · {t('在途: ', 'In-Flight: ')}
            {fmtUsd(state?.treasury?.in_flight_usd, 2)}
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{t('主网永续现金账本净盈亏', 'Perp Cash-Ledger Net PnL')}</span>
          <div className={`kpi-value ${cash.netTone}`}>{cash.netText}</div>
          <div className="kpi-sub">{cash.breakdownText}</div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{t('今日已实现盈亏 / 当前敞口', 'Daily Realized / Exposure')}</span>
          <div className="kpi-value">
            {fmtSignedUsd(state?.risk?.daily_realized_pnl_usd, 2)}
          </div>
          <div className="kpi-sub">
            {t('敞口: ', 'Exposure: ')}
            {fmtUsd(state?.risk?.current_total_exposure_usd, 2)}
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{t('已启用策略 / 在线节点', 'Enabled Strategies / Workers')}</span>
          <div className="kpi-value cyan-text">
            {state?.live_strategies ? activeCount : '—'} /{' '}
            {state?.fleet?.online_workers_count ?? '—'}
          </div>
          <div className="kpi-sub">
            {t('累计成交: ', 'Fills: ')}
            {state?.stats?.trades_filled ?? '—'}
          </div>
        </div>
      </div>

      <div id="desk-hlp-vault-panel" className="panel">
        <div className="panel-header">
          <span className="panel-title">
            {t('Hyperliquid HLP 金库', 'Hyperliquid HLP Official Vault Telemetry')}
          </span>
          <span className="tag tag-cyan">{t('只读审计', 'Read-Only Audit')}</span>
        </div>
        <div className="panel-body grid-3">
          <div>
            <span className="muted">{t('当前金库持仓权益', 'Vault Equity')}</span>
            <div className="kpi-value">{fmtUsd(hlp?.deposited_equity_usdc, 2)}</div>
          </div>
          <div>
            <span className="muted">{t('参考年化 APR / 全网 TVL', 'APR / Protocol TVL')}</span>
            <div className="kpi-value pos">
              {hlp?.apr_pct != null ? `${fmtNum(hlp.apr_pct, 2)}%` : '—'} ·{' '}
              {hlp?.tvl_usd != null ? `$${fmtNum(Number(hlp.tvl_usd) / 1e6, 1)}M` : '—'}
            </div>
          </div>
          <div>
            <span className="muted">{t('96 小时锁定期状态', '96h Lockup Status')}</span>
            <div className="mono">
              {hlp?.can_withdraw
                ? t('已解锁', 'Unlocked')
                : hlp?.locked_until_ms
                  ? fmtDateTime(hlp.locked_until_ms)
                  : '—'}
            </div>
          </div>
        </div>
      </div>
      <AttributionTable snapshot={state?.waterfall} />
    </section>
  );
}
