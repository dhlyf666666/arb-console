/**
 * 36 家族历史回测研究初筛实验室面板（内嵌于「历史回测」页签）。
 * 仅限研究与加入「策略列表」模拟试跑，禁止绕过 T0/T3/T4 RawL2 验证门禁直接上实盘。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../api/httpClient';
import type { ConfirmDialogState } from './ConfirmDialog';
import {
  fmtKlineTf,
  KlinePineScriptModal,
} from './modals/KlineTrialEditModal';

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

interface ScreeningAutoSchedule {
  auto_enabled: boolean;
  interval_secs: number;
  running: boolean;
  venue: string;
  lookback_days: number;
  last_run_at_ms?: number | null;
  next_run_at_ms: number;
  last_error?: string | null;
}

const OVERVIEW_POLL_IDLE_MS = 60_000;
const OVERVIEW_POLL_RUNNING_MS = 10_000;

function fmtScheduleTime(ms?: number | null, withDate = false): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!withDate) return hhmm;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm}`;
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
type FamilySortKey =
  | 'label_zh'
  | 'round'
  | 'tested_count'
  | 'passed_first_four'
  | 'passed_all_six'
  | 'median_is_return_pct'
  | 'median_oos_return_pct';
type LeaderSortKey =
  | 'strategy_id'
  | 'is_return_pct'
  | 'oos_return_pct'
  | 'oos_sharpe'
  | 'win_share'
  | 'oos_dd'
  | 'full_trades'
  | 'gates_passed';

function compareNullableNum(a: number | null, b: number | null, dir: SortDir): number {
  const av = a !== null && Number.isFinite(a) ? a : null;
  const bv = b !== null && Number.isFinite(b) ? b : null;
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  return dir === 'asc' ? av - bv : bv - av;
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
  const isActive = activeKey === sortKey;
  return (
    <th aria-sort={isActive ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        style={{
          background: 'transparent',
          border: 0,
          padding: 0,
          font: 'inherit',
          fontWeight: isActive ? 700 : 600,
          color: isActive ? 'var(--accent-text)' : 'inherit',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          whiteSpace: 'nowrap',
        }}
      >
        <span>{label}</span>
        <span style={{ opacity: isActive ? 1 : 0.35, fontSize: 11 }}>
          {isActive ? (dir === 'asc' ? '↑' : '↓') : '↕'}
        </span>
      </button>
    </th>
  );
}

const FUNNEL_LABELS_ZH = (familyCount: number) => [
  `原始策略组合（${familyCount} 家族）`,
  '第 1 关：训练期 (IS) 净收益 > 0',
  '第 2 关：样本外 (OOS) 净收益 > 0',
  '第 3 关：OOS 回撤 ≤ 15% 且 全周期 ≤ 25%',
  '第 4 关：全周期 ≥ 12 笔 且 OOS ≥ 4 笔',
  '第 5 关：OOS 夏普比率 ≥ 0.5',
  '第 6 关：OOS 单笔盈利占比 ≤ 60%（初筛全过）',
];

export function KlineScreeningPanel({
  apiConfig,
  onToast,
  onRefresh,
  onNavigateInstances,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onRefresh?: () => void;
  onNavigateInstances?: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [report, setReport] = useState<ScreeningLabReport | null>(null);
  const [autoSchedule, setAutoSchedule] = useState<ScreeningAutoSchedule | null>(null);
  const [runningLab, setRunningLab] = useState(false);
  const [labVenue, setLabVenue] = useState<'binance' | 'hyperliquid'>('binance');
  const [labDays, setLabDays] = useState('190');
  const [labFamily, setLabFamily] = useState('all');
  const [labScope, setLabScope] = useState<'all' | 'p6' | 'p5' | 'p4'>('all');
  const [labSymbol, setLabSymbol] = useState('ALL');
  const [labTf, setLabTf] = useState('ALL');
  const [labSearch, setLabSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(200);
  const [familySort, setFamilySort] = useState<{ key: FamilySortKey; dir: SortDir }>({
    key: 'median_oos_return_pct',
    dir: 'desc',
  });
  const [leaderSort, setLeaderSort] = useState<{ key: LeaderSortKey; dir: SortDir }>({
    key: 'oos_return_pct',
    dir: 'desc',
  });
  const [pineStrategyId, setPineStrategyId] = useState<string | null>(null);

  const loadLatestReport = useCallback(
    async (silent = false) => {
      try {
        const res = await adminApiFetch<{
          latest_report?: ScreeningLabReport | null;
          auto_schedule?: ScreeningAutoSchedule | null;
        }>(apiConfig, '/api/admin/kline-lab/overview');
        if (res.latest_report) setReport(res.latest_report);
        if (res.auto_schedule) setAutoSchedule(res.auto_schedule);
      } catch (err) {
        if (!silent) {
          onToast(err instanceof Error ? err.message : String(err), true);
        }
      }
    },
    [apiConfig, onToast]
  );

  useEffect(() => {
    void loadLatestReport(false);
  }, [loadLatestReport]);

  useEffect(() => {
    const intervalMs = autoSchedule?.running ? OVERVIEW_POLL_RUNNING_MS : OVERVIEW_POLL_IDLE_MS;
    const timer = window.setInterval(() => {
      void loadLatestReport(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [autoSchedule?.running, loadLatestReport]);

  const toggleFamilySort = (key: FamilySortKey) => {
    setFamilySort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc',
    }));
  };

  const toggleLeaderSort = (key: LeaderSortKey) => {
    setLeaderSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc',
    }));
  };

  const handleRunScreening = async () => {
    const days = Math.max(60, Math.min(365, Math.round(Number(labDays) || 190)));
    setRunningLab(true);
    try {
      const res = await adminApiFetch<{
        report?: ScreeningLabReport;
        auto_schedule?: ScreeningAutoSchedule | null;
      }>(
        apiConfig,
        '/api/admin/kline-lab/run-screening',
        {
          method: 'POST',
          body: JSON.stringify({
            venue: labVenue,
            lookback_days: days,
            config: {
              venue: labVenue,
              initial_capital_usd: '100',
              taker_fee_bps: '5.0',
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
      if (res.auto_schedule) setAutoSchedule(res.auto_schedule);
      if (res.report) {
        setReport(res.report);
        onToast(
          t(
            `初筛完成：${res.report.total_candidates} 组，初筛全过 ${res.report.funnel_counts[6] ?? 0} 组`,
            `Screening done: ${res.report.total_candidates} candidates`
          )
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningLab(false);
    }
  };

  const handlePromote = async (item: CandidateScreeningResult) => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/trials/promote', {
        method: 'POST',
        body: JSON.stringify({
          candidate: item.candidate,
          gate_tier: item.passed_all_six
            ? 'preliminary_tier_a'
            : item.gates_passed >= 5
              ? 'preliminary_tier_b'
              : 'promoted',
        }),
      });
      onToast(
        t(
          `已加入「策略列表」模拟试跑：${item.strategy_id}`,
          `Added paper trial to Strategy List: ${item.strategy_id}`
        )
      );
      onRefresh?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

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
      else if (familySort.key === 'median_is_return_pct') {
        diff = compareNullableNum(Number(a.median_is_return_pct), Number(b.median_is_return_pct), familySort.dir);
      } else if (familySort.key === 'median_oos_return_pct') {
        diff = compareNullableNum(Number(a.median_oos_return_pct), Number(b.median_oos_return_pct), familySort.dir);
      }
      if (diff !== 0) return diff;
      return (
        Number(b.median_oos_return_pct) - Number(a.median_oos_return_pct) ||
        Number(b.median_is_return_pct) - Number(a.median_is_return_pct) ||
        b.passed_all_six - a.passed_all_six ||
        b.passed_first_four - a.passed_first_four ||
        a.round - b.round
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
      if (labSymbol !== 'ALL' && labSymbol !== 'MULTI' && !r.symbols.some((s) => s.startsWith(labSymbol))) {
        return false;
      }
      if (labTf !== 'ALL' && fmtKlineTf(r.timeframe) !== labTf) return false;
      if (q && !`${r.strategy_id} ${r.title_zh} ${r.param_summary_zh}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const mult = leaderSort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      let diff = 0;
      if (leaderSort.key === 'strategy_id') diff = a.strategy_id.localeCompare(b.strategy_id) * mult;
      else if (leaderSort.key === 'is_return_pct') {
        diff = compareNullableNum(Number(a.is_return_pct), Number(b.is_return_pct), leaderSort.dir);
      } else if (leaderSort.key === 'oos_return_pct') {
        diff = compareNullableNum(Number(a.oos_return_pct), Number(b.oos_return_pct), leaderSort.dir);
      } else if (leaderSort.key === 'oos_sharpe') {
        diff = compareNullableNum(Number(a.oos_sharpe), Number(b.oos_sharpe), leaderSort.dir);
      } else if (leaderSort.key === 'win_share') {
        diff = compareNullableNum(
          a.oos_max_single_win_share_pct ? Number(a.oos_max_single_win_share_pct) : null,
          b.oos_max_single_win_share_pct ? Number(b.oos_max_single_win_share_pct) : null,
          leaderSort.dir
        );
      } else if (leaderSort.key === 'oos_dd') {
        diff = compareNullableNum(Number(a.oos_max_drawdown_pct), Number(b.oos_max_drawdown_pct), leaderSort.dir);
      } else if (leaderSort.key === 'full_trades') diff = (a.full_trades - b.full_trades) * mult;
      else if (leaderSort.key === 'gates_passed') diff = (a.gates_passed - b.gates_passed) * mult;
      if (diff !== 0) return diff;
      return (
        Number(b.oos_return_pct) - Number(a.oos_return_pct) ||
        Number(b.is_return_pct) - Number(a.is_return_pct) ||
        b.gates_passed - a.gates_passed ||
        Number(b.oos_sharpe) - Number(a.oos_sharpe) ||
        a.strategy_id.localeCompare(b.strategy_id)
      );
    });
  }, [report, labFamily, labScope, labSymbol, labTf, labSearch, leaderSort]);

  const maxFunnel = report?.funnel_counts[0] || 1;
  const topWinners = useMemo(
    () =>
      [...(report?.leaderboard ?? [])]
        .filter((r) => r.passed_all_six && r.equity_curve.length > 1)
        .sort((a, b) => Number(b.oos_return_pct) - Number(a.oos_return_pct))
        .slice(0, 4),
    [report]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 className="panel-title">
              {t(`${familyCount} 家族研究初筛实验室（仅研究与模拟试跑 · t 收盘算信号 t+1 开盘成交）`, `${familyCount}-Family Prelim Research Lab`)}
            </h3>
            <div className="muted" style={{ fontSize: 12 }}>
              {t('初筛结果仅限加入「策略列表」模拟试跑；实盘准入须经受控 RawL2 多折验证模型与主 OMS 风控预扣。', 'Preliminary screening results are for research and paper trial only.')}
            </div>
            <div
              aria-live="polite"
              style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6, fontSize: 12 }}
            >
              <span className={`tag ${runningLab || autoSchedule?.running ? 'tag-cyan' : 'tag-positive'}`}>
                {runningLab || autoSchedule?.running
                  ? t('自动重算中...', 'Auto-running...')
                  : t('每小时整点自动重算', 'Hourly Auto-Run')}
              </span>
              <span className="muted mono">
                {t(
                  `上次更新 ${fmtScheduleTime(report?.created_at_ms ?? autoSchedule?.last_run_at_ms, true)} · 下次自动运行 ${fmtScheduleTime(autoSchedule?.next_run_at_ms)}`,
                  `Last ${fmtScheduleTime(report?.created_at_ms ?? autoSchedule?.last_run_at_ms, true)} · Next ${fmtScheduleTime(autoSchedule?.next_run_at_ms)}`
                )}
              </span>
              {autoSchedule?.last_error ? (
                <span className="tag tag-warning">
                  {t(`最近定时任务异常：${autoSchedule.last_error}`, `Last error: ${autoSchedule.last_error}`)}
                </span>
              ) : null}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {onNavigateInstances && (
              <button type="button" className="btn" onClick={onNavigateInstances}>
                {t('查看策略列表', 'Go to Strategy List')}
              </button>
            )}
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
              {runningLab ? t('初筛计算中...', 'Screening...') : t(`运行 ${familyCount} 家族研究初筛`, `Run ${familyCount}-Family Prelim Screening`)}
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
                      <div
                        style={{
                          width: `${widthPct}%`,
                          height: '100%',
                          background: idx === 6 ? 'var(--accent-green)' : 'var(--accent-fill)',
                          borderRadius: 6,
                        }}
                      />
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
                    <SortableTh label={t('初筛全过', 'All Passed')} sortKey="passed_all_six" activeKey={familySort.key} dir={familySort.dir} onSort={toggleFamilySort} />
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
            {t(`尚未生成初筛报告，点击右上角「运行 ${familyCount} 家族研究初筛」开始扫描（初筛结果仅限模拟试跑，实盘准入须经 RawL2 多折验证）。`, 'Click Run to execute preliminary screening.')}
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
                <option value="p6">{t('仅初筛全过', 'Passed All')}</option>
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
                  <SortableTh label={t('初筛门禁', 'Gates')} sortKey="gates_passed" activeKey={leaderSort.key} dir={leaderSort.dir} onSort={toggleLeaderSort} />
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
                    <td className="mono">{r.symbols.map((s) => s.replace('/USDT', '')).join('/')} · {fmtKlineTf(r.timeframe)}</td>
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
                        <button type="button" className="btn" onClick={() => setPineStrategyId(r.strategy_id)}>
                          Pine
                        </button>
                        <button type="button" className="btn" onClick={() => void handlePromote(r)}>
                          + 试跑
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredLeaderboard.length > visibleLimit && (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: 12 }}>
                <button type="button" className="btn" onClick={() => setVisibleLimit((v) => v + 200)}>
                  {t(`加载更多 (+200，剩余 ${filteredLeaderboard.length - visibleLimit} 组)`, 'Load More (+200)')}
                </button>
                <button type="button" className="btn" onClick={() => setVisibleLimit(filteredLeaderboard.length)}>
                  {t(`显示全部 (${filteredLeaderboard.length} 组)`, 'Show All')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <KlinePineScriptModal
        strategyId={pineStrategyId}
        apiConfig={apiConfig}
        onToast={onToast}
        onClose={() => setPineStrategyId(null)}
      />
    </div>
  );
}

/**
 * 符合 Apple HIG 亮/暗双色对比度红线（>= 4.5:1）的语义净值曲线调色板：
 * - 亮色表面 `--bg-2` (#f1f3f6): 5.21:1 / 5.20:1 / 5.73:1 / 4.93:1
 * - 暗色表面 `--bg-2` (#2c2c2e): 5.01:1 / 8.70:1 / 8.98:1 / 5.76:1
 */
