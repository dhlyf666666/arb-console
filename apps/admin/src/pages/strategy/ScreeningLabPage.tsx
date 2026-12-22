/**
 * 36 家族 6 关历史回测筛选实验室与 24 组 Binance 100U 前向模拟试跑控制台（Apple HIG 规范）。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDateTime, fmtNum, fmtSignedUsd, fmtUsd, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';

interface TrialVirtualPosition {
  symbol: string;
  direction: number;
  quantity: string;
  entry_price: string;
  last_price: string;
  notional_usd: string;
  stop_price?: string | null;
  take_profit_price?: string | null;
  unrealized_pnl_usd: string;
}

interface KlineLiveOrderRecord {
  timestamp_ms: number;
  client_order_id: string;
  exchange_order_id?: string | null;
  symbol: string;
  side: string;
  reduce_only: boolean;
  requested_qty: string;
  filled_qty: string;
  avg_fill_price: string;
  fee_usd: string;
  certainty: string;
  reason: string;
  error?: string | null;
}

interface TrialTradeRecord {
  trade_id: string;
  symbol: string;
  direction: number;
  entry_price: string;
  exit_price: string;
  notional_usd: string;
  net_pnl_usd: string;
  fee_usd: string;
  closed_at_ms: number;
  exit_reason: string;
  exchange_order_id?: string | null;
}

interface KlineTrialLedgerView {
  strategy_id: string;
  title_zh: string;
  family: string;
  venue: string;
  symbols: string[];
  timeframe: string;
  gate_tier: string;
  execution_mode?: 'paper' | 'live';
  account_id?: string | null;
  account_label?: string | null;
  ambiguous_quarantined?: boolean;
  last_live_error?: string | null;
  recent_live_orders?: KlineLiveOrderRecord[];
  enabled: boolean;
  circuit_broken: boolean;
  circuit_break_reason?: string | null;
  initial_capital_usd: string;
  realized_pnl_usd: string;
  fees_paid_usd: string;
  funding_net_usd: string;
  unrealized_pnl_usd: string;
  equity_usd: string;
  current_drawdown_pct: string;
  max_drawdown_pct: string;
  max_drawdown_circuit_breaker_pct: string;
  trades_count: number;
  winning_trades_count: number;
  last_evaluated_bar_close_ms: number;
  last_synced_at_ms: number;
  latest_indicator_summary: string;
  param_summary_zh: string;
  positions: TrialVirtualPosition[];
  recent_trades: TrialTradeRecord[];
  candidate?: Record<string, unknown>;
}

interface KlineLivePortfolioSummary {
  total_strategies: number;
  active_count: number;
  open_positions_count: number;
  circuit_broken_count: number;
  quarantined_count: number;
  total_initial_usd: string;
  total_equity_usd: string;
  total_net_pnl_usd: string;
  total_fees_usd: string;
  total_funding_net_usd: string;
}

interface KlineEligibleAccountView {
  account_id: string;
  label: string;
  exchange: string;
  environment: string;
  enabled: boolean;
  has_credentials: boolean;
  withdraw_permission_warning: boolean;
  perp_taker_bps: string;
  eligible: boolean;
  ineligible_reason?: string | null;
}

function fmtTf(tf: string): string {
  const low = tf.toLowerCase();
  if (low === 'h1') return '1h';
  if (low === 'h4') return '4h';
  if (low === 'm15') return '15m';
  return tf;
}

interface KlineTrialPortfolioSummary {
  total_strategies: number;
  passed_6_count: number;
  passed_5_count: number;
  active_count: number;
  open_positions_count: number;
  circuit_broken_count: number;
  total_initial_usd: string;
  total_equity_usd: string;
  total_net_pnl_usd: string;
  total_fees_usd: string;
  total_funding_net_usd: string;
  last_binance_sync_ms: number;
}

interface FamilyScreeningSummary {
  family: string;
  label_zh: string;
  round: number;
  tested_count: number;
  passed_first_four: number;
  passed_all_six: number;
  median_is_return_pct: string;
  median_oos_return_pct: string;
}

interface EquityCurvePoint {
  timestamp_ms: number;
  equity_usd: string;
  benchmark_usd: string;
}

interface CandidateScreeningResult {
  strategy_id: string;
  title_zh: string;
  family: string;
  symbols: string[];
  timeframe: string;
  param_summary_zh: string;
  is_return_pct: string;
  oos_return_pct: string;
  oos_benchmark_return_pct: string;
  oos_sharpe: string;
  oos_max_drawdown_pct: string;
  full_max_drawdown_pct: string;
  full_trades: number;
  oos_trades: number;
  oos_max_single_win_share_pct?: string | null;
  gate_results: boolean[];
  gates_passed: number;
  passed_all_six: boolean;
  equity_curve: EquityCurvePoint[];
  candidate: Record<string, unknown>;
}

interface ScreeningLabReport {
  run_id: string;
  venue: string;
  lookback_days: number;
  created_at_ms: number;
  is_split_timestamp_ms: number;
  total_candidates: number;
  funnel_counts: number[];
  family_summaries: FamilyScreeningSummary[];
  leaderboard: CandidateScreeningResult[];
}

const ALL_LAB_FAMILIES: ReadonlyArray<{ key: string; labelZh: string; labelEn: string; round: number }> = [
  { key: 'ema_trend', labelZh: 'EMA 趋势跟踪', labelEn: 'EMA Trend', round: 1 },
  { key: 'donchian_breakout', labelZh: 'Donchian 突破', labelEn: 'Donchian Breakout', round: 1 },
  { key: 'rsi_bollinger_revert', labelZh: 'RSI+布林带回归', labelEn: 'RSI + BB Revert', round: 1 },
  { key: 'adx_regime_switch', labelZh: 'ADX 状态识别', labelEn: 'ADX Regime Switch', round: 1 },
  { key: 'funding_momentum', labelZh: '资金费率 / 动量', labelEn: 'Funding / Momentum', round: 1 },
  { key: 'cross_sectional_pair', labelZh: '跨币种强弱配对', labelEn: 'Cross-Asset Pair', round: 2 },
  { key: 'squeeze_breakout', labelZh: '挤压突破', labelEn: 'Squeeze Breakout', round: 2 },
  { key: 'supertrend_atr1x', labelZh: 'Supertrend+ATR控仓', labelEn: 'Supertrend+ATR 1x', round: 2 },
  { key: 'range_grid', labelZh: '区间网格', labelEn: 'Range Grid', round: 2 },
  { key: 'signal1_oscillation_ladder', labelZh: '信号一：主力震荡铺单', labelEn: 'Signal 1: Oscillation Ladder', round: 3 },
  { key: 'signal2_squeeze_trend', labelZh: '信号二：缩口爆发顺势', labelEn: 'Signal 2: Squeeze Trend', round: 3 },
  { key: 'signal3_divergence_sniper', labelZh: '信号三：波段拐点狙击', labelEn: 'Signal 3: Divergence Sniper', round: 3 },
  { key: 'supertrend_atr_half', labelZh: 'Supertrend+ATR 半仓(0.5x)', labelEn: 'Supertrend+ATR 0.5x', round: 3 },
  { key: 'funding_extreme_revert', labelZh: '资金费率极值反转', labelEn: 'Funding Extreme Revert', round: 4 },
  { key: 'mtf_resonance4h1h', labelZh: '多周期共振 4h+1h', labelEn: 'MTF Resonance 4h+1h', round: 4 },
  { key: 'rolling_vwap_band', labelZh: '滚动 VWAP 通道', labelEn: 'Rolling VWAP Band', round: 4 },
  { key: 'keltner_breakout', labelZh: 'Keltner 波动率突破', labelEn: 'Keltner Breakout', round: 4 },
  { key: 'multi_asset_rotation', labelZh: '多币种动态轮动', labelEn: 'Multi-Asset Rotation', round: 4 },
  { key: 'ichimoku_cloud', labelZh: '一目均衡表', labelEn: 'Ichimoku Cloud', round: 4 },
  { key: 'macd_momentum_accel', labelZh: 'MACD 动能加速', labelEn: 'MACD Momentum Accel', round: 4 },
  { key: 'bollinger_trend_breakout', labelZh: '布林带顺势突破', labelEn: 'Bollinger Trend Breakout', round: 4 },
  { key: 'cci_extreme_revert', labelZh: 'CCI 极值回归', labelEn: 'CCI Extreme Revert', round: 4 },
  { key: 'williams_r_reversal', labelZh: 'Williams %R 反转', labelEn: 'Williams %R Reversal', round: 4 },
  { key: 'obv_volume_breakout', labelZh: 'OBV 量能突破', labelEn: 'OBV Volume Breakout', round: 4 },
  { key: 'turtle_atr_breakout', labelZh: '海龟 ATR 突破', labelEn: 'Turtle ATR Breakout', round: 4 },
  { key: 'chandelier_atr_trail', labelZh: '吊灯 ATR 顺势跟踪', labelEn: 'Chandelier ATR Trail', round: 5 },
  { key: 'parabolic_sar_adx', labelZh: '抛物线 SAR + ADX 顺势', labelEn: 'Parabolic SAR + ADX', round: 5 },
  { key: 'kama_adaptive_trend', labelZh: 'KAMA 考夫曼自适应均线', labelEn: 'KAMA Adaptive Trend', round: 5 },
  { key: 'half_trend_atr', labelZh: 'HalfTrend 波段趋势', labelEn: 'HalfTrend ATR Swing', round: 5 },
  { key: 'mfi_volume_revert', labelZh: 'MFI 资金流极值回归', labelEn: 'MFI Volume Revert', round: 5 },
  { key: 'cmf_vwap_trend', labelZh: 'CMF 蔡金资金流顺势', labelEn: 'CMF VWAP Trend', round: 5 },
  { key: 'z_score_mean_revert', labelZh: 'Z-Score 统计均值回归', labelEn: 'Z-Score Mean Revert', round: 5 },
  { key: 'connors_rsi2_pullback', labelZh: 'RSI(2) 顺势极值回调', labelEn: 'RSI(2) Trend Pullback', round: 5 },
  { key: 'aroon_trend_breakout', labelZh: 'Aroon 阿隆趋势爆发', labelEn: 'Aroon Trend Breakout', round: 5 },
  { key: 'vortex_trend_cross', labelZh: 'Vortex 涡旋趋势交叉', labelEn: 'Vortex Trend Cross', round: 5 },
  { key: 'funding_carry_trend', labelZh: '资金费率套息顺势共振', labelEn: 'Funding Carry Trend', round: 5 },
];

type SortDir = 'asc' | 'desc';
type FamilySortKey = 'label_zh' | 'round' | 'tested_count' | 'passed_first_four' | 'passed_all_six' | 'median_is_return_pct' | 'median_oos_return_pct';
type LeaderSortKey = 'strategy_id' | 'is_return_pct' | 'oos_return_pct' | 'oos_sharpe' | 'win_share' | 'oos_dd' | 'full_trades' | 'gates_passed';
type TrialSortKey = 'tier' | 'equity' | 'drawdown' | 'trades';

function compareNullableNum(a: number | null, b: number | null, dir: SortDir): number {
  const av = a !== null && Number.isFinite(a) ? a : null;
  const bv = b !== null && Number.isFinite(b) ? b : null;
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  return dir === 'asc' ? av - bv : bv - av;
}

function tierRank(tier: string): number {
  if (tier === 'passed_6_gates') return 0;
  if (tier === 'passed_5_gates') return 1;
  return 2;
}

function SortableTh<K extends string>({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
}: {
  label: string;
  sortKey: K;
  activeKey: K;
  dir: SortDir;
  onSort: (k: K) => void;
}): React.ReactElement {
  const active = activeKey === sortKey;
  const ariaSort = active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          font: 'inherit',
          color: active ? 'var(--label)' : 'inherit',
          fontWeight: active ? 600 : 'inherit',
          whiteSpace: 'nowrap',
        }}
      >
        <span>{label}</span>
        <span aria-hidden="true" style={{ fontSize: 11, opacity: active ? 1 : 0.4 }}>
          {active ? (dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  );
}

const FUNNEL_LABELS_ZH = (familyCount: number) => [
  `全部候选配置（${familyCount} 个家族）`,
  '第 1 关：样本外扣费收益 > 0',
  '第 2 关：样本外回撤 ≤ 15% 且全周期 ≤ 25%',
  '第 3 关：全周期 ≥ 12 笔且样本外 ≥ 4 笔',
  '第 4 关：样本外跑赢基准且夏普 > 0.5',
  '第 5 关：样本内（上涨期）收益 ≥ 0',
  '第 6 关：样本外最大单笔盈利占比 ≤ 60%',
];

export default function ScreeningLabPage({
  apiConfig,
  onToast,
  onRequestConfirm,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<'live' | 'trials' | 'lab'>('trials');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [runningLab, setRunningLab] = useState(false);
  const [deployingLive, setDeployingLive] = useState(false);

  const [summary, setSummary] = useState<KlineTrialPortfolioSummary | null>(null);
  const [trials, setTrials] = useState<KlineTrialLedgerView[]>([]);
  const [liveSummary, setLiveSummary] = useState<KlineLivePortfolioSummary | null>(null);
  const [liveLedgers, setLiveLedgers] = useState<KlineTrialLedgerView[]>([]);
  const [eligibleAccounts, setEligibleAccounts] = useState<KlineEligibleAccountView[]>([]);
  const [report, setReport] = useState<ScreeningLabReport | null>(null);

  const [deployTarget, setDeployTarget] = useState<{
    strategy_id: string;
    title_zh: string;
    family: string;
    symbols: string[];
    timeframe: string;
    param_summary_zh: string;
    candidate: Record<string, unknown>;
  } | null>(null);
  const [deployAccountId, setDeployAccountId] = useState('');
  const [deployCapital, setDeployCapital] = useState('100');
  const [deployCbPct, setDeployCbPct] = useState('15');
  const [deployEnableNow, setDeployEnableNow] = useState(true);

  const [tierFilter, setTierFilter] = useState<'all' | 't6' | 't5' | 'open' | 'cb'>('all');
  const [symFilter, setSymFilter] = useState<string>('ALL');

  const [labVenue, setLabVenue] = useState<'binance' | 'hyperliquid'>('binance');
  const [labDays, setLabDays] = useState('190');
  const [labFamily, setLabFamily] = useState<string>('all');
  const [labScope, setLabScope] = useState<'all' | 'p6' | 'p5' | 'p4'>('all');
  const [labSymbol, setLabSymbol] = useState<string>('ALL');
  const [labTf, setLabTf] = useState<string>('ALL');
  const [labSearch, setLabSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(120);

  const [familySort, setFamilySort] = useState<{ key: FamilySortKey; dir: SortDir }>({ key: 'passed_all_six', dir: 'desc' });
  const [leaderSort, setLeaderSort] = useState<{ key: LeaderSortKey; dir: SortDir }>({ key: 'gates_passed', dir: 'desc' });
  const [trialSort, setTrialSort] = useState<{ key: TrialSortKey; dir: SortDir }>({ key: 'tier', dir: 'asc' });

  const toggleFamilySort = (key: FamilySortKey) =>
    setFamilySort((prev) => (prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'round' || key === 'label_zh' ? 'asc' : 'desc' }));
  const toggleLeaderSort = (key: LeaderSortKey) =>
    setLeaderSort((prev) => (prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'strategy_id' || key === 'oos_dd' ? 'asc' : 'desc' }));
  const toggleTrialSort = (key: TrialSortKey) =>
    setTrialSort((prev) => (prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'tier' ? 'asc' : 'desc' }));

  const [pineModal, setPineModal] = useState<{
    id: string;
    title: string;
    summary: string;
    code: string;
    trades: TrialTradeRecord[];
    liveOrders: KlineLiveOrderRecord[];
  } | null>(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        summary?: KlineTrialPortfolioSummary;
        trials?: KlineTrialLedgerView[];
        live_summary?: KlineLivePortfolioSummary;
        live_ledgers?: KlineTrialLedgerView[];
        eligible_accounts?: KlineEligibleAccountView[];
        latest_report?: ScreeningLabReport | null;
      }>(apiConfig, '/api/admin/kline-lab/overview');
      if (res.ok) {
        setSummary(res.summary ?? null);
        setTrials(res.trials ?? []);
        setLiveSummary(res.live_summary ?? null);
        setLiveLedgers(res.live_ledgers ?? []);
        setEligibleAccounts(res.eligible_accounts ?? []);
        if (res.latest_report) setReport(res.latest_report);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoading(false);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void fetchOverview();
    const timer = setInterval(() => void fetchOverview(), 20_000);
    return () => clearInterval(timer);
  }, [fetchOverview]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        seeded: number;
        summary: KlineTrialPortfolioSummary;
        trials: KlineTrialLedgerView[];
      }>(apiConfig, '/api/admin/kline-lab/trials/seed-verified-24', { method: 'POST' });
      if (res.ok) {
        setSummary(res.summary);
        setTrials(res.trials);
        onToast(t(`Binance K线与 24 组模拟账本同步完成（新补 ${res.seeded} 组）`, `Synced Binance trials (+${res.seeded})`));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncing(false);
    }
  };

  const handleRunScreening = async () => {
    const daysNum = Math.max(60, Math.min(365, Number(labDays) || 190));
    setRunningLab(true);
    try {
      const res = await adminApiFetch<{ ok: boolean; report?: ScreeningLabReport }>(
        apiConfig,
        '/api/admin/kline-lab/run-screening',
        {
          method: 'POST',
          body: JSON.stringify({
            venue: labVenue,
            lookback_days: daysNum,
            config: {
              venue: labVenue,
              initial_capital_usd: '100',
              taker_fee_bps: '4.5',
              maker_fee_bps: '2.0',
              slippage_bps: '3.0',
              min_notional_usd: '10',
              split_timestamp_ms: null,
              gates: {
                is_ratio_pct: 70,
                max_oos_drawdown_pct: '15.0',
                max_full_drawdown_pct: '25.0',
                min_full_trades: 12,
                min_oos_trades: 4,
                min_oos_sharpe: '0.5',
                max_oos_single_win_share_pct: '60.0',
              },
            },
          }),
        }
      );
      if (res.ok && res.report) {
        setReport(res.report);
        onToast(
          t(
            `完成 ${res.report.total_candidates} 组回测筛选：${res.report.funnel_counts[6]} 组 6 关全过`,
            `Screened ${res.report.total_candidates} configs: ${res.report.funnel_counts[6]} passed all 6 gates`
          )
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningLab(false);
    }
  };

  const handleToggleTrial = async (row: KlineTrialLedgerView) => {
    const nextEnabled = !row.enabled;
    const resetCb = Boolean(row.circuit_broken && nextEnabled);
    const clearQ = Boolean(row.ambiguous_quarantined && nextEnabled);
    if (resetCb || clearQ) {
      const ok = await onRequestConfirm({
        title: clearQ ? t('解除未知单隔离并恢复实盘', 'Clear Ambiguous Quarantine') : t('重置回撤熔断并恢复运行', 'Reset Drawdown Circuit Breaker'),
        message: clearQ
          ? t(`请先在交易所核对 ${row.strategy_id} 真实持仓，确认解除隔离并启用吗？`, `Clear quarantine and resume ${row.strategy_id}?`)
          : t(`确认重置 ${row.strategy_id} 的回撤熔断锁并重新启用吗？`, `Reset drawdown breaker and resume ${row.strategy_id}?`),
        confirmLabel: t('确认恢复', 'Confirm Resume'),
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await adminApiFetch(apiConfig, `/api/admin/kline-lab/trials/${encodeURIComponent(row.strategy_id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled: nextEnabled, reset_circuit_breaker: resetCb, clear_ambiguous_quarantine: clearQ }),
      });
      await fetchOverview();
      onToast(nextEnabled ? t(`已启用 ${row.strategy_id}`, `Resumed ${row.strategy_id}`) : t(`已暂停 ${row.strategy_id}`, `Paused ${row.strategy_id}`));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleCloseTrial = async (row: KlineTrialLedgerView) => {
    const isLive = row.execution_mode === 'live';
    const ok = await onRequestConfirm({
      title: isLive ? t('确认实盘市价平仓 (reduceOnly)', 'Close Live Position') : t('手动平掉模拟持仓', 'Close Virtual Positions'),
      message: isLive
        ? t(`将立即向 ${row.venue.toUpperCase()} 账户 ${row.account_label ?? row.account_id ?? ''} 发送只减仓市价平仓指令！`, `Send reduceOnly market close for ${row.strategy_id}?`)
        : t(`确认立即以最新价平掉 ${row.strategy_id} 的全部虚拟持仓吗？`, `Close all virtual positions for ${row.strategy_id}?`),
      confirmLabel: isLive ? t('确认实盘平仓', 'Close Live Now') : t('确认平仓', 'Close Now'),
      danger: true,
    });
    if (!ok) return;
    try {
      await adminApiFetch(apiConfig, `/api/admin/kline-lab/trials/${encodeURIComponent(row.strategy_id)}/close`, {
        method: 'POST',
      });
      await fetchOverview();
      onToast(isLive ? t(`已发起实盘平仓 ${row.strategy_id}`, `Closed live ${row.strategy_id}`) : t(`已平掉 ${row.strategy_id} 模拟持仓`, `Closed ${row.strategy_id}`));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDeleteLive = async (row: KlineTrialLedgerView) => {
    const ok = await onRequestConfirm({
      title: t('移除实盘策略', 'Remove Live Strategy'),
      message: t(`确认移除已空仓的实盘策略 ${row.strategy_id} 吗？`, `Remove empty live strategy ${row.strategy_id}?`),
      confirmLabel: t('确认移除', 'Remove'),
      danger: true,
    });
    if (!ok) return;
    try {
      await adminApiFetch(apiConfig, `/api/admin/kline-lab/live/${encodeURIComponent(row.strategy_id)}`, {
        method: 'DELETE',
      });
      await fetchOverview();
      onToast(t(`已移除 ${row.strategy_id}`, `Removed ${row.strategy_id}`));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const openLiveDeployModal = (target: {
    strategy_id: string;
    title_zh: string;
    family: string;
    symbols: string[];
    timeframe: string;
    param_summary_zh: string;
    candidate: Record<string, unknown>;
  }) => {
    setDeployTarget(target);
    const firstEligible = eligibleAccounts.find((a) => a.eligible);
    setDeployAccountId(firstEligible?.account_id ?? '');
    setDeployCapital('100');
    setDeployCbPct('15');
    setDeployEnableNow(true);
  };

  const handleSubmitLiveDeploy = async () => {
    if (!deployTarget) return;
    if (!deployAccountId) {
      onToast(t('请选择一个已启用且无提现风险的实盘交易账户', 'Select an eligible account'), true);
      return;
    }
    setDeployingLive(true);
    try {
      const res = await adminApiFetch<{ ok: boolean; ledger?: KlineTrialLedgerView; error?: string }>(
        apiConfig,
        '/api/admin/kline-lab/live/deploy',
        {
          method: 'POST',
          body: JSON.stringify({
            candidate: deployTarget.candidate,
            account_id: deployAccountId,
            allocated_capital_usd: deployCapital.trim() || '100',
            max_drawdown_circuit_breaker_pct: deployCbPct.trim() || '15',
            enabled: deployEnableNow,
          }),
        }
      );
      if (res.ok) {
        setDeployTarget(null);
        setTab('live');
        await fetchOverview();
        onToast(t(`已部署实盘策略 ${deployTarget.strategy_id}（等待下一根新闭合 K 线触发）`, `Deployed live ${deployTarget.strategy_id}`));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeployingLive(false);
    }
  };

  const handleOpenPine = async (
    strategyId: string,
    trades: TrialTradeRecord[] = [],
    liveOrders: KlineLiveOrderRecord[] = []
  ) => {
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        title_zh: string;
        param_summary_zh: string;
        pine_script: string;
      }>(apiConfig, `/api/admin/kline-lab/pinescript/${encodeURIComponent(strategyId)}`);
      if (res.ok) {
        setPineModal({
          id: strategyId,
          title: res.title_zh,
          summary: res.param_summary_zh,
          code: res.pine_script,
          trades,
          liveOrders,
        });
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handlePromote = async (item: CandidateScreeningResult) => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/trials/promote', {
        method: 'POST',
        body: JSON.stringify({
          candidate: item.candidate,
          gate_tier: item.passed_all_six ? 'passed_6_gates' : item.gates_passed >= 5 ? 'passed_5_gates' : 'promoted',
        }),
      });
      onToast(t(`已加入 Binance 100U 模拟试跑：${item.strategy_id}`, `Promoted ${item.strategy_id}`));
      await fetchOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const filteredTrials = useMemo(() => {
    const list = trials.filter((row) => {
      if (tierFilter === 't6' && row.gate_tier !== 'passed_6_gates') return false;
      if (tierFilter === 't5' && row.gate_tier !== 'passed_5_gates') return false;
      if (tierFilter === 'open' && row.positions.length === 0) return false;
      if (tierFilter === 'cb' && !row.circuit_broken) return false;
      if (symFilter === 'PAIR') return row.symbols.length > 1;
      if (symFilter !== 'ALL' && !row.symbols.some((s) => s.startsWith(symFilter))) return false;
      return true;
    });
    const mult = trialSort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      if (trialSort.key === 'equity') return compareNullableNum(Number(a.equity_usd), Number(b.equity_usd), trialSort.dir);
      if (trialSort.key === 'drawdown') return compareNullableNum(Number(a.current_drawdown_pct), Number(b.current_drawdown_pct), trialSort.dir);
      if (trialSort.key === 'trades') return (a.trades_count - b.trades_count) * mult;
      const tierDiff = (tierRank(a.gate_tier) - tierRank(b.gate_tier)) * mult;
      if (tierDiff !== 0) return tierDiff;
      return (Number(b.equity_usd) - Number(a.equity_usd)) || a.strategy_id.localeCompare(b.strategy_id);
    });
  }, [trials, tierFilter, symFilter, trialSort]);

  const sortedFamilySummaries = useMemo(() => {
    const rows = [...(report?.family_summaries ?? [])];
    const mult = familySort.dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      let diff = 0;
      if (familySort.key === 'label_zh') diff = a.label_zh.localeCompare(b.label_zh, 'zh-CN') * mult;
      else if (familySort.key === 'round') diff = (a.round - b.round) * mult;
      else if (familySort.key === 'tested_count') diff = (a.tested_count - b.tested_count) * mult;
      else if (familySort.key === 'passed_first_four') diff = (a.passed_first_four - b.passed_first_four) * mult;
      else if (familySort.key === 'passed_all_six') diff = (a.passed_all_six - b.passed_all_six) * mult;
      else if (familySort.key === 'median_is_return_pct') diff = compareNullableNum(Number(a.median_is_return_pct), Number(b.median_is_return_pct), familySort.dir);
      else if (familySort.key === 'median_oos_return_pct') diff = compareNullableNum(Number(a.median_oos_return_pct), Number(b.median_oos_return_pct), familySort.dir);
      if (diff !== 0) return diff;
      return (
        (b.passed_all_six - a.passed_all_six)
        || (b.passed_first_four - a.passed_first_four)
        || (Number(b.median_oos_return_pct) - Number(a.median_oos_return_pct))
        || (Number(b.median_is_return_pct) - Number(a.median_is_return_pct))
        || (a.round - b.round)
      );
    });
  }, [report, familySort]);

  const familyOptions = useMemo(() => {
    const merged = new Map<string, { key: string; labelZh: string }>();
    for (const f of ALL_LAB_FAMILIES) merged.set(f.key, { key: f.key, labelZh: f.labelZh });
    for (const s of report?.family_summaries ?? []) {
      if (!merged.has(s.family)) merged.set(s.family, { key: s.family, labelZh: s.label_zh });
    }
    return Array.from(merged.values());
  }, [report]);
  const familyCount = familyOptions.length;

  const filteredLeaderboard = useMemo(() => {
    if (!report) return [];
    const q = labSearch.trim().toLowerCase();
    const list = report.leaderboard.filter((r) => {
      if (labFamily !== 'all' && r.family !== labFamily) return false;
      if (labScope === 'p6' && !r.passed_all_six) return false;
      if (labScope === 'p5' && r.gates_passed < 5) return false;
      if (labScope === 'p4' && r.gates_passed < 4) return false;
      if (labSymbol === 'MULTI' && r.symbols.length <= 1) return false;
      if (labSymbol !== 'ALL' && labSymbol !== 'MULTI' && !r.symbols.some((s) => s.startsWith(labSymbol))) return false;
      if (labTf !== 'ALL' && fmtTf(r.timeframe) !== labTf) return false;
      if (q && !`${r.strategy_id} ${r.title_zh} ${r.param_summary_zh}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const mult = leaderSort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      let diff = 0;
      if (leaderSort.key === 'strategy_id') diff = a.strategy_id.localeCompare(b.strategy_id) * mult;
      else if (leaderSort.key === 'is_return_pct') diff = compareNullableNum(Number(a.is_return_pct), Number(b.is_return_pct), leaderSort.dir);
      else if (leaderSort.key === 'oos_return_pct') diff = compareNullableNum(Number(a.oos_return_pct), Number(b.oos_return_pct), leaderSort.dir);
      else if (leaderSort.key === 'oos_sharpe') diff = compareNullableNum(Number(a.oos_sharpe), Number(b.oos_sharpe), leaderSort.dir);
      else if (leaderSort.key === 'win_share') diff = compareNullableNum(a.oos_max_single_win_share_pct ? Number(a.oos_max_single_win_share_pct) : null, b.oos_max_single_win_share_pct ? Number(b.oos_max_single_win_share_pct) : null, leaderSort.dir);
      else if (leaderSort.key === 'oos_dd') diff = compareNullableNum(Number(a.oos_max_drawdown_pct), Number(b.oos_max_drawdown_pct), leaderSort.dir);
      else if (leaderSort.key === 'full_trades') diff = (a.full_trades - b.full_trades) * mult;
      else if (leaderSort.key === 'gates_passed') diff = (a.gates_passed - b.gates_passed) * mult;
      if (diff !== 0) return diff;
      return (b.gates_passed - a.gates_passed) || (Number(b.oos_sharpe) - Number(a.oos_sharpe)) || (Number(b.oos_return_pct) - Number(a.oos_return_pct));
    });
  }, [report, labFamily, labScope, labSymbol, labTf, labSearch, leaderSort]);

  const maxFunnel = report?.funnel_counts[0] || 1;
  const topWinners = useMemo(
    () => (report?.leaderboard ?? []).filter((r) => r.passed_all_six && r.equity_curve.length > 1).slice(0, 4),
    [report]
  );

  return (
    <section id="view-adm-screening-lab" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, background: 'var(--fill-2)', padding: 4, borderRadius: 10 }}>
          <button
            type="button"
            className={tab === 'live' ? 'btn btn-primary' : 'btn'}
            onClick={() => setTab('live')}
          >
            {t(`实盘运行 (${liveLedgers.length}组)`, `Live Trading (${liveLedgers.length})`)}
          </button>
          <button
            type="button"
            className={tab === 'trials' ? 'btn btn-primary' : 'btn'}
            onClick={() => setTab('trials')}
          >
            {t(`模拟试跑 (${trials.length}组)`, `Paper Trials (${trials.length})`)}
          </button>
          <button
            type="button"
            className={tab === 'lab' ? 'btn btn-primary' : 'btn'}
            onClick={() => setTab('lab')}
          >
            {t(`${familyCount} 家族 6 关回测筛选实验室`, `${familyCount}-Family 6-Gate Screening Lab`)}
          </button>
        </div>
        <button type="button" className="btn" onClick={() => void handleSyncNow()} disabled={syncing || loading}>
          {syncing ? t('同步行情与账本中...', 'Syncing...') : t('立即同步行情与账本', 'Sync Klines & Ledgers')}
        </button>
      </div>

      {tab === 'live' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">{t('实盘总权益 / 分配本金', 'Live Equity / Allocated')}</div>
              <div className="kpi-value mono">{fmtUsd(liveSummary?.total_equity_usd ?? '0')} / {fmtUsd(liveSummary?.total_initial_usd ?? '0')}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('实盘扣费净盈亏', 'Live Net PnL')}</div>
              <div className="kpi-value mono">{fmtSignedUsd(liveSummary?.total_net_pnl_usd ?? '0', 4)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('运行中 / 持仓中', 'Active / Open')}</div>
              <div className="kpi-value mono">{liveSummary?.active_count ?? 0} / {liveSummary?.open_positions_count ?? 0}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('未知单隔离 / 回撤熔断', 'Quarantined / Breaker')}</div>
              <div className="kpi-value mono">{liveSummary?.quarantined_count ?? 0} / {liveSummary?.circuit_broken_count ?? 0}</div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h3 className="panel-title">{t('已部署实盘的 K 线信号策略（真实永续合约 reduceOnly 保护）', 'Live Kline Signal Strategies')}</h3>
              <span className="muted" style={{ fontSize: 12 }}>
                {t('新上线策略仅锚定最新已闭合 K 线，从下一根新 K 线开始真实下单。', 'Anchored to latest closed bar; executes on next bar.')}
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('策略 / 绑定账户', 'Strategy / Account')}</th>
                    <th>{t('币种 / 周期 / 交易所', 'Symbol / TF / Venue')}</th>
                    <th>{t('参数与实时状态', 'Params & Status')}</th>
                    <th>{t('实盘持仓', 'Live Position')}</th>
                    <th>{t('权益', 'Equity')}</th>
                    <th>{t('回撤 / 熔断线', 'Drawdown')}</th>
                    <th>{t('真实成交 / 手续费', 'Trades / Fees')}</th>
                    <th>{t('操作', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {liveLedgers.map((row) => {
                    const ddNum = Number(row.current_drawdown_pct) || 0;
                    const cbLimit = Number(row.max_drawdown_circuit_breaker_pct) || 15;
                    const eqDiff = Number(row.equity_usd) - Number(row.initial_capital_usd);
                    return (
                      <tr key={row.strategy_id}>
                        <td>
                          <div className="mono" style={{ fontWeight: 600 }}>{row.strategy_id}</div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                            <span className="pill pill-ok">{row.account_label ?? row.account_id ?? 'Live'}</span>
                            {row.ambiguous_quarantined && <span className="pill pill-err">未知单隔离</span>}
                            {row.circuit_broken && <span className="pill pill-err">已熔断</span>}
                            {!row.enabled && !row.circuit_broken && !row.ambiguous_quarantined && <span className="pill pill-warn">已暂停</span>}
                          </div>
                        </td>
                        <td className="mono">
                          <div>{row.symbols.map((s) => s.replace('/USDT', '')).join('/')}</div>
                          <div className="muted" style={{ fontSize: 12 }}>{fmtTf(row.timeframe)} · {row.venue.toUpperCase()}</div>
                        </td>
                        <td style={{ maxWidth: 320 }}>
                          <div style={{ fontSize: 12 }}>{row.param_summary_zh}</div>
                          <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>{row.latest_indicator_summary}</div>
                          {row.last_live_error && <div className="neg" style={{ fontSize: 11, marginTop: 2 }}>{row.last_live_error}</div>}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {row.positions.length === 0 ? (
                            <span className="muted">{t('空仓等待', 'Flat')}</span>
                          ) : (
                            row.positions.map((p) => (
                              <div key={p.symbol}>
                                <span className={p.direction > 0 ? 'pos' : 'neg'}>
                                  {p.direction > 0 ? '多' : '空'} {p.symbol.replace('/USDT', '')}
                                </span>{' '}
                                {fmtUsd(p.notional_usd)} @ {fmtNum(p.entry_price, 2)}
                              </div>
                            ))
                          )}
                        </td>
                        <td className="mono">
                          <div>{fmtUsd(row.equity_usd, 2)}</div>
                          <div className={eqDiff >= 0 ? 'pos' : 'neg'} style={{ fontSize: 12 }}>{fmtSignedUsd(eqDiff, 2)}</div>
                        </td>
                        <td className="mono" style={{ minWidth: 110 }}>
                          <div>{fmtNum(row.current_drawdown_pct, 2)}% / {fmtNum(cbLimit, 0)}%</div>
                          <div style={{ height: 4, background: 'var(--fill-2)', borderRadius: 4, marginTop: 4 }}>
                            <div
                              style={{
                                height: 4,
                                width: `${Math.min(100, (ddNum / Math.max(1, cbLimit)) * 100)}%`,
                                borderRadius: 4,
                                background: ddNum >= cbLimit * 0.8 ? 'var(--accent-red)' : ddNum >= cbLimit * 0.5 ? 'var(--accent-amber)' : 'var(--accent-green)',
                              }}
                            />
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          <div>{row.trades_count} 笔</div>
                          <div className="muted">费 {fmtUsd(row.fees_paid_usd, 3)} / 资 {fmtSignedUsd(row.funding_net_usd, 3)}</div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <button type="button" className="btn" onClick={() => void handleOpenPine(row.strategy_id, row.recent_trades, row.recent_live_orders ?? [])}>
                              委托/Pine
                            </button>
                            {row.positions.length > 0 && (
                              <button type="button" className="btn btn-danger" onClick={() => void handleCloseTrial(row)}>
                                {t('实盘平仓', 'Close Live')}
                              </button>
                            )}
                            <button type="button" className="btn" onClick={() => void handleToggleTrial(row)}>
                              {row.ambiguous_quarantined ? t('解除隔离', 'Clear Q') : row.circuit_broken ? t('重置熔断', 'Reset') : row.enabled ? t('暂停', 'Pause') : t('启用', 'Resume')}
                            </button>
                            {row.positions.length === 0 && (
                              <button type="button" className="btn" onClick={() => void handleDeleteLive(row)}>
                                {t('移除', 'Remove')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {liveLedgers.length === 0 && (
                    <tr>
                      <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                        {t('暂无实盘运行中的 K 线信号策略。请前往「模拟试跑」或「回测筛选实验室」点击「+ 上实盘」并绑定交易所账户。', 'No live kline strategies deployed yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'trials' && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">{t('模拟账本总权益 / 初始本金', 'Total Trial Equity / Initial')}</div>
              <div className="kpi-value mono">{fmtUsd(summary?.total_equity_usd ?? '2400')} / {fmtUsd(summary?.total_initial_usd ?? '2400')}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('扣费与资金费后净盈亏', 'Net PnL (Fees + Funding)')}</div>
              <div className="kpi-value mono">{fmtSignedUsd(summary?.total_net_pnl_usd ?? '0', 4)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('策略分布（6关全过 / 过前5关）', 'Tier Distribution (6G / 5G)')}</div>
              <div className="kpi-value mono">
                {summary?.passed_6_count ?? 0} / {summary?.passed_5_count ?? 0}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">{t('运行中 / 持仓中 / 回撤熔断', 'Active / Open / Breaker')}</div>
              <div className="kpi-value mono">
                {summary?.active_count ?? 0} / {summary?.open_positions_count ?? 0} / {summary?.circuit_broken_count ?? 0}
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(
                  [
                    ['all', `全部 (${trials.length})`],
                    ['t6', `6 关全过 (${trials.filter((x) => x.gate_tier === 'passed_6_gates').length})`],
                    ['t5', `过前 5 关 (${trials.filter((x) => x.gate_tier === 'passed_5_gates').length})`],
                    ['open', `持仓中 (${trials.filter((x) => x.positions.length > 0).length})`],
                    ['cb', `已熔断 (${trials.filter((x) => x.circuit_broken).length})`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={tierFilter === k ? 'btn btn-primary' : 'btn'}
                    onClick={() => setTierFilter(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select value={symFilter} onChange={(e) => setSymFilter(e.target.value)}>
                  <option value="ALL">{t('全部币种', 'All Symbols')}</option>
                  <option value="BTC">BTC</option>
                  <option value="ETH">ETH</option>
                  <option value="SOL">SOL</option>
                  <option value="PAIR">{t('跨币种配对', 'Pairs')}</option>
                </select>
                <span className="muted mono" style={{ fontSize: 12 }}>
                  {summary?.last_binance_sync_ms ? `${t('上次同步', 'Synced')}: ${fmtDateTime(summary.last_binance_sync_ms)}` : ''}
                </span>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <SortableTh label={t('策略 ID / 分组', 'Strategy')} sortKey="tier" activeKey={trialSort.key} dir={trialSort.dir} onSort={toggleTrialSort} />
                    <th>{t('币种 / 周期', 'Symbol / TF')}</th>
                    <th>{t('精确参数与实时指标', 'Params & Live Indicators')}</th>
                    <th>{t('虚拟持仓', 'Open Position')}</th>
                    <SortableTh label={t('权益 (100U)', 'Equity')} sortKey="equity" activeKey={trialSort.key} dir={trialSort.dir} onSort={toggleTrialSort} />
                    <SortableTh label={t('回撤 / 15%熔断', 'Drawdown')} sortKey="drawdown" activeKey={trialSort.key} dir={trialSort.dir} onSort={toggleTrialSort} />
                    <SortableTh label={t('成交 / 费率 / 资金费', 'Trades / Fees / Fund')} sortKey="trades" activeKey={trialSort.key} dir={trialSort.dir} onSort={toggleTrialSort} />
                    <th>{t('操作', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrials.map((row) => {
                    const ddNum = Number(row.current_drawdown_pct) || 0;
                    const eqDiff = Number(row.equity_usd) - Number(row.initial_capital_usd);
                    return (
                      <tr key={row.strategy_id}>
                        <td>
                          <div className="mono" style={{ fontWeight: 600 }}>{row.strategy_id}</div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                            <span className={row.gate_tier === 'passed_6_gates' ? 'pill pill-ok' : 'pill pill-warn'}>
                              {row.gate_tier === 'passed_6_gates' ? '6关全过' : row.gate_tier === 'passed_5_gates' ? '过前5关' : '实验室晋升'}
                            </span>
                            {row.circuit_broken && <span className="pill pill-err">已熔断</span>}
                          </div>
                        </td>
                        <td className="mono">
                          <div>{row.symbols.map((s) => s.replace('/USDT', '')).join('/')}</div>
                          <div className="muted" style={{ fontSize: 12 }}>{fmtTf(row.timeframe)} · Binance</div>
                        </td>
                        <td style={{ maxWidth: 320 }}>
                          <div style={{ fontSize: 12 }}>{row.param_summary_zh}</div>
                          <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>{row.latest_indicator_summary}</div>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {row.positions.length === 0 ? (
                            <span className="muted">{t('空仓等待', 'Flat')}</span>
                          ) : (
                            row.positions.map((p) => (
                              <div key={p.symbol}>
                                <span className={p.direction > 0 ? 'pos' : 'neg'}>
                                  {p.direction > 0 ? '多' : '空'} {p.symbol.replace('/USDT', '')}
                                </span>{' '}
                                {fmtUsd(p.notional_usd)} @ {fmtNum(p.entry_price, 2)}
                              </div>
                            ))
                          )}
                        </td>
                        <td className="mono">
                          <div>{fmtUsd(row.equity_usd, 2)}</div>
                          <div className={eqDiff >= 0 ? 'pos' : 'neg'} style={{ fontSize: 12 }}>
                            {fmtSignedUsd(eqDiff, 2)}
                          </div>
                        </td>
                        <td className="mono" style={{ minWidth: 110 }}>
                          <div>{fmtNum(row.current_drawdown_pct, 2)}% / {fmtNum(row.max_drawdown_pct, 2)}%</div>
                          <div style={{ height: 4, background: 'var(--fill-2)', borderRadius: 4, marginTop: 4 }}>
                            <div
                              style={{
                                height: 4,
                                width: `${Math.min(100, (ddNum / 15) * 100)}%`,
                                borderRadius: 4,
                                background: ddNum >= 12 ? 'var(--accent-red)' : ddNum >= 7 ? 'var(--accent-amber)' : 'var(--accent-green)',
                              }}
                            />
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          <div>{row.trades_count} 笔</div>
                          <div className="muted">费 {fmtUsd(row.fees_paid_usd, 3)} / 资 {fmtSignedUsd(row.funding_net_usd, 3)}</div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {row.candidate && row.symbols.length === 1 && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() =>
                                  openLiveDeployModal({
                                    strategy_id: row.strategy_id,
                                    title_zh: row.title_zh,
                                    family: row.family,
                                    symbols: row.symbols,
                                    timeframe: row.timeframe,
                                    param_summary_zh: row.param_summary_zh,
                                    candidate: row.candidate!,
                                  })
                                }
                              >
                                + 上实盘
                              </button>
                            )}
                            <button type="button" className="btn" onClick={() => void handleOpenPine(row.strategy_id, row.recent_trades)}>
                              Pine/明细
                            </button>
                            {row.positions.length > 0 && (
                              <button type="button" className="btn btn-danger" onClick={() => void handleCloseTrial(row)}>
                                {t('平仓', 'Close')}
                              </button>
                            )}
                            <button type="button" className="btn" onClick={() => void handleToggleTrial(row)}>
                              {row.circuit_broken ? t('重置', 'Reset') : row.enabled ? t('暂停', 'Pause') : t('启用', 'Resume')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredTrials.length === 0 && (
                    <tr>
                      <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                        {t('暂无匹配策略，请点击右上角「立即同步 Binance K 线」。', 'No matching trials.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'lab' && (
        <>
          <div className="panel">
            <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <h3 className="panel-title">{t(`${familyCount} 家族 6 关回测筛选实验室（t 收盘算信号 · t+1 开盘成交）`, `${familyCount}-Family 6-Gate Screening Lab`)}</h3>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={labVenue} onChange={(e) => setLabVenue(e.target.value as 'binance' | 'hyperliquid')}>
                  <option value="binance">Binance USDT-M</option>
                  <option value="hyperliquid">Hyperliquid</option>
                </select>
                <input
                  className="mono"
                  type="number"
                  min={60}
                  max={365}
                  value={labDays}
                  onChange={(e) => setLabDays(e.target.value)}
                  style={{ width: 84 }}
                />
                <span className="muted">{t('天', 'days')}</span>
                <button type="button" className="btn btn-primary" onClick={() => void handleRunScreening()} disabled={runningLab}>
                  {runningLab ? t('回测筛选计算中...', 'Screening...') : t(`运行 ${familyCount} 家族 6 关回测`, `Run ${familyCount}-Family Screening`)}
                </button>
              </div>
            </div>

            {report ? (
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {FUNNEL_LABELS_ZH(familyCount).map((label, idx) => {
                    const count = report.funnel_counts[idx] ?? 0;
                    const widthPct = Math.max(2, Math.round((count / maxFunnel) * 100));
                    return (
                      <div key={label} style={{ display: 'grid', gridTemplateColumns: '280px 1fr 72px', gap: 12, alignItems: 'center' }}>
                        <span style={{ fontSize: 13 }}>{label}</span>
                        <div style={{ height: 10, background: 'var(--fill-2)', borderRadius: 6, overflow: 'hidden' }}>
                          <div style={{ width: `${widthPct}%`, height: '100%', background: idx === 6 ? 'var(--accent-green)' : 'var(--accent-fill)', borderRadius: 6 }} />
                        </div>
                        <span className="mono" style={{ textAlign: 'right', fontWeight: idx === 6 ? 700 : 400 }}>{count} 组</span>
                      </div>
                    );
                  })}
                </div>

                {topWinners.length > 0 && <EquityCurveChart curves={topWinners} />}

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <SortableTh label={t('策略家族', 'Family')} sortKey="label_zh" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('轮次', 'Round')} sortKey="round" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('测试组数', 'Tested')} sortKey="tested_count" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('过前 4 关', 'First 4')} sortKey="passed_first_four" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('6 关全过', 'All 6')} sortKey="passed_all_six" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('IS 收益中位数', 'IS Median')} sortKey="median_is_return_pct" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                        <SortableTh label={t('OOS 收益中位数', 'OOS Median')} sortKey="median_oos_return_pct" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedFamilySummaries.map((f) => (
                        <tr key={f.family}>
                          <td>{f.label_zh}</td>
                          <td className="mono">R{f.round}</td>
                          <td className="mono">{f.tested_count}</td>
                          <td className="mono">{f.passed_first_four}</td>
                          <td className="mono" style={{ fontWeight: f.passed_all_six > 0 ? 700 : 400 }}>{f.passed_all_six}</td>
                          <td className={`mono ${Number(f.median_is_return_pct) >= 0 ? 'pos' : 'neg'}`}>{f.median_is_return_pct}%</td>
                          <td className={`mono ${Number(f.median_oos_return_pct) >= 0 ? 'pos' : 'neg'}`}>{f.median_oos_return_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="panel-body muted">
                {t(`尚未生成回测筛选报告，点击右上角「运行 ${familyCount} 家族 6 关回测」开始扫描。`, 'Click Run to execute screening.')}
              </div>
            )}
          </div>

          {report && (
            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select value={labFamily} onChange={(e) => setLabFamily(e.target.value)} aria-label="策略家族">
                    <option value="all">{t(`全部 ${familyCount} 个家族`, `All ${familyCount} Families`)}</option>
                    {familyOptions.map((f) => (
                      <option key={f.key} value={f.key}>{f.labelZh}</option>
                    ))}
                  </select>
                  <select value={labScope} onChange={(e) => setLabScope(e.target.value as 'all' | 'p6' | 'p5' | 'p4')}>
                    <option value="all">{t(`全部 (${report.total_candidates} 组)`, `All (${report.total_candidates})`)}</option>
                    <option value="p6">{t('仅 6 关全过', 'Passed All 6')}</option>
                    <option value="p5">{t('过 5 关及以上', 'Passed >= 5')}</option>
                    <option value="p4">{t('过前 4 关及以上', 'Passed >= 4')}</option>
                  </select>
                  <select value={labSymbol} onChange={(e) => setLabSymbol(e.target.value)}>
                    <option value="ALL">{t('全部币种', 'All Symbols')}</option>
                    <option value="BTC">BTC</option>
                    <option value="ETH">ETH</option>
                    <option value="SOL">SOL</option>
                    <option value="MULTI">{t('多币种组合', 'Multi-Asset')}</option>
                  </select>
                  <select value={labTf} onChange={(e) => setLabTf(e.target.value)}>
                    <option value="ALL">{t('全部周期', 'All TFs')}</option>
                    <option value="1h">1h</option>
                    <option value="4h">4h</option>
                  </select>
                  <input
                    type="search"
                    placeholder={t('搜索策略 ID / 参数...', 'Search ID / params...')}
                    value={labSearch}
                    onChange={(e) => setLabSearch(e.target.value)}
                    style={{ width: 180 }}
                  />
                </div>
                <span className="muted mono" style={{ fontSize: 12 }}>
                  {report.venue.toUpperCase()} · {report.lookback_days}d · {filteredLeaderboard.length} 组
                </span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <SortableTh label={t('策略', 'Strategy')} sortKey="strategy_id" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <th>{t('币种 / 周期', 'Symbol / TF')}</th>
                      <SortableTh label="IS %" sortKey="is_return_pct" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label="OOS %" sortKey="oos_return_pct" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label={`OOS ${t('夏普', 'Sharpe')}`} sortKey="oos_sharpe" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label={t('单笔占比', 'Max Win%')} sortKey="win_share" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label={`OOS ${t('回撤', 'DD%')}`} sortKey="oos_dd" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label={t('笔数', 'Trades')} sortKey="full_trades" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <SortableTh label={t('6 关状态', '6 Gates')} sortKey="gates_passed" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
                      <th>{t('操作', 'Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLeaderboard.slice(0, visibleLimit).map((r) => (
                      <tr key={r.strategy_id}>
                        <td>
                          <div className="mono" style={{ fontWeight: 600 }}>{r.strategy_id}</div>
                          <div className="muted" style={{ fontSize: 11 }}>{r.param_summary_zh}</div>
                        </td>
                        <td className="mono">{r.symbols.map((s) => s.replace('/USDT', '')).join('/')} · {fmtTf(r.timeframe)}</td>
                        <td className={`mono ${Number(r.is_return_pct) >= 0 ? 'pos' : 'neg'}`}>{r.is_return_pct}%</td>
                        <td className={`mono ${Number(r.oos_return_pct) >= 0 ? 'pos' : 'neg'}`}>{r.oos_return_pct}%</td>
                        <td className="mono">{r.oos_sharpe}</td>
                        <td className="mono">{r.oos_max_single_win_share_pct ? `${r.oos_max_single_win_share_pct}%` : '—'}</td>
                        <td className="mono">{r.oos_max_drawdown_pct}%</td>
                        <td className="mono">{r.full_trades} ({r.oos_trades})</td>
                        <td className="mono">
                          {r.gate_results.map((ok, i) => (
                            <span key={i} className={ok ? 'pos' : 'neg'} style={{ marginRight: 2 }}>
                              {ok ? '✓' : '✗'}
                            </span>
                          ))}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <button type="button" className="btn" onClick={() => void handleOpenPine(r.strategy_id)}>Pine</button>
                            <button type="button" className="btn" onClick={() => void handlePromote(r)}>+ 试跑</button>
                            {r.symbols.length === 1 && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() =>
                                  openLiveDeployModal({
                                    strategy_id: r.strategy_id,
                                    title_zh: r.title_zh,
                                    family: r.family,
                                    symbols: r.symbols,
                                    timeframe: r.timeframe,
                                    param_summary_zh: r.param_summary_zh,
                                    candidate: r.candidate,
                                  })
                                }
                              >
                                + 上实盘
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredLeaderboard.length > visibleLimit && (
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: 12 }}>
                    <button type="button" className="btn" onClick={() => setVisibleLimit((v) => v + 200)}>
                      {t(`加载更多 (+200，剩余 ${filteredLeaderboard.length - visibleLimit} 组)`, `Load More (+200)`)}
                    </button>
                    <button type="button" className="btn" onClick={() => setVisibleLimit(filteredLeaderboard.length)}>
                      {t(`显示全部 (${filteredLeaderboard.length} 组)`, `Show All`)}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {deployTarget && (
        <div className="modal-backdrop" onClick={() => setDeployTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="panel-title">{t('部署 K 线信号策略到实盘', 'Deploy Strategy to Live')}</h3>
                <div className="muted mono" style={{ fontSize: 12 }}>
                  {deployTarget.strategy_id} · {deployTarget.symbols.join('/')} · {fmtTf(deployTarget.timeframe)}
                </div>
              </div>
              <button type="button" className="btn" onClick={() => setDeployTarget(null)}>{t('关闭', 'Close')}</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, padding: 10, borderRadius: 8, background: 'var(--bg-2)' }}>
                {deployTarget.param_summary_zh}
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span>{t('绑定实盘交易所账户（永续合约）', 'Exchange Account (Perp)')}</span>
                <select value={deployAccountId} onChange={(e) => setDeployAccountId(e.target.value)} aria-label="实盘账户">
                  <option value="">{t('请选择可用账户...', 'Select an account...')}</option>
                  {eligibleAccounts.map((acc) => (
                    <option key={acc.account_id} value={acc.account_id} disabled={!acc.eligible}>
                      {acc.label} ({acc.account_id} · {acc.exchange.toUpperCase()})
                      {!acc.eligible && acc.ineligible_reason ? ` — ${acc.ineligible_reason}` : ''}
                    </option>
                  ))}
                </select>
                {eligibleAccounts.filter((a) => a.eligible).length === 0 && (
                  <span className="neg" style={{ fontSize: 12 }}>
                    {t('暂无可用账户：请先前往「交易所与币对 → 交易所账户与密钥」添加并启用无提现权限的 API 密钥（支持 Binance / Hyperliquid / OKX / Bybit）。', 'No eligible accounts configured.')}
                  </span>
                )}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                  <span>{t('分配实盘本金 (USDT)', 'Allocated Capital (USDT)')}</span>
                  <input className="mono" type="number" min={20} step={10} value={deployCapital} onChange={(e) => setDeployCapital(e.target.value)} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                  <span>{t('最大回撤硬熔断 (%)', 'Max Drawdown Breaker (%)')}</span>
                  <input className="mono" type="number" min={1} max={80} step={1} value={deployCbPct} onChange={(e) => setDeployCbPct(e.target.value)} />
                </label>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={deployEnableNow} onChange={(e) => setDeployEnableNow(e.target.checked)} />
                <span>{t('部署后立即启用（锚定最新已闭合 K 线，下一根新 K 线开始真实下单）', 'Enable immediately on next closed bar')}</span>
              </label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" className="btn" onClick={() => setDeployTarget(null)}>{t('取消', 'Cancel')}</button>
                <button type="button" className="btn btn-primary" disabled={deployingLive || !deployAccountId} onClick={() => void handleSubmitLiveDeploy()}>
                  {deployingLive ? t('部署中...', 'Deploying...') : t('确认部署到实盘', 'Confirm Deploy Live')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {pineModal && (
        <div className="modal-backdrop" onClick={() => setPineModal(null)}>
          <div className="modal-card" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="panel-title mono">{pineModal.id}</h3>
                <div className="muted" style={{ fontSize: 12 }}>{pineModal.title} · {pineModal.summary}</div>
              </div>
              <button type="button" className="btn" onClick={() => setPineModal(null)}>{t('关闭', 'Close')}</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>TradingView Pine Script v5</strong>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(pineModal.code);
                    onToast(t('已复制 Pine Script 到剪贴板', 'Copied Pine Script'));
                  }}
                >
                  {t('复制脚本', 'Copy Script')}
                </button>
              </div>
              <pre className="mono" style={{ background: 'var(--bg-2)', padding: 12, borderRadius: 8, overflow: 'auto', maxHeight: 280, fontSize: 12 }}>
                {pineModal.code}
              </pre>
              {pineModal.liveOrders.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 200 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>{t('时间', 'Time')}</th>
                        <th>{t('方向', 'Side')}</th>
                        <th>{t('成交量 / 均价', 'Filled / AvgPx')}</th>
                        <th>{t('确定性', 'Certainty')}</th>
                        <th>{t('订单号 / 原因', 'Order ID / Reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pineModal.liveOrders.map((ord) => (
                        <tr key={ord.client_order_id}>
                          <td className="mono">{fmtDateTime(ord.timestamp_ms)}</td>
                          <td className={ord.side === 'BUY' ? 'pos' : 'neg'}>{ord.side}{ord.reduce_only ? ' (RO)' : ''}</td>
                          <td className="mono">{ord.filled_qty} / {ord.requested_qty} @ {fmtNum(ord.avg_fill_price, 2)}</td>
                          <td className="mono">{ord.certainty}</td>
                          <td className="mono" style={{ fontSize: 11 }}>{ord.exchange_order_id ?? ord.client_order_id} · {ord.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {pineModal.trades.length > 0 && (
                <div className="table-wrap" style={{ maxHeight: 220 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>{t('时间', 'Closed')}</th>
                        <th>{t('方向', 'Side')}</th>
                        <th>{t('入场 / 出场', 'Entry / Exit')}</th>
                        <th>{t('净盈亏', 'Net PnL')}</th>
                        <th>{t('原因', 'Reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pineModal.trades.map((tr) => (
                        <tr key={tr.trade_id}>
                          <td className="mono">{fmtDateTime(tr.closed_at_ms)}</td>
                          <td className={tr.direction > 0 ? 'pos' : 'neg'}>{tr.direction > 0 ? '多' : '空'}</td>
                          <td className="mono">{fmtNum(tr.entry_price, 2)} → {fmtNum(tr.exit_price, 2)}</td>
                          <td className={`mono ${Number(tr.net_pnl_usd) >= 0 ? 'pos' : 'neg'}`}>{fmtSignedUsd(tr.net_pnl_usd, 4)}</td>
                          <td>{tr.exit_reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function EquityCurveChart({ curves }: { curves: CandidateScreeningResult[] }): React.ReactElement {
  const palette = ['#007aff', '#127632', '#934d00', '#ce2016'];
  const allVals = curves.flatMap((c) => c.equity_curve.flatMap((p) => [Number(p.equity_usd), Number(p.benchmark_usd)]));
  const minV = Math.min(...allVals, 80);
  const maxV = Math.max(...allVals, 120);
  const span = Math.max(1, maxV - minV);
  const w = 720;
  const h = 180;
  const toPath = (pts: number[]) =>
    pts
      .map((v, i) => {
        const x = (i / Math.max(1, pts.length - 1)) * w;
        const y = h - ((v - minV) / span) * (h - 20) - 10;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  const benchPts = curves[0]?.equity_curve.map((p) => Number(p.benchmark_usd)) ?? [];

  return (
    <div style={{ background: 'var(--bg-2)', borderRadius: 12, padding: 12 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 8, fontSize: 12 }}>
        {curves.map((c, idx) => (
          <span key={c.strategy_id} className="mono" style={{ color: palette[idx % palette.length] }}>
            ━ {c.strategy_id} ({c.oos_return_pct}%)
          </span>
        ))}
        <span className="muted mono">┄ 买入持有基准</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 180 }}>
        {benchPts.length > 1 && (
          <path d={toPath(benchPts)} fill="none" stroke="var(--label-2)" strokeWidth={1.5} strokeDasharray="4 4" />
        )}
        {curves.map((c, idx) => (
          <path
            key={c.strategy_id}
            d={toPath(c.equity_curve.map((p) => Number(p.equity_usd)))}
            fill="none"
            stroke={palette[idx % palette.length]}
            strokeWidth={2}
          />
        ))}
      </svg>
    </div>
  );
}
