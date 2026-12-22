/** 管理端历史行情回测表单与结果摘要。 */

import React, { useState } from 'react';
import {
  ALL_STRATEGY_ARCHETYPES,
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  getArchetypeLabel,
  parseStrictFiniteNumber,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import { KlineScreeningPanel } from '../../components/KlineScreeningPanel';
import type { BacktestReportView, StrategyArchetype } from '../../types/domain';

const MIN_REPLAY_TICKS = 50;

/** 在接口边界核验展示字段，避免把对象作为 React 子节点渲染，保留有效的零值。 */
function hasReportMetrics(report?: BacktestReportView): report is BacktestReportView {
  if (!report) return false;
  const counts = [report.ticks_replayed, report.total_signals, report.executed_trades, report.missed_by_latency_decay];
  const metrics = [
    report.win_rate_pct,
    report.gross_pnl_usd,
    report.total_fees_usd,
    report.net_pnl_usd,
    report.return_pct,
    report.max_drawdown_usd,
    report.sharpe_ratio,
  ];
  return counts.every(count => Number.isSafeInteger(count) && count >= 0)
    && metrics.every(value => parseStrictFiniteNumber(value) !== null);
}

/** 保留用户填写的回测参数，仅展示最近一次成功校验的回测结果，并内嵌 36 家族 K 线 6 关筛选实验室。 */
export default function BacktestPage({
  apiConfig,
  onToast,
  onRequestConfirm,
  onRefresh,
  onNavigateInstances,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onRefresh?: () => void;
  onNavigateInstances?: () => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const tabs = [
    ['tick', t('套利延迟回测', 'Tick & Latency Replay')],
    ['kline', t('K线 36 家族 6 关筛选', '36-Family Kline 6-Gate Lab')],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);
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

  /** 提交表单后清空旧报告，回测失败时保留输入供用户重试。 */
  const runBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cap = parseStrictFiniteNumber(initialCapitalUsd);
    const notional = parseStrictFiniteNumber(orderNotionalUsd);
    const minSpread = parseStrictFiniteNumber(minNetSpreadBps);
    const rtt = parseStrictFiniteNumber(latencyMs);
    const fee = parseStrictFiniteNumber(feeBpsPerLeg);
    const ticks = parseStrictFiniteNumber(ticksCount);

    const validCapital = cap !== null && cap > 0;
    const validOrder = notional !== null && notional > 0;
    const validLatency = rtt !== null && rtt >= 0;
    const validFee = fee !== null && fee >= 0;
    const validTicks = ticks !== null && ticks >= MIN_REPLAY_TICKS;
    const validPricing = validCapital && validOrder && minSpread !== null;
    const validReplay = validLatency && validFee && validTicks;
    if (!validPricing || !validReplay) {
      onToast(t(
        `请检查回测参数，回放步数至少为 ${MIN_REPLAY_TICKS}。`,
        `Check the backtest parameters and provide at least ${MIN_REPLAY_TICKS} ticks.`
      ), true);
      return;
    }

    setBusy(true);
    setReport(null);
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
      if (res?.ok !== true || !hasReportMetrics(res.report)) {
        onToast(t('回测报告缺失或格式异常，请重试。', 'The backtest report is missing or invalid. Please retry.'), true);
        return;
      }
      setReport(res.report);
      onToast(t('真实历史行情与延迟损耗回测完成', 'Historical replay backtest completed'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-backtest" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="segmented" role="tablist" aria-label={t('历史回测模式', 'Backtest Mode')}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`seg-btn ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'kline' ? (
        <KlineScreeningPanel
          apiConfig={apiConfig}
          onToast={onToast}
          onRequestConfirm={onRequestConfirm}
          onRefresh={onRefresh}
          onNavigateInstances={onNavigateInstances}
        />
      ) : (
        <>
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
              min={MIN_REPLAY_TICKS}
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
        </>
      )}
    </section>
  );
}
