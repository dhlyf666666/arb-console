/**
 * 历史 Tick 与 Parquet 特征回放回测实验室单页（`adm-backtest`）：
 * 严格对齐后端 `BacktestRequest` 请求契约与 `{ ok, report: BacktestReport }` 响应结构。
 */

import React, { useState } from 'react';
import {
  ALL_STRATEGY_ARCHETYPES,
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  getArchetypeLabel,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { BacktestReportView, StrategyArchetype } from '../../types/domain';

export default function BacktestPage({
  apiConfig,
  onToast,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [archetype, setArchetype] = useState<StrategyArchetype>('lead_lag_maker_basis_mr');
  const [symbol, setSymbol] = useState('ETH/USDT');
  const [initialCapitalUsd, setInitialCapitalUsd] = useState('10000');
  const [orderNotionalUsd, setOrderNotionalUsd] = useState('500');
  const [minNetSpreadBps, setMinNetSpreadBps] = useState('6.5');
  const [latencyMs, setLatencyMs] = useState('12');
  const [feeBpsPerLeg, setFeeBpsPerLeg] = useState('3.5');
  const [ticksCount, setTicksCount] = useState('1200');
  const [report, setReport] = useState<BacktestReportView | null>(null);
  const [busy, setBusy] = useState(false);

  const runBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cap = parseStrictFiniteNumber(initialCapitalUsd);
    const notional = parseStrictFiniteNumber(orderNotionalUsd);
    const minSpread = parseStrictFiniteNumber(minNetSpreadBps);
    const rtt = parseStrictFiniteNumber(latencyMs);
    const fee = parseStrictFiniteNumber(feeBpsPerLeg);
    const ticks = parseStrictFiniteNumber(ticksCount);

    if (
      cap === null ||
      cap <= 0 ||
      notional === null ||
      notional <= 0 ||
      minSpread === null ||
      rtt === null ||
      rtt < 0 ||
      fee === null ||
      fee < 0 ||
      ticks === null ||
      ticks < 50
    ) {
      onToast(t('请填写合法的回测资金、净差价、延迟与 Tick 步数 (>= 50)', 'Please enter valid backtest parameters (ticks >= 50)'), true);
      return;
    }

    setBusy(true);
    try {
      const res = await adminApiFetch<{ ok: boolean; report?: BacktestReportView }>(
        apiConfig,
        '/api/admin/backtest/run',
        {
          method: 'POST',
          body: JSON.stringify({
            symbol: symbol.trim().toUpperCase(),
            archetype,
            initial_capital_usd: cap,
            order_notional_usd: notional,
            min_net_spread_bps: minSpread,
            network_latency_ms: Math.round(rtt),
            fee_bps_per_leg: fee,
            ticks_count: Math.round(ticks),
          }),
        }
      );
      setReport(res.report ?? (res as unknown as BacktestReportView));
      onToast(t('真实历史行情与延迟损耗回测完成', 'Historical replay backtest completed'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-backtest" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <form className="panel" onSubmit={runBacktest}>
        <div className="panel-header">
          <h3 className="panel-title">{t('真实历史 Tick / Parquet 特征库确定性回放回测', 'Deterministic Tick & Parquet Replay Backtester')}</h3>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('回放计算中...', 'Replaying...') : t('启动回测引擎', 'Run Backtest')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('策略模型', 'Archetype')}</label>
            <select value={archetype} onChange={(e) => setArchetype(e.target.value as StrategyArchetype)}>
              {ALL_STRATEGY_ARCHETYPES.map((a) => (
                <option key={a} value={a}>
                  {getArchetypeLabel(a, isEn)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>{t('测试币对', 'Symbol')}</label>
            <input className="mono" value={symbol} onChange={(e) => setSymbol(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('初始本金 (USD)', 'Initial Capital (USD)')}</label>
            <input
              className="mono"
              type="number"
              min={100}
              value={initialCapitalUsd}
              onChange={(e) => setInitialCapitalUsd(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('单笔名义金额 (USD)', 'Order Notional (USD)')}</label>
            <input
              className="mono"
              type="number"
              min={10}
              value={orderNotionalUsd}
              onChange={(e) => setOrderNotionalUsd(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('最低扣费净差价 (bps)', 'Min Net Spread (bps)')}</label>
            <input
              className="mono"
              type="number"
              step="0.5"
              value={minNetSpreadBps}
              onChange={(e) => setMinNetSpreadBps(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('模拟网络发单延迟 (ms)', 'Network RTT Latency (ms)')}</label>
            <input
              className="mono"
              type="number"
              min={0}
              max={500}
              value={latencyMs}
              onChange={(e) => setLatencyMs(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('单腿手续费 (bps)', 'Fee per Leg (bps)')}</label>
            <input
              className="mono"
              type="number"
              step="0.1"
              min={0}
              value={feeBpsPerLeg}
              onChange={(e) => setFeeBpsPerLeg(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('回放 Tick 步数', 'Replay Ticks Count')}</label>
            <input
              className="mono"
              type="number"
              min={50}
              max={50000}
              value={ticksCount}
              onChange={(e) => setTicksCount(e.target.value)}
            />
          </div>
        </div>
      </form>

      {report ? (
        <div className="kpi-grid">
          <div className="kpi-card">
            <span className="kpi-label">{t('回测扣费净盈亏 / 收益率', 'Net PnL / Return')}</span>
            <div className={`kpi-value ${Number(report.net_pnl_usd) >= 0 ? 'pos' : 'neg'}`}>
              {fmtSignedUsd(report.net_pnl_usd, 2)} ({fmtNum(report.return_pct, 2)}%)
            </div>
            <div className="kpi-sub">
              {t('毛利: ', 'Gross: ')}
              {fmtSignedUsd(report.gross_pnl_usd, 2)} · {t('手续费: ', 'Fees: ')}
              {fmtUsd(report.total_fees_usd, 2)}
            </div>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">{t('成交笔数 / 延迟衰减错失', 'Executed / Latency Missed')}</span>
            <div className="kpi-value">
              {report.executed_trades} / {report.missed_by_latency_decay}
            </div>
            <div className="kpi-sub">
              {t('总信号: ', 'Signals: ')}
              {report.total_signals} · {t('回放 Tick: ', 'Ticks: ')}
              {report.ticks_replayed}
            </div>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">{t('样本胜率', 'Win Rate')}</span>
            <div className="kpi-value pos">{fmtNum(report.win_rate_pct, 1)}%</div>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">{t('Sharpe / 最大回撤', 'Sharpe / Max Drawdown')}</span>
            <div className="kpi-value">
              {fmtNum(report.sharpe_ratio, 2)} / {fmtUsd(report.max_drawdown_usd, 2)}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