export const EQUITY_CURVE_PALETTE = [
  'var(--accent-text)',
  'var(--accent-green)',
  'var(--accent-amber)',
  'var(--accent-red)',
] as const;

/**
 * 单次 `for...of` 线性扫描求解多条净值与基准曲线的纵轴极值，支持 100,000+ 数据点零调用栈溢出与零临时大数组分配。
 */
export function computeEquityCurveBounds(
  curves: ReadonlyArray<{
    equity_curve: ReadonlyArray<{ equity_usd: string | number; benchmark_usd: string | number }>;
  }>
): { minV: number; maxV: number; span: number } {
  let minV = 80;
  let maxV = 120;
  for (const curve of curves) {
    for (const pt of curve.equity_curve) {
      const eq = Number(pt.equity_usd);
      if (Number.isFinite(eq)) {
        if (eq < minV) minV = eq;
        if (eq > maxV) maxV = eq;
      }
      const bm = Number(pt.benchmark_usd);
      if (Number.isFinite(bm)) {
        if (bm < minV) minV = bm;
        if (bm > maxV) maxV = bm;
      }
    }
  }
  return { minV, maxV, span: Math.max(1, maxV - minV) };
}

/**
 * 将任意长度净值序列映射为 SVG 折线路径；当序列点数超过像素列分辨率上限时按桶保留首尾与极值包络，确保峰值与最大回撤零失真。
 */
