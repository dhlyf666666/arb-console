/**
 * 全景收益总览。策略累计、交易所账本与本轮引擎统计按各自的统计范围展示。
 */

import React, { useMemo } from 'react';
import {
  RecordStatus,
  PnlAmount,
  computeRealizedCashLedger,
  fmtDateTime,
  fmtNum,
  fmtUsd,
  useI18n,
} from '@arb/web-core';
import { StrategyTotals } from '../../components/StrategyTotals';
import type { AdminViewId } from '../../config/navigation';
import type { DashboardStatePayload } from '../../types/domain';

export interface OverviewPageProps {
  state: DashboardStatePayload | null;
  onNavigate: (view: AdminViewId, tab?: string) => void;
}

export default function OverviewPage({
  state,
  onNavigate,
}: OverviewPageProps): React.ReactElement {
  const { isEn, t } = useI18n();
  const cashLedger = useMemo(
    () => computeRealizedCashLedger(state?.exchange_ledger, isEn),
    [state?.exchange_ledger, isEn]
  );

  const treasury = state?.treasury;
  const hlp = treasury?.hlp_vault;
  const stats = state?.stats;
  const risk = state?.risk;
  const activeStrategies = (state?.live_strategies ?? []).filter((s) => s.enabled).length;

  return (
    <section id="view-adm-overview" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {risk?.circuit_breaker_active ? (
        <div className="alert-banner tone-neg" role="alert">
          <div>
            <strong>{t('全局紧急熔断生效中：', 'Global Circuit Breaker Active: ')}</strong>
            <span>{risk.circuit_breaker_reason || t('所有实盘新发单已冻结', 'New live orders blocked')}</span>
          </div>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => onNavigate('adm-global')}
          >
            {t('前往引擎控制解除', 'Manage Engine')}
          </button>
        </div>
      ) : null}

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('受保护总资产净值 (Protected NAV)', 'Protected Total NAV')}</span>
          <div className="kpi-value">{fmtUsd(treasury?.total_protected_nav_usd, 2)}</div>
          <div className="kpi-sub">
            {t('钱包权益: ', 'Wallet: ')}
            {fmtUsd(treasury?.wallet_equity_usd, 2)} · {t('在途: ', 'In-Flight: ')}
            {fmtUsd(treasury?.in_flight_usd, 2)}
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">
            {t('30天主网永续现金账本净盈亏', '30d Live Perp Cash-Ledger Net')}
          </span>
          <div className={`kpi-value ${cashLedger.netTone}`}>{cashLedger.netText}</div>
          <div className="kpi-sub">{cashLedger.breakdownText}</div>
        </div>

        <div className="kpi-card">
          <button type="button" className="strategy-totals-link" onClick={() => onNavigate('adm-instances')}
            title={t('查看策略列表，核对所有阶段的累计已实现盈亏', 'Review realized PnL for all stages in the strategy list')}>
            <StrategyTotals instances={state?.instances} />
          </button>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{t('已启用实盘策略 / 在线节点', 'Enabled Live Strategies / Workers')}</span>
          <div className="kpi-value cyan-text">
            {state?.live_strategies ? activeStrategies : '—'} /{' '}
            {state?.fleet?.online_workers_count ?? '—'}
          </div>
          <div className="kpi-sub">
            {t('当前总敞口: ', 'Total Exposure: ')}
            {fmtUsd(risk?.current_total_exposure_usd, 2)}
          </div>
        </div>
      </div>

      <div id="adm-hlp-vault-panel" className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              {t('Hyperliquid HLP 金库', 'Hyperliquid HLP Protocol Vault Telemetry')}
            </h2>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)', marginTop: 2 }}>
              {t(
                '零提币密钥安全模型 · 仅允许自有现货与协议金库间内部划转',
                'Zero-withdrawal-key safety model · Internal protocol vault transfers only'
              )}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-xs btn-tinted"
            onClick={() => onNavigate('adm-treasury')}
          >
            {t('金库划转管控', 'Manage Vault')}
          </button>
        </div>

        <div className="panel-body">
          <div className="grid-3">
            <div>
              <div className="kpi-label">{t('当前 HLP 金库持仓权益', 'Deposited HLP Equity')}</div>
              <div className="kpi-value">{fmtUsd(hlp?.deposited_equity_usdc, 2)}</div>
            </div>
            <div>
              <div className="kpi-label">{t('30天参考年化收益率 (APR)', 'Reference 30d APR')}</div>
              <div className="kpi-value pos">
                {hlp?.apr_pct != null ? `${fmtNum(hlp.apr_pct, 2)}%` : '—'}
              </div>
            </div>
            <div>
              <div className="kpi-label">{t('96 小时解锁状态 / 协议总 TVL', '96h Lockup / Protocol TVL')}</div>
              <div style={{ fontWeight: 600, marginTop: 4 }}>
                {hlp?.can_withdraw ? (
                  <span className="tag tag-positive">{t('可随时赎回', 'Unlocked')}</span>
                ) : hlp?.locked_until_ms ? (
                  <span className="tag tag-warning">
                    {t('锁定至 ', 'Locked until ')}
                    {fmtDateTime(hlp.locked_until_ms)}
                  </span>
                ) : (
                  <span className="tag">{t('待同步', 'Syncing')}</span>
                )}
                <span className="mono muted" style={{ marginLeft: 8 }}>
                  TVL {hlp?.tvl_usd != null ? `$${fmtNum(Number(hlp.tvl_usd) / 1_000_000, 1)}M` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('最近成交与回滚', 'Latest Execution & Rollback Feed')}</h3>
          <div className="engine-totals muted"
            title={t('从本次引擎启动或最近一次清空统计起计算', 'Since engine startup or the latest statistics reset')}>
            <span>{t('本轮引擎盈亏', 'Engine session PnL')} <PnlAmount value={stats?.cumulative_pnl_usd} /></span>
            <span>{t('成交', 'Fills')} {stats?.trades_filled ?? '—'}</span>
            <span>{t('回滚', 'Rollbacks')} {stats?.trades_rolled_back ?? '—'}</span>
          </div>
          <button
            type="button"
            className="btn btn-xs btn-tinted"
            onClick={() => onNavigate('adm-strategy-records', 'executions')}
          >
            {t('查看成交与回滚', 'All Executions')}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Time')}</th>
                <th>{t('状态', 'Status')}</th>
                <th>{t('路径摘要', 'Summary')}</th>
                <th className="amount">{t('实现净利', 'Realized PnL')}</th>
              </tr>
            </thead>
            <tbody>
              {(state?.recent_executions ?? []).slice(0, 5).map((ex) => (
                <tr key={ex.execution_id}>
                  <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                  <td>
                    <RecordStatus value={ex.status} />
                  </td>
                  <td>{ex.summary || ex.strategy}</td>
                  <td className="mono amount"><PnlAmount value={ex.realized_pnl_usd} /></td>
                </tr>
              ))}
              {(state?.recent_executions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('暂无近期实盘成交流水', 'No recent execution records')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      <nav className="quick-links" aria-label={t('快捷运营入口', 'Quick Operations')}>
        <button type="button" className="btn btn-xs btn-tinted" onClick={() => onNavigate('adm-live-monitor')}>
          {t('实盘策略监控', 'Live Strategy Monitor')}
        </button>
        <button type="button" className="btn btn-xs" onClick={() => onNavigate('adm-accounts')}>
          {t('交易所账户管理', 'Exchange Accounts')}
        </button>
        <button type="button" className="btn btn-xs" onClick={() => onNavigate('adm-wizard')}>
          {t('18 策略部署向导', '18-Strategy Wizard')}
        </button>
        <button type="button" className="btn btn-xs" onClick={() => onNavigate('adm-fleet')}>
          {t('跨地域节点调度', 'Fleet Workers')}
        </button>
      </nav>
    </section>
  );
}
