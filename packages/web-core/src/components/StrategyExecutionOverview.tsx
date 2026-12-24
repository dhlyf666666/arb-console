/**
 * 策略详情页纯只读绩效与执行实况总览组件（管理端与观测台共用）：
 * 展示胜率、已平仓盈亏、手续费盈亏、在途浮盈亏、执行漏斗、节点所间延迟、最近信号进度与风控门禁诊断。
 */

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { ExecutionReport, InstanceLiveMonitorView } from '../types/shared';
import {
  bpsToPctText,
  decimalToScaledBigInt,
  fmtDateTime,
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  scaledBigIntToDecimal,
} from '../utils/format';
import { PnlAmount } from './PnlAmount';

const USD_SCALE = 4;

export interface ExecutionKindBadge {
  kind: 'close' | 'rollback' | 'rejected' | 'entry';
  label: string;
  tagClass: string;
}

/**
 * 根据成交回报状态、`execution_role` 与结构化备注归类执行类型（开仓 / 平仓 / 回滚 / 风控拦截）。
 */
export function classifyExecutionKind(exec: ExecutionReport, isEn: boolean): ExecutionKindBadge {
  const status = String(exec.status || '').toLowerCase();
  if (
    status === 'rolled_back' ||
    status === 'rollback_failed' ||
    exec.execution_role === 'rollback'
  ) {
    return {
      kind: 'rollback',
      label: isEn ? 'Rollback' : '回滚',
      tagClass: 'tag tag-warning',
    };
  }
  if (status === 'rejected_by_risk') {
    return {
      kind: 'rejected',
      label: isEn ? 'Rejected' : '风控拦截',
      tagClass: 'tag tag-negative',
    };
  }
  const notes = String(exec.notes || '');
  const summary = String(exec.summary || '');
  const legs = exec.leg_results ?? exec.legs ?? [];
  const allRollbackLegs = legs.length > 0 && legs.every((leg) => Boolean(leg.is_rollback));
  const isClose =
    exec.execution_role === 'exit' ||
    notes.includes('[CLOSE_DIRECTIONAL:') ||
    notes.includes('[CLOSE_POSITION') ||
    notes.includes('[UNWIND') ||
    summary.includes('Unwind') ||
    allRollbackLegs;
  if (isClose) {
    return {
      kind: 'close',
      label: isEn ? 'Close' : '平仓',
      tagClass: 'tag tag-cyan',
    };
  }
  return {
    kind: 'entry',
    label: isEn ? 'Entry' : '开仓',
    tagClass: 'tag tag-positive',
  };
}

/**
 * 使用 4 位定点 `BigInt` 精确累加两项已水合美元金额；任一输入尚未水合（`null` / `undefined`）或非法时闭合返回 `null`（渲染为 `'—'`）。
 */
function addHydratedScaledUsd(a: unknown, b: unknown): string | null {
  if (a === undefined || a === null || b === undefined || b === null) return null;
  const sa = decimalToScaledBigInt(a, USD_SCALE);
  const sb = decimalToScaledBigInt(b, USD_SCALE);
  if (sa === null || sb === null) return null;
  return scaledBigIntToDecimal(sa + sb, USD_SCALE);
}

/**
 * 对手续费金额取反得到带符号手续费盈亏（手续费支出为负，Maker 净返佣为正）。
 */
function resolveFeePnlUsd(item: InstanceLiveMonitorView): string | number | null {
  if (item.fee_pnl_usd !== undefined && item.fee_pnl_usd !== null) {
    return item.fee_pnl_usd;
  }
  const scaled = decimalToScaledBigInt(item.cumulative_fees_usd, USD_SCALE);
  if (scaled === null) return null;
  return scaledBigIntToDecimal(-scaled, USD_SCALE);
}

export interface StrategyExecutionOverviewProps {
  item: InstanceLiveMonitorView;
  fallbackOpenCount?: number;
  fallbackOpenUpnl?: string | number | null;
}

/**
 * 渲染单策略核心绩效 KPI（胜率、已平仓盈亏、手续费盈亏、在途浮盈、成交漏斗）与实时执行诊断条。
 */