function buildEquitySvgPath(
  rawPoints: readonly number[],
  minV: number,
  span: number,
  width: number,
  height: number
): string {
  const n = rawPoints.length;
  if (n === 0) return '';
  const maxBuckets = width;
  const projectY = (v: number) => height - ((v - minV) / span) * (height - 20) - 10;
  const projectX = (idx: number) => (idx / Math.max(1, n - 1)) * width;

  const segments: string[] = [];
  if (n <= maxBuckets * 2) {
    for (let i = 0; i < n; i++) {
      segments.push(
        `${i === 0 ? 'M' : 'L'}${projectX(i).toFixed(1)},${projectY(rawPoints[i]).toFixed(1)}`
      );
    }
    return segments.join(' ');
  }

  const bucketSize = n / maxBuckets;
  let started = false;
  const pushIdx = (idx: number) => {
    segments.push(
      `${started ? 'L' : 'M'}${projectX(idx).toFixed(1)},${projectY(rawPoints[idx]).toFixed(1)}`
    );
    started = true;
  };

  for (let b = 0; b < maxBuckets; b++) {
    const start = Math.floor(b * bucketSize);
    const end = b === maxBuckets - 1 ? n : Math.min(n, Math.floor((b + 1) * bucketSize));
    if (start >= end) continue;

    let minIdx = start;
    let maxIdx = start;
    for (let i = start + 1; i < end; i++) {
      if (rawPoints[i] < rawPoints[minIdx]) minIdx = i;
      if (rawPoints[i] > rawPoints[maxIdx]) maxIdx = i;
    }

    if (b === 0) pushIdx(start);
    if (minIdx <= maxIdx) {
      if (minIdx !== start) pushIdx(minIdx);
      if (maxIdx !== minIdx) pushIdx(maxIdx);
    } else {
      if (maxIdx !== start) pushIdx(maxIdx);
      if (minIdx !== maxIdx) pushIdx(minIdx);
    }
    if (b === maxBuckets - 1 && end - 1 !== minIdx && end - 1 !== maxIdx) {
      pushIdx(end - 1);
    }
  }
  return segments.join(' ');
}

