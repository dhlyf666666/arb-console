/**
 * 观测台单策略运行详情只读单页（`#strategy-detail`）：物理剔除一切启停与平仓写操作。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PnlAmount,
  RecordStatus,
  StrategyExecutionOverview,
  StrategyStatusHint,
  StrategyTitle,
  bpsToPctText,
  classifyExecutionKind,
  countDeduplicatedOpenPositions,
  fmtDateTime,
  fmtNum,
  fmtTime,
  fmtUsd,
  getArchetypeLabel,
  getStageLabel,
  groupStrategyRecords,
  hedgeTotals,
  mergeLiveStateIntoRecordsSnapshot,
  parseStrictFiniteNumber,
  reconcileLivePositions,
  resolveStrategyInstrumentScope,
  resolveStrategyStatusPresentation,
  trimQuantityZeros,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import { deskApiFetch, type DeskApiClientConfig } from '../../api/deskHttpClient';
import type {
  DeskPublicPosition,
  DeskPublicTrade,
  DeskStatePayload,
  InstanceLiveMonitorView,
  StrategyArchetype,
  StrategyRecordsPayload,
} from '../../types/deskDomain';

export default function StrategyDetailPage({
  instanceId,
  apiConfig,
  state,
  onBack,
  onOpenGuide,
}: {
  instanceId: string;
  apiConfig?: DeskApiClientConfig;
  state: DeskStatePayload | null;
  onBack: () => void;
  onOpenGuide: (archetype: string) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [recordsSnap, setRecordsSnap] = useState<StrategyRecordsPayload | null>(null);

  const loadRecords = useCallback(async () => {
    if (!apiConfig) return;
    try {
      const res = await deskApiFetch<StrategyRecordsPayload>(
        apiConfig,
        '/api/desk/strategy-records'
      );
      setRecordsSnap(res);
    } catch {
      // 保留已有只读快照
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const liveRevision = `${state?.exchange_ledger?.last_synced_at_ms ?? 0}:${state?.stats?.trades_filled ?? 0}:${state?.stats?.trades_rolled_back ?? 0}:${state?.positions?.length ?? 0}`;
  const prevRevisionRef = useRef(liveRevision);
  useEffect(() => {
    if (!state || prevRevisionRef.current === liveRevision) return;
    prevRevisionRef.current = liveRevision;
    void loadRecords();
  }, [liveRevision, loadRecords, state]);

  const item: InstanceLiveMonitorView =
    state?.live_strategies?.find((s) => s.instance_id === instanceId) || {
      instance_id: instanceId,
      name: instanceId,
      enabled: false,
    };

  const archKey = (item.archetype || 'spatial_taker_taker') as StrategyArchetype;
  const scope = resolveStrategyInstrumentScope(item.archetype, item);
  const st = resolveStrategyStatusPresentation(item, state ?? undefined, isEn);

  const effectiveRecords = useMemo(
    () => mergeLiveStateIntoRecordsSnapshot(recordsSnap, state),
    [recordsSnap, state]
  );
  const grouped = useMemo(
    () => (effectiveRecords ? groupStrategyRecords(effectiveRecords, isEn) : null),
    [effectiveRecords, isEn]
  );

  const myHedges = (state?.positions ?? []).filter(
    (p) => p.status === 'open' && Boolean(p.opening_strategy_ids?.includes(instanceId))
  );
  const reconciled = reconcileLivePositions(myHedges, state?.wallets, state?.exchange_ledger, isEn);

  const scopedPerpPositions = useMemo(() => {
    const raw = (effectiveRecords?.positions ?? []) as Array<
      DeskPublicPosition & { strategy_ids?: string[] }
    >;
    return raw.filter((p) => p.strategy_ids?.includes(instanceId));
  }, [effectiveRecords?.positions, instanceId]);

  const scopedHistory = useMemo(
    () => (grouped?.history ?? []).filter((row) => row.strategy_ids.includes(instanceId)),
    [grouped?.history, instanceId]
  );

  const scopedTrades = useMemo(() => {
    const raw = (effectiveRecords?.trades ?? []) as Array<
      DeskPublicTrade & { strategy_ids?: string[] }
    >;
    return raw.filter((tr) => tr.strategy_ids?.includes(instanceId));
  }, [effectiveRecords?.trades, instanceId]);

  const executions = item.recent_executions ?? [];
  const candidates = item.recent_candidates ?? [];
  const totalOpenCount = scope.usesPerp
    ? countDeduplicatedOpenPositions(myHedges, scopedPerpPositions)
    : 0;
  const showHedgePanel = !scope.unhedgedPerpOnly || reconciled.groups.length > 0;

  const tabs = [
    ...(scope.usesPerp
      ? ([
          ['positions', `${t('当前持仓', 'Open Positions')} (${totalOpenCount})`],
          ['history', `${t('已平仓历史', 'Closed History')} (${scopedHistory.length})`],
        ] as const)
      : []),
    ['executions', `${t('成交与回滚', 'Executions')} (${executions.length})`],
    ['candidates', `${t('候选差价信号', 'Candidates')} (${candidates.length})`],
    ['config', t('只读参数概要', 'Parameters')],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  return (
    <section id="strategy-detail" className="strategy-detail">
      <div className="detail-heading">
        <button id="strategy-back" type="button" className="btn btn-xs" onClick={onBack}>
          ← {t('返回列表', 'Back')}
        </button>
        <StrategyTitle
          id="strategy-state-strip"
          item={item}
          status={st}
          metaText={`${getArchetypeLabel(archKey, isEn)} · ${getStageLabel(item.stage ?? '', isEn)}`}
        />
        <button type="button" className="btn btn-xs btn-tinted" onClick={() => onOpenGuide(archKey)}>
          {t('策略说明', 'Strategy Guide')}
        </button>
      </div>

      <StrategyStatusHint status={st} detail />

      <StrategyExecutionOverview item={item} fallbackOpenCount={totalOpenCount} />

      <div className="segmented" role="tablist">
        {tabs.map(([k, labelTxt]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`seg-btn ${tab === k ? 'is-active' : ''}`}
            onClick={() => setTab(k)}
          >
            {labelTxt}
          </button>
        ))}
      </div>

      {scope.usesPerp && tab === 'positions' ? (
        <div className={showHedgePanel ? 'grid-2' : undefined}>
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {t('关联永续实仓', 'Attributed Perpetual Positions')} ({scopedPerpPositions.length})
              </h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                    <th>{t('方向 / 数量', 'Side / Qty')}</th>
                    <th>{t('开仓 / 标记价', 'Entry / Mark')}</th>
                    <th className="amount">{t('未实现盈亏', 'uPnL')}</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedPerpPositions.length > 0 ? (
                    scopedPerpPositions.map((p, idx) => (
                      <tr key={p.uid || `${p.exchange}-${p.symbol}-${p.direction}-${idx}`}>
                        <td className="mono">
                          {p.exchange.toUpperCase()} · {p.symbol}
                        </td>
                        <td className="mono">
                          {p.direction} · {trimQuantityZeros(p.quantity)}
                        </td>
                        <td className="mono">
                          {p.entry_price != null ? `$${fmtNum(p.entry_price, 4)}` : '—'} /{' '}
                          {p.mark_price != null ? `$${fmtNum(p.mark_price, 4)}` : '—'}
                        </td>
                        <td className="amount mono">
                          <PnlAmount value={p.unrealized_pnl_usd} />
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="muted">
                        {t('当前无归属单腿永续实仓', 'No attributed perpetual positions')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {showHedgePanel ? (
            <div className="panel">
              <div className="panel-header">
                <h3 className="panel-title">
                  {t('关联对冲组合', 'Open Hedges')} ({reconciled.groups.length})
                </h3>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('币对 / 多空路径', 'Pair / Venues')}</th>
                      <th>{t('双腿名义价值 / 净敞口', 'Gross / Net Qty')}</th>
                      <th className="amount">{t('浮动净盈亏', 'Unrealized PnL')}</th>
                      <th>{t('账本核对', 'Verification')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconciled.groups.length > 0 ? (
                      reconciled.groups.map((grp) => {
                        const totals = hedgeTotals(grp.legs);
                        return (
                          <tr key={grp.position.id}>
                            <td>
                              <strong>{grp.position.symbol}</strong>
                              <div className="muted mono" style={{ fontSize: 'var(--text-caption-1)' }}>
                                {grp.position.exchange.toUpperCase()} →{' '}
                                {(grp.position.short_exchange || grp.position.exchange).toUpperCase()}
                              </div>
                            </td>
                            <td className="mono">
                              {totals.gross} · {t('净敞口', 'Net')} {totals.net ?? '—'}
                            </td>
                            <td className="amount mono">
                              <PnlAmount value={grp.position.net_pnl_usd} />
                            </td>
                            <td>
                              <span className={`tag tag-${grp.groupCheck[0]}`}>{grp.groupCheck[1]}</span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={4} className="muted">
                          {t('当前无关联在途对冲组合', 'No open hedged positions')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {scope.usesPerp && tab === 'history' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('币对 / 来源', 'Pair / Source')}</th>
                  <th>{t('交易所 / 方向', 'Venue / Side')}</th>
                  <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
                  <th>{t('平仓原因 / 时间', 'Reason / Closed')}</th>
                  <th className="amount">{t('已实现盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {scopedHistory.length > 0 ? (
                  scopedHistory.map((row, idx) => {
                    const hedged = row.status === 'hedged';
                    const rowKey = hedged
                      ? `hedged-${row.id}`
                      : `venue-${row.uid || `${row.exchange}-${row.symbol}-${row.closed_at_ms}-${idx}`}`;
                    return (
                      <tr key={rowKey}>
                        <td>
                          <strong>{row.symbol}</strong>
                          <div className="muted">
                            {hedged ? t('对冲组合', 'Hedge') : t('交易所归档', 'Venue archive')}
                          </div>
                        </td>
                        <td className="mono">
                          {hedged
                            ? `${row.exchange.toUpperCase()} → ${(row.short_exchange || row.exchange).toUpperCase()}`
                            : `${row.exchange.toUpperCase()} · ${row.direction}`}
                        </td>
                        <td className="mono">
                          {trimQuantityZeros(hedged ? row.base_qty : row.closed_qty)}
                          <div className="muted">{fmtUsd(row.notional_usd)}</div>
                        </td>
                        <td>
                          <div>{row.close_reason || '—'}</div>
                          <div className="mono muted">{fmtDateTime(row.closed_at_ms)}</div>
                        </td>
                        <td className="amount mono">
                          <strong>
                            <PnlAmount value={hedged ? row.net_pnl_usd : row.realized_pnl_usd} />
                          </strong>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('该策略暂无归属平仓历史', 'No attributed closed position history')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'executions' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('类型 / 状态', 'Type / Status')}</th>
                  <th>{t('执行摘要', 'Summary')}</th>
                  <th className="amount">{t('名义金额', 'Notional')}</th>
                  <th className="amount">{t('手续费', 'Fee PnL')}</th>
                  <th className="amount">{t('净盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {executions.length > 0 ? (
                  executions.map((ex) => {
                    const kindBadge = classifyExecutionKind(ex, isEn);
                    const legsList = ex.leg_results ?? ex.legs ?? [];
                    const legsText =
                      legsList.length > 0
                        ? legsList
                            .map(
                              (l) =>
                                `${l.exchange.toUpperCase()} ${l.side.toUpperCase()} @ ${fmtNum(l.avg_fill_price, 4)}${l.latency_us ? ` (${l.latency_us}µs)` : ''}`
                            )
                            .join(' · ')
                        : null;
                    const feeNum = parseStrictFiniteNumber(ex.total_fees_usd);
                    const signedFee = feeNum === null ? null : -feeNum;
                    return (
                      <tr key={ex.execution_id}>
                        <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                        <td>
                          <span className={kindBadge.tagClass}>{kindBadge.label}</span>{' '}
                          <RecordStatus value={ex.status} />
                        </td>
                        <td>
                          <div>{ex.summary || legsText || ex.strategy}</div>
                          {ex.summary && legsText ? (
                            <div className="mono muted">{legsText}</div>
                          ) : null}
                        </td>
                        <td className="amount mono">{fmtUsd(ex.notional_usd)}</td>
                        <td className="amount mono">
                          <PnlAmount value={signedFee} />
                        </td>
                        <td className="amount mono">
                          <PnlAmount value={ex.realized_pnl_usd} />
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('暂无成交回报', 'No executions recorded')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'candidates' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('检测时间', 'Time')}</th>
                  <th>{t('路径', 'Route')}</th>
                  <th className="amount">{t('原始价差 / 预估成本', 'Raw Spread / Est. Cost')}</th>
                  <th className="amount">{t('因子分 / 校准均值', 'Factor / Calibrated Edge')}</th>
                </tr>
              </thead>
              <tbody>
                {candidates.length > 0 ? (
                  candidates.map((c) => (
                    <tr key={c.id || `${c.route_key}-${c.detected_at_ms}`}>
                      <td className="mono muted">{fmtTime(c.detected_at_ms)}</td>
                      <td>{c.summary || c.route_key}</td>
                      <td className="amount mono">
                        {c.raw_spread_bps != null ? `${fmtNum(c.raw_spread_bps, 2)} bps` : '—'} /{' '}
                        {c.estimated_cost_bps != null ? `${fmtNum(c.estimated_cost_bps, 2)} bps` : '—'}
                      </td>
                      <td className="amount mono">
                        {bpsToPctText(c.edge_estimate?.mean_net_bps ?? c.factor_score_bps)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('等待候选差价信号...', 'Waiting for candidate signals...')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'config' ? (
        <div className="strategy-exec-overview">
          <div className="panel">
            <div className="panel-body grid-3">
              <div>
                <span className="muted">{t('分配资金上限', 'Allocated Capital')}</span>
                <div className="mono">${item.allocated_capital_usd ?? '—'}</div>
              </div>
              <div>
                <span className="muted">{t('单笔下单金额', 'Order Notional')}</span>
                <div className="mono">${item.order_notional_usd ?? '—'}</div>
              </div>
              <div>
                <span className="muted">{t('最低净差价门槛 / 目标杠杆', 'Min Spread / Leverage')}</span>
                <div className="mono">
                  {item.min_net_spread_bps ?? '—'} bps · {item.target_leverage ?? '—'}x
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {t('归属交易所成交明细', 'Attributed Venue Fills')} ({scopedTrades.length})
              </h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('时间', 'Time')}</th>
                    <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                    <th>{t('方向 / 角色', 'Side / Role')}</th>
                    <th className="amount">{t('均价 / 数量', 'Price / Qty')}</th>
                    <th className="amount">{t('手续费 / 盈亏', 'Fee / PnL')}</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedTrades.length > 0 ? (
                    scopedTrades.slice(0, 40).map((tr) => (
                      <tr key={`${tr.exchange}-${tr.trade_id}`}>
                        <td className="mono muted">{fmtDateTime(tr.timestamp_ms)}</td>
                        <td className="mono">
                          {tr.exchange.toUpperCase()} · {tr.symbol}
                        </td>
                        <td className="mono">
                          {tr.side.toUpperCase()}
                          {tr.role ? <span className="tag" style={{ marginLeft: 6 }}>{tr.role}</span> : null}
                        </td>
                        <td className="amount mono">
                          ${fmtNum(tr.price, 4)} · {trimQuantityZeros(tr.qty)}
                        </td>
                        <td className="amount mono">
                          <div>
                            {tr.fee != null ? `${fmtNum(tr.fee, 5)} ${tr.fee_asset || 'USD'}` : '—'}
                          </div>
                          {tr.realized_pnl_usd != null ? (
                            <div><PnlAmount value={tr.realized_pnl_usd} /></div>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="muted">
                        {t('暂无归属交易所成交明细', 'No attributed venue trade fills')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
