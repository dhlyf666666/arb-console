/**
 * 实盘策略运行监控单页（`adm-live-monitor`）：
 * 对齐 `/api/admin/instances/:id/toggle`、`/api/admin/positions/:id/close`、`/api/admin/positions/close-all` 与 `/api/admin/positions/settle-funding`。
 */

import React, { useState } from 'react';
import {
  RecordStatus,
  PnlAmount,
  LiveBoard,
  fmtDateTime,
  fmtNum,
  getStageLabel,
  hedgeTotals,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload, InstanceLiveMonitorView } from '../../types/domain';

export interface LiveMonitorPageProps {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onOpenStrategyDetail: (instanceId: string) => void;
}

export default function LiveMonitorPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onOpenStrategyDetail,
}: LiveMonitorPageProps): React.ReactElement {
  const { isEn, t } = useI18n();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const isBusy = busyKey !== null;

  const handleSettleFunding = async () => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认触发全市场资金费结算同步', 'Confirm Settling Funding'),
      message: t(
        '将立即按最新资金费率快照同步结算所有在途对冲持仓的累计资金费。是否继续？',
        'Settle accrued funding across all open hedged positions now?'
      ),
      confirmLabel: t('确认结算', 'Settle Funding'),
      danger: false,
    });
    if (!ok) return;

    setBusyKey('settle-funding');
    try {
      await adminApiFetch(apiConfig, '/api/admin/positions/settle-funding', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已触发全市场资金费结算同步', 'Funding settlement triggered'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCloseSinglePosition = async (posId: string, symbol?: string) => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认平仓对冲组合', 'Confirm Closing Hedged Position'),
      subject: {
        label: t('目标对冲组合', 'Target Position'),
        value: symbol ? `${symbol} (${posId})` : posId,
      },
      message: t(
        '将向双腿交易所发送对冲平仓委托（市价 / IOC 减仓）。确定立即平仓该组合吗？',
        'Reduce-only / IOC close orders will be dispatched for both legs of this position. Proceed?'
      ),
      consequence: t(
        '实盘平仓将立即锁定当前未实现盈亏并支付双腿平仓手续费。',
        'Closing realizes current floating PnL and incurs venue execution fees.'
      ),
      confirmLabel: t('确认立即平仓', 'Close Position'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey(`close:${posId}`);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/positions/${encodeURIComponent(posId)}/close`,
        {
          method: 'POST',
          body: '{}',
        }
      );
      onToast(t(`已发送组合 ${posId} 平仓指令`, `Close order sent for ${posId}`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCloseAllPositions = async (groupCount: number) => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认一键平仓全部在途对冲组合', 'Confirm Close All Hedged Positions'),
      subject: {
        label: t('影响范围', 'Blast Radius'),
        value: `${groupCount} ${t('组在途对冲持仓', 'Open Hedged Positions')}`,
      },
      message: t(
        '将立即向全网所有在途双腿对冲持仓下发批量平仓指令。确定执行全量清仓吗？',
        'Batch close orders will be dispatched across all open hedged positions immediately. Proceed?'
      ),
      consequence: t(
        '高危不可逆操作：全量平仓可能在大额仓位上产生冲击滑点与 Taker 手续费，请确认非误触。',
        'Irreversible live action: batch unwinding all open legs may incur market impact and taker fees.'
      ),
      confirmLabel: t('确认平仓全部组合', 'Close All Hedges'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey('close-all');
    try {
      await adminApiFetch(apiConfig, '/api/admin/positions/close-all', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已发送全量对冲持仓一键平仓指令', 'Close-all positions dispatched'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickToggle = async (item: InstanceLiveMonitorView) => {
    if (isBusy) return;
    const nextEnabled = !item.enabled;
    const ok = await onRequestConfirm({
      title: nextEnabled
        ? t(`确认启动策略 ${item.name}`, `Confirm Starting Strategy ${item.name}`)
        : t(`确认停用策略 ${item.name}`, `Confirm Stopping Strategy ${item.name}`),
      subject: {
        label: t('策略实例与阶段', 'Strategy & Stage'),
        value: `${item.name} (${item.instance_id}) · ${getStageLabel(item.stage ?? '', isEn)}`,
      },
      message: nextEnabled
        ? t(
            '启动后该策略将立即参与实时盘口扫描并按所在阶段授权下发委托。确定继续吗？',
            'Starting resumes real-time signal evaluation and order dispatch for this strategy. Proceed?'
          )
        : t(
            '停用后将阻断后续新开仓，但不会自动平掉当前在途持仓。确定停用吗？',
            'Stopping halts new order entries without automatically closing existing open positions. Proceed?'
          ),
      confirmLabel: nextEnabled ? t('确认启用', 'Start') : t('确认停用', 'Stop'),
      danger: nextEnabled && (item.stage === 'canary_live' || item.stage === 'production_live'),
    });
    if (!ok) return;

    setBusyKey(`toggle:${item.instance_id}`);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(item.instance_id)}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({
            enabled: nextEnabled,
            auto_close_positions: false,
            auto_sell_spot: false,
          }),
        }
      );
      onToast(
        nextEnabled
          ? t(`已启用策略 ${item.name}`, `Enabled ${item.name}`)
          : t(`已停用策略 ${item.name}`, `Stopped ${item.name}`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <LiveBoard
      prefix="adm"
      state={state}
      onOpenStrategyDetail={onOpenStrategyDetail}
      toolbar={reconciled => (
        <div className="row-actions">
          <button type="button" className="btn btn-xs" disabled={isBusy} onClick={handleSettleFunding}>
            {t('同步资金费结算', 'Settle Funding')}
          </button>
          <button
            type="button"
            className="btn btn-xs btn-danger"
            disabled={isBusy || reconciled.groups.length === 0}
            onClick={() => handleCloseAllPositions(reconciled.groups.length)}
          >
            {t('一键平仓全部组合', 'Close All Hedges')}
          </button>
        </div>
      )}
      actions={item => (
        <>
          <button type="button" className="btn btn-xs btn-tinted" onClick={() => onOpenStrategyDetail(item.instance_id)}>
            {t('策略详情', 'Details')}
          </button>
          <button
            type="button"
            disabled={isBusy}
            className={item.enabled ? 'btn btn-xs btn-warning' : 'btn btn-xs tag-positive'}
            onClick={() => handleQuickToggle(item)}
          >
            {busyKey === `toggle:${item.instance_id}`
              ? t('处理中...', 'Working...')
              : item.enabled
                ? t('停用', 'Stop')
                : t('启用', 'Start')}
          </button>
        </>
      )}
      positions={reconciled => (
        <div className="table-wrap">
          <table className="position-list">
            <thead>
              <tr>
                <th>{t('币对 / 建仓路径', 'Pair / Venues')}</th>
                <th>{t('多头腿 (实际/目标)', 'Long Leg')}</th>
                <th>{t('空头腿 (实际/目标)', 'Short Leg')}</th>
                <th>{t('双腿总名义 / 保证金 / 净币差', 'Gross / Margin / Net Qty')}</th>
                <th className="amount">{t('浮动净盈亏', 'Net PnL')}</th>
                <th className="amount">{t('账本核对 / 操作', 'Verification / Action')}</th>
              </tr>
            </thead>
            <tbody>
              {reconciled.groups.map((grp) => {
                const totals = hedgeTotals(grp.legs);
                return (
                  <tr key={grp.position.id}>
                    <td>
                      <strong>{grp.position.symbol}</strong>
                      <div className="muted mono" style={{ fontSize: 'var(--text-caption-1)' }}>
                        {grp.legs[0].exchange.toUpperCase()} ({grp.legs[0].instrument}) →{' '}
                        {grp.legs[1].exchange.toUpperCase()} (perp)
                      </div>
                    </td>
                    <td data-label={t('多头腿 (实际/目标)', 'Long Leg')} className="mono">
                      {grp.legs[0].actualQty ?? '—'} / {grp.legs[0].expectedQty}
                    </td>
                    <td data-label={t('空头腿 (实际/目标)', 'Short Leg')} className="mono">
                      {grp.legs[1].actualQty ?? '—'} / {grp.legs[1].expectedQty}
                    </td>
                    <td data-label={t('双腿总名义 / 保证金 / 净币差', 'Gross / Margin / Net Qty')} className="mono">
                      {totals.gross} · {totals.margin} · {totals.net ?? '—'}
                    </td>
                    <td data-label={t('浮动净盈亏', 'Net PnL')} className="amount mono">
                      <PnlAmount value={grp.position.net_pnl_usd} />
                    </td>
                    <td>
                      <div className="row-actions">
                        <span className={`tag tag-${grp.groupCheck[0]}`}>{grp.groupCheck[1]}</span>
                        <button
                          id={`btn-close-pos-${grp.position.id}`}
                          type="button"
                          className="btn btn-xs btn-danger"
                          disabled={isBusy}
                          onClick={() =>
                            handleCloseSinglePosition(grp.position.id, grp.position.symbol)
                          }
                        >
                          {busyKey === `close:${grp.position.id}`
                            ? t('平仓中...', 'Closing...')
                            : t('平仓', 'Close')}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {reconciled.groups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    {t('当前无在途双腿对冲组合', 'No open hedged positions')}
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
                <th>{t('时间', 'Time')}</th>
                <th>{t('策略', 'Strategy')}</th>
                <th>{t('执行结果', 'Outcome')}</th>
                <th>{t('双腿摘要', 'Execution Summary')}</th>
                <th className="amount">{t('实现净利', 'Realized PnL')}</th>
              </tr>
            </thead>
            <tbody>
              {executions.map((ex) => {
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
                    <td>{ex.execution_instance_id || ex.strategy}</td>
                    <td>
                      <RecordStatus value={ex.status} />
                      {ex.total_latency_us != null ? (
                        <span className="mono muted" style={{ marginLeft: 6, fontSize: 'var(--text-caption-2)' }}>
                          {ex.total_latency_us}µs
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <div>{ex.summary || legsText || '—'}</div>
                      {ex.summary && legsText ? (
                        <div className="mono muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                          {legsText}
                        </div>
                      ) : null}
                    </td>
                    <td className="mono amount"><PnlAmount value={ex.realized_pnl_usd} /></td>
                  </tr>
                );
              })}
              {executions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    {t('暂无双腿成交流水', 'No recent execution rows')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    />
  );
}