export function EquityCurveChart({
  curves,
}: {
  curves: ReadonlyArray<
    Pick<CandidateScreeningResult, 'strategy_id' | 'oos_return_pct' | 'equity_curve'>
  >;
}): React.ReactElement {
  const { minV, span } = computeEquityCurveBounds(curves);
  const w = 720;
  const h = 180;
  const benchPts = curves[0]?.equity_curve.map((p) => Number(p.benchmark_usd)) ?? [];

  return (
    <div style={{ background: 'var(--bg-2)', borderRadius: 12, padding: 12 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 8, fontSize: 12 }}>
        {curves.map((c, idx) => (
          <span
            key={c.strategy_id}
            className="mono"
            style={{ color: EQUITY_CURVE_PALETTE[idx % EQUITY_CURVE_PALETTE.length] }}
          >
            ━ {c.strategy_id} ({c.oos_return_pct}%)
          </span>
        ))}
        <span className="muted mono">┄ 买入持有基准</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 180 }}>
        {benchPts.length > 1 && (
          <path
            d={buildEquitySvgPath(benchPts, minV, span, w, h)}
            fill="none"
            stroke="var(--label-2)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
        )}
        {curves.map((c, idx) => (
          <path
            key={c.strategy_id}
            d={buildEquitySvgPath(
              c.equity_curve.map((p) => Number(p.equity_usd)),
              minV,
              span,
              w,
              h
            )}
            fill="none"
            stroke={EQUITY_CURVE_PALETTE[idx % EQUITY_CURVE_PALETTE.length]}
            strokeWidth={2}
          />
        ))}
      </svg>
    </div>
  );
}
