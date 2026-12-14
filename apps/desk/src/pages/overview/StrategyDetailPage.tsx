/**
 * 观测台单策略运行详情只读单页（`#strategy-detail`）：物理剔除一切启停与平仓写操作。
 */

import React, { useState } from 'react';
import { getArchetypeLabel, getStageLabel } from '@arb/web-core';
import { PnlAmount, RecordStatus, useI18n } from '@arb/web-core';
import type { DeskStatePayload, InstanceLiveMonitorView, StrategyArchetype } from '../../types/deskDomain';
import { hedgeTotals, reconcileLivePositions, resolveStrategyStatusPresentation } from '@arb/web-core';
import { bpsToPctText, fmtDateTime, fmtNum, fmtTime } from '@arb/web-core';

export default function StrategyDetailPage({
  instanceId,
  state,
  onBack,
  onOpenGuide,
}: {
  instanceId: string;
  state: DeskStatePayload | null;
  onBack: () => void;
  onOpenGuide: (archetype: string) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [tab, setTab] = useState<'positions' | 'executions' | 'candidates' | 'config'>('positions');

  const item: InstanceLiveMonitorView =
    state?.live_strategies?.find((s) => s.instance_id === instanceId) || {
      instance_id: instanceId,
      name: instanceId,
      enabled: false,
    };

  const archKey = (item.archetype || 'spatial_taker_taker') as StrategyArchetype;
  const st = resolveStrategyStatusPresentation(item, state ?? undefined, isEn);

  const myHedges = (state?.positions ?? []).filter(
    (p) => p.status === 'open' && (!p.opening_strategy_ids?.length || p.opening_strategy_ids.includes(instanceId))
  );
  const reconciled = reconcileLivePositions(myHedges, state?.wallets, state?.exchange_ledger, isEn);
  const executions = item.recent_executions ?? [];
  const candidates = item.recent_candidates ?? [];

  return (
    <section id="strategy-detail" className="strategy-detail">
      <div className="detail-heading">
        <button id="strategy-back" type="button" className="btn btn-xs" onClick={onBack}>
          ← {t('返回列表', 'Back')}
        </button>
        <h2>{item.name}</h2>
        <span className="tag tag-cyan mono">{instanceId}</span>
        <span className="muted mono">{item.assigned_node_id || '—'}</span>
        <button type="button" className="btn btn-xs btn-tinted" onClick={() => onOpenGuide(archKey)}>
          {t('策略说明', 'Strategy Guide')}
        </button>
      </div>

      <div
        id="strategy-state-strip"
        className={`alert-banner tone-${st.tone}`}
        role="status"
      >
        <div>
          <strong>{st.label}</strong>
          <span style={{ marginLeft: 8 }}>{st.reason}</span>
          {st.globalRestrictions ? (
            <span className="tag tag-warning" style={{ marginLeft: 8 }}>
              {st.globalRestrictions}
            </span>
          ) : null}
        </div>
        <span className="muted">{getArchetypeLabel(archKey, isEn)} · {getStageLabel(item.stage ?? '', isEn)}</span>
      </div>

      <div className="segmented" role="tablist">
        {(
          [
            ['positions', `${t('关联对冲持仓', 'Open Hedges')} (${reconciled.groups.length})`],
            ['executions', `${t('最近成交与回滚', 'Executions')} (${executions.length})`],
            ['candidates', `${t('候选差价信号', 'Candidate Signals')} (${candidates.length})`],
            ['config', t('只读参数概要', 'Parameters')],
          ] as const
        ).map(([k, labelTxt]) => (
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

      {tab === 'positions' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('币对 / 多空路径', 'Pair / Venues')}</th>
                  <th>{t('双腿名义价值 / 保证金 / 净敞口', 'Gross / Margin / Net Qty')}</th>
                  <th>{t('浮动净盈亏', 'Unrealized PnL')}</th>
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
                          {totals.gross} · {t('保证金', 'Margin')} {totals.margin} · {t('净敞口', 'Net')}{' '}
                          {totals.net ?? '—'}
                        </td>
                        <td className="mono"><PnlAmount value={grp.position.net_pnl_usd} /></td>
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

      {tab === 'executions' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('状态', 'Status')}</th>
                  <th>{t('双腿执行摘要', 'Summary')}</th>
                  <th>{t('净盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {executions.length > 0 ? (
                  executions.map((ex) => {
                    const legsText =
                      ex.leg_results && ex.leg_results.length > 0
                        ? ex.leg_results
                            .map(
                              (l) =>
                                `${l.exchange.toUpperCase()} ${l.side.toUpperCase()} @ ${fmtNum(l.avg_fill_price, 4)} (${l.latency_us}µs)`
                            )
                            .join(' · ')
                        : null;
                    return (
                      <tr key={ex.execution_id}>
                        <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                        <td>
                          <RecordStatus value={ex.status} />
                        </td>
                        <td>{ex.summary || legsText || ex.strategy}</td>
                        <td className="mono"><PnlAmount value={ex.realized_pnl_usd} /></td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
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
                  <th>{t('扣费后净差价', 'Net Edge')}</th>
                </tr>
              </thead>
              <tbody>
                {candidates.length > 0 ? (
                  candidates.map((c) => (
                    <tr key={c.id || `${c.route_key}-${c.detected_at_ms}`}>
                      <td className="mono muted">{fmtTime(c.detected_at_ms)}</td>
                      <td>{c.summary || c.route_key}</td>
                      <td className="mono">{bpsToPctText(c.net_edge_bps)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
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
              <span className="muted">{t('最低净差价门槛', 'Min Net Spread')}</span>
              <div className="mono">{item.min_net_spread_bps ?? '—'} bps</div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
