/**
 * 观察端实盘持仓与交易记录只读看板（`desk-live-monitor`）：
 * 完整展示 `HedgedPosition`（`base_qty`, `notional_usd`, `net_pnl_usd`, `current_apr_pct`, `distance_to_liq_pct`）双腿对账详情。
 */

import React from 'react';
import {
  RecordStatus,
  PnlAmount,
  LiveBoard,
  fmtDateTime,
  fmtNum,
  hedgeTotals,
  trimQuantityZeros,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function LiveMonitorPage({
  state,
  onOpenStrategyDetail,
}: {
  state: DeskStatePayload | null;
  onOpenStrategyDetail: (instanceId: string) => void;
}): React.ReactElement {
  const { t } = useI18n();

  return (
    <LiveBoard
      prefix="desk"
      state={state}
      onOpenStrategyDetail={onOpenStrategyDetail}
      actions={item => (
        <button type="button" className="btn btn-xs btn-tinted" onClick={() => onOpenStrategyDetail(item.instance_id)}>
          {t('查看只读详情', 'Inspect Detail')}
        </button>
      )}
      positions={reconciled => (
        <div className="table-wrap">
          <table className="position-list">
            <thead>
              <tr>
                <th>{t('币对 / 多空路径', 'Pair / Route')}</th>
                <th>{t('基础数量 / 名义价值 / 保证金 / 净敞口', 'Qty / Gross / Margin / Net')}</th>
                <th className="amount">{t('浮动净盈亏 / APR', 'Unrealized PnL / APR')}</th>
                <th className="amount">{t('账本核对', 'Verification')}</th>
              </tr>
            </thead>
            <tbody id="desk-live-positions-tbody">
              {reconciled.groups.map((grp) => {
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
                    <td data-label={t('基础数量 / 名义价值 / 保证金 / 净敞口', 'Qty / Gross / Margin / Net')} className="mono">
                      {trimQuantityZeros(grp.position.base_qty)} · {totals.gross} ·{' '}
                      {t('保证金', 'Margin')} {totals.margin} · {t('净敞口', 'Net')}{' '}
                      {totals.net ?? '—'}
                    </td>
                    <td data-label={t('浮动净盈亏 / APR', 'Unrealized PnL / APR')} className="amount mono">
                      <PnlAmount value={grp.position.net_pnl_usd} />
                      {grp.position.current_apr_pct != null
                        ? ` (${fmtNum(grp.position.current_apr_pct, 2)}%)`
                        : ''}
                    </td>
                    <td>
                      <span className={`tag tag-${grp.groupCheck[0]}`}>{grp.groupCheck[1]}</span>
                    </td>
                  </tr>
                );
              })}
              {reconciled.unmatched.length > 0 ? (
                <tr>
                  <td colSpan={4} className="warn-text">
                    {t(`未关联实仓 · ${reconciled.unmatched.length} 笔`, `Unmatched venue legs · ${reconciled.unmatched.length}`)}
                  </td>
                </tr>
              ) : null}
              {reconciled.groups.length === 0 && reconciled.unmatched.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('当前暂无在途对冲组合', 'No open hedged positions')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
      executions={executions => (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('成交时间', 'Time')}</th>
                <th>{t('结果', 'Outcome')}</th>
                <th>{t('摘要', 'Summary')}</th>
                <th className="amount">{t('净盈亏', 'Realized PnL')}</th>
              </tr>
            </thead>
            <tbody>
              {executions.map((ex) => (
                <tr key={ex.execution_id}>
                  <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                  <td>
                    <RecordStatus value={ex.status} />
                  </td>
                  <td>{ex.summary || ex.strategy}</td>
                  <td className="mono amount"><PnlAmount value={ex.realized_pnl_usd} /></td>
                </tr>
              ))}
              {!executions.length && (
                <tr><td className="muted" colSpan={4}>{t('暂无最近成交', 'No recent executions')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    />
  );
}