export function StrategyExecutionOverview({
  item,
  fallbackOpenCount,
  fallbackOpenUpnl,
}: StrategyExecutionOverviewProps): React.ReactElement {
  const { t } = useI18n();

  const closedCount = item.closed_trades_count;
  const wins = item.winning_trades_count ?? 0;
  const losses = item.losing_trades_count ?? 0;
  const winRateNum = parseStrictFiniteNumber(item.win_rate_pct);
  const profitFactorNum = parseStrictFiniteNumber(item.profit_factor);

  const closedPnl = item.closed_pnl_usd;
  const closedGrossPnl = item.closed_gross_pnl_usd;
  const realizedPnl = item.realized_pnl_usd;
  const cumulativeFees = item.cumulative_fees_usd;
  const feePnl = resolveFeePnlUsd(item);

  const openCount = item.open_positions_count ?? fallbackOpenCount;
  const openUpnl =
    item.unrealized_pnl_usd !== undefined && item.unrealized_pnl_usd !== null
      ? item.unrealized_pnl_usd
      : fallbackOpenUpnl;
  const effectiveOpenUpnlForNet =
    openUpnl !== undefined && openUpnl !== null ? openUpnl : openCount === 0 ? 0 : null;
  const totalNetPnl = addHydratedScaledUsd(realizedPnl, effectiveOpenUpnlForNet);

  const fills = item.filled_trades_count ?? item.trades_count;
  const rollbacks = item.rolled_back_trades_count;
  const rejected = item.rejected_trades_count ?? 0;
  const scanned = item.candidates_scanned_count ?? item.shadow_signals_count;
  const qualified = item.qualified_triggers_count ?? item.shadow_signals_count;

  const region = item.assigned_region || item.node_region || '';
  const rtts = item.venue_rtts_ms ?? [];
  const maxLossNum = parseStrictFiniteNumber(item.max_loss_usd);
  const trackedLossNum = parseStrictFiniteNumber(item.current_tracked_loss_usd);
  const lastEdgeNum = parseStrictFiniteNumber(item.last_candidate_edge_bps);
  const bestEdgeNum = parseStrictFiniteNumber(item.best_candidate_edge_bps);
  const thresholdNum = parseStrictFiniteNumber(item.min_net_spread_bps);

  const winRateTone =
    winRateNum === null ? undefined : winRateNum >= 50 ? 1 : -1;

  return (
    <div className="strategy-exec-overview">
      <div className="kpi-grid strategy-kpi-grid" aria-label={t('策略核心绩效指标', 'Strategy performance metrics')}>
        <div className="kpi-card">
          <div className="kpi-label">{t('平仓胜率', 'Win Rate')}</div>
          <div className="kpi-value mono" data-sign={winRateTone}>
            {closedCount !== undefined && closedCount > 0 && winRateNum !== null
              ? `${fmtNum(winRateNum, 1)}%`
              : '—'}
          </div>
          <div className="kpi-sub">
            {closedCount === undefined ? (
              t('等待绩效指标同步', 'Waiting for metrics sync')
            ) : closedCount > 0 ? (
              <>
                {wins} {t('胜', 'W')} / {losses} {t('负', 'L')} · {t('已平仓', 'Closed')} {closedCount}
                {profitFactorNum !== null ? ` · PF ${fmtNum(profitFactorNum, 2)}` : ''}
              </>
            ) : (
              t('暂无已平仓记录', 'No closed trades yet')
            )}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t('已平仓盈亏', 'Closed PnL')}</div>
          <div className="kpi-value mono">
            <PnlAmount value={closedPnl} />
          </div>
          <div className="kpi-sub">
            {t('毛盈亏', 'Gross')} <PnlAmount value={closedGrossPnl} /> · {t('累计落袋', 'Total Realized')}{' '}
            <PnlAmount value={realizedPnl} />
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t('手续费盈亏', 'Fee PnL')}</div>
          <div className="kpi-value mono">
            <PnlAmount value={feePnl} />
          </div>
          <div className="kpi-sub">
            {t('累计手续费', 'Total Fees')} {fmtUsd(cumulativeFees, 4)}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t('在途持仓 / 浮盈亏', 'Open Positions / uPnL')}</div>
          <div className="kpi-value mono">
            <PnlAmount value={openUpnl} />
          </div>
          <div className="kpi-sub">
            {t('在途', 'Open')} {openCount ?? '—'} {t('笔', 'pos')} · {t('含浮盈总净值', 'Net Equity')}{' '}
            <PnlAmount value={totalNetPnl} />
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">{t('执行成交 / 回滚', 'Fills / Rollbacks')}</div>
          <div className="kpi-value mono">
            {fills ?? '—'} / {rollbacks ?? '—'}
          </div>
          <div className="kpi-sub">
            {t('候选', 'Scanned')} {scanned ?? '—'} → {t('达标', 'Qualified')} {qualified ?? '—'}
            {rejected > 0 ? ` · ${t('风控拒单', 'Rejected')} ${rejected}` : ''}
          </div>
        </div>
      </div>

      <div className="panel strategy-exec-diag" aria-label={t('策略执行状态观测', 'Execution diagnostics')}>
        <div className="panel-body grid-3">
          <div>
            <div className="kpi-label">{t('执行节点与所间延迟', 'Worker Node & Venue RTT')}</div>
            <div className="strategy-diag-line mono">
              <span>{item.assigned_node_id || t('未分配节点', 'Unassigned')}</span>
              {region ? <span className="muted">({region})</span> : null}
              {item.assigned_node_id ? (
                <span className={`tag ${item.node_online ? 'tag-positive' : 'tag-negative'}`}>
                  {item.node_online ? t('在线', 'Online') : t('离线', 'Offline')}
                </span>
              ) : null}
            </div>
            <div className="kpi-sub mono">
              {rtts.length > 0
                ? rtts.map(([ex, ms]) => `${ex.toUpperCase()} ${ms}ms`).join(' · ')
                : (item.bound_exchanges ?? []).length > 0
                  ? (item.bound_exchanges ?? []).map((ex) => ex.toUpperCase()).join(' · ')
                  : t('等待节点延迟探针', 'Waiting for RTT probes')}
              {item.target_leverage ? ` · ${fmtNum(item.target_leverage, 1)}x` : ''}
            </div>
          </div>

          <div>
            <div className="kpi-label">{t('信号扫描与最近成交', 'Signal Progress & Latest Fill')}</div>
            <div className="strategy-diag-line mono">
              {lastEdgeNum !== null ? (
                <>
                  <span>{item.last_candidate_symbol || item.last_candidate_route || '—'}</span>{' '}
                  <span>{bpsToPctText(lastEdgeNum)}</span>
                  {thresholdNum !== null ? (
                    <span className="muted">
                      / {t('门槛', 'Min')} {fmtNum(thresholdNum, 1)} bps
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="muted">{t('等待实时候选信号扫描', 'Waiting for live candidate scans')}</span>
              )}
            </div>
            <div className="kpi-sub mono">
              {bestEdgeNum !== null
                ? `${t('峰值', 'Best')} ${item.best_candidate_symbol ?? ''} ${bpsToPctText(bestEdgeNum)} · `
                : ''}
              {item.last_execution_at_ms
                ? `${t('最近成交', 'Last Fill')} ${fmtDateTime(item.last_execution_at_ms)}`
                : t('尚无成交时间戳', 'No fills yet')}
            </div>
          </div>

          <div>
            <div className="kpi-label">{t('资金配额与门禁诊断', 'Capital & Gate Diagnostics')}</div>
            <div className="strategy-diag-line mono">
              {t('资金', 'Cap')} {fmtUsd(item.allocated_capital_usd, 2)} · {t('单笔', 'Order')}{' '}
              {fmtUsd(item.order_notional_usd, 2)}
              {maxLossNum !== null && maxLossNum > 0
                ? ` · ${t('止损', 'Loss Guard')} ${fmtUsd(trackedLossNum ?? 0, 2)} / ${fmtUsd(maxLossNum, 2)}`
                : ''}
            </div>
            <div className="kpi-sub">
              {item.last_gate_notice ? (
                <span className="warn-text">
                  {item.last_gate_notice.message} ({fmtDateTime(item.last_gate_notice.updated_at_ms)})
                </span>
              ) : (
                <span>
                  {maxLossNum !== null && maxLossNum > 0
                    ? t('亏损保护正常监控中，无近期门禁阻断', 'Loss guard active, no recent gate blocks')
                    : t('未设单策略止损上限，无近期门禁阻断', 'No per-strategy loss cap, no recent gate blocks')}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
