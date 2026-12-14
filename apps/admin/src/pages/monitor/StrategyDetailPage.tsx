/**
 * 单策略实例深度管控详情页（`adm-strategy-detail`）：
 * 对齐 `GET /api/admin/instances/:id/runtime`（`strategy_ledger`）及 `/toggle`、`/pause-new-orders`、`/close-positions`、`/sell-spot`。
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  RecordStatus,
  bpsToPctText,
  fmtDateTime,
  fmtNum,
  PnlAmount,
  getArchetypeLabel,
  getStageLabel,
  resolveStrategyStatusPresentation,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import { sameLedgerPosition } from './LedgerPositions';
import type {
  DashboardStatePayload,
  DeskPublicOrder,
  DeskPublicPosition,
  DeskPublicTrade,
  ExchangeId,
  HedgedPosition,
  InstanceLiveMonitorView,
  StrategyArchetype,
  StrategyInstance,
} from '../../types/domain';

export interface StrategyDetailPageProps {
  instanceId: string;
  ledgerPosition?: DeskPublicPosition;
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onBack: () => void;
  onOpenGuide: (archetype: string) => void;
}

interface StrategyScopedSpotBalance {
  exchange: ExchangeId;
  asset: string;
  amount?: string | number;
  quantity?: string | number;
  estimated_usd?: string | number;
}

interface StrategyLedgerView {
  open_hedged_positions?: HedgedPosition[];
  open_perp_positions?: DeskPublicPosition[];
  spot_balances?: StrategyScopedSpotBalance[];
  order_history?: DeskPublicOrder[];
  trade_history?: DeskPublicTrade[];
}

interface StrategyRuntimeDetailResponse {
  ok: boolean;
  instance?: StrategyInstance;
  detail?: InstanceLiveMonitorView;
  strategy_ledger?: StrategyLedgerView;
}

export default function StrategyDetailPage({
  instanceId,
  ledgerPosition,
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onBack,
  onOpenGuide,
}: StrategyDetailPageProps): React.ReactElement {
  const { isEn, t } = useI18n();
  const [tab, setTab] = useState<'ledger' | 'executions' | 'candidates' | 'orders'>('ledger');
  const [runtimeSnap, setRuntimeSnap] = useState<StrategyRuntimeDetailResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const loadRuntime = useCallback(async () => {
    try {
      const res = await adminApiFetch<StrategyRuntimeDetailResponse>(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/runtime`
      );
      setRuntimeSnap(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, instanceId, onToast]);

  useEffect(() => {
    void loadRuntime();
  }, [loadRuntime]);

  const liveItem: InstanceLiveMonitorView =
    runtimeSnap?.detail ||
    state?.live_strategies?.find((s) => s.instance_id === instanceId) || {
      instance_id: instanceId,
      name: runtimeSnap?.instance?.name || instanceId,
      archetype: runtimeSnap?.instance?.archetype,
      stage: runtimeSnap?.instance?.stage,
      enabled: runtimeSnap?.instance?.enabled ?? false,
      pause_new_orders: runtimeSnap?.instance?.pause_new_orders ?? false,
    };

  const archKey = (liveItem.archetype || 'spatial_taker_taker') as StrategyArchetype;
  const statusInfo = resolveStrategyStatusPresentation(liveItem, state ?? undefined, isEn);

  const handleToggleEnabled = async () => {
    const nextEnabled = !liveItem.enabled;
    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/toggle`,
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
          ? t('策略实例已启动运行', 'Strategy started')
          : t('策略已停用，本次操作未发起平仓', 'Strategy stopped. No close request was sent.')
      );
      onRefresh();
      await loadRuntime();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePauseNewOrders = async () => {
    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/pause-new-orders`,
        {
          method: 'POST',
          body: JSON.stringify({ pause_new_orders: !liveItem.pause_new_orders }),
        }
      );
      onToast(
        liveItem.pause_new_orders
          ? t('已恢复该策略开立新单', 'Resumed new order entries')
          : t('已切换为只平不开收敛模式', 'Switched to close-only draining mode')
      );
      onRefresh();
      await loadRuntime();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleClosePositions = async (opts?: {
    exchange?: ExchangeId | null;
    symbol?: string | null;
    hedged_position_id?: string | null;
    also_stop_strategy?: boolean;
  }) => {
    const scopeText =
      opts?.exchange && opts?.symbol
        ? `${opts.exchange.toUpperCase()} · ${opts.symbol}`
        : `${liveItem.name} (${instanceId})`;
    const ok = await onRequestConfirm({
      title: t('确认平掉策略关联永续实仓', 'Confirm Closing Strategy Perpetual Positions'),
      subject: {
        label: t('平仓目标范围', 'Target Scope'),
        value: scopeText,
      },
      message: t(
        '将暂停该策略的新单并请求平仓。指令按策略范围执行，可能涉及对冲两腿，无法限定单个账户、方向或数量。',
        'This pauses new orders and requests a strategy unwind. Both legs may be affected. The request cannot target one account, side or quantity.'
      ),
      consequence: t(
        '注意：若仅平掉永续腿而未同步处理对应现货多头库存，将产生单边方向性敞口，请视需要配合「卖出现货库存」。',
        'Closing perpetual hedges without selling paired spot inventory leaves directional spot exposure.'
      ),
      confirmLabel: t('确认平掉永续实仓', 'Close Strategy Perps'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const { close_report: report } = await adminApiFetch<{
        close_report?: { delegated_to_worker: boolean; target_worker_node_id?: string | null; total_closed: number; errors: string[] };
      }>(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/close-positions`,
        {
          method: 'POST',
          body: JSON.stringify({
            exchange: opts?.exchange ?? null,
            symbol: opts?.symbol ?? null,
            hedged_position_id: opts?.hedged_position_id ?? null,
            also_stop_strategy: Boolean(opts?.also_stop_strategy),
          }),
        }
      );
      // 接收指令、节点执行和交易所持仓归零是三个独立状态。
      if (!report || report.errors?.length) {
        onToast(t('平仓结果未确认，请核对交易所账本', 'Close unconfirmed. Check the exchange ledger.'), true);
      } else if (report.delegated_to_worker) {
        const message = report.target_worker_node_id
          ? t('已下发平仓指令，成交待交易所账本确认', 'Close requested. Verify fills in the ledger.')
          : t('平仓指令等待执行节点接收，请勿重复提交', 'Close queued for a worker. Do not resubmit.');
        onToast(message);
      } else if (report.total_closed > 0) {
        onToast(t('策略已处理平仓请求，请核对交易所账本', 'Request processed. Verify the exchange ledger.'));
      } else {
        onToast(t('未确认任何仓位平仓，请核对交易所账本', 'No closures confirmed. Check the ledger.'), true);
      }
      onRefresh();
      await loadRuntime();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleSellSpot = async (opts?: {
    exchange?: ExchangeId | null;
    asset?: string | null;
    also_stop_strategy?: boolean;
  }) => {
    const scopeText =
      opts?.exchange && opts?.asset
        ? `${opts.exchange.toUpperCase()} · ${opts.asset}`
        : `${liveItem.name} (${instanceId})`;
    const ok = await onRequestConfirm({
      title: t('确认变现卖出现货库存', 'Confirm Liquidating Spot Inventory'),
      subject: {
        label: t('变现目标范围', 'Target Scope'),
        value: scopeText,
      },
      message: t(
        '将立即以市价 / IOC 卖出目标非稳定币现货库存回收 USDT/USDC。确定执行吗？',
        'Market / IOC sell orders will liquidate the scoped base-asset spot inventory into quote currency. Proceed?'
      ),
      consequence: t(
        '高危实盘操作：市价变现将产生盘口冲击与 Taker 费率；若关联永续空单仍在途，卖出现货将留下裸空敞口。',
        'Market liquidation incurs taker fees and leaves unhedged short exposure if paired perp shorts remain open.'
      ),
      confirmLabel: t('确认卖出现货库存', 'Liquidate Spot'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/sell-spot`,
        {
          method: 'POST',
          body: JSON.stringify({
            exchange: opts?.exchange ?? null,
            asset: opts?.asset ?? null,
            also_stop_strategy: Boolean(opts?.also_stop_strategy),
          }),
        }
      );
      onToast(t('已执行关联现货库存变现卖出', 'Spot inventory liquidation triggered'));
      onRefresh();
      await loadRuntime();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const ledger = runtimeSnap?.strategy_ledger;
  const openPerps = ledger?.open_perp_positions ?? [];
  const spotBalances = ledger?.spot_balances ?? [];
  const orders = ledger?.order_history ?? [];
  const trades = ledger?.trade_history ?? [];

  return (
    <section id="adm-strategy-detail" className="strategy-detail">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="detail-heading">
          <button type="button" className="btn btn-xs" onClick={onBack}>
            ← {ledgerPosition ? t('返回交易所账本', 'Back to ledger') : t('返回列表', 'Back')}
          </button>
          <h2 style={{ margin: 0, fontSize: 'var(--text-title-3)' }}>{liveItem.name}</h2>
          <span className="tag tag-cyan mono">{instanceId}</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-xs" onClick={() => onOpenGuide(archKey)}>
            {t('策略说明', 'Strategy Guide')}
          </button>
          <button
            id="btn-detail-toggle"
            type="button"
            className={`btn btn-xs ${liveItem.enabled ? '' : 'btn-primary'}`}
            disabled={busy}
            onClick={handleToggleEnabled}
          >
            {liveItem.enabled ? t('仅停用策略', 'Stop Only') : t('启用策略', 'Start Strategy')}
          </button>
          <button
            type="button"
            className="btn btn-xs btn-tinted"
            disabled={busy}
            onClick={handleTogglePauseNewOrders}
          >
            {liveItem.pause_new_orders
              ? t('恢复开新单', 'Resume New Orders')
              : t('暂停开新单 (仅平仓)', 'Pause New Orders')}
          </button>
          <button
            type="button"
            className="btn btn-xs btn-danger"
            disabled={busy}
            onClick={() => handleClosePositions({ also_stop_strategy: false })}
          >
            {t('平掉该策略实仓', 'Close Strategy Perps')}
          </button>
          <button
            type="button"
            className="btn btn-xs btn-danger"
            disabled={busy}
            onClick={() => handleSellSpot({ also_stop_strategy: false })}
          >
            {t('卖出现货库存', 'Liquidate Spot')}
          </button>
        </div>
      </div>

      <div className={`alert-banner tone-${statusInfo.tone}`}>
        <div>
          <strong>{statusInfo.label}</strong> · {statusInfo.reason}
          {statusInfo.globalRestrictions ? ` (${statusInfo.globalRestrictions})` : ''}
        </div>
        <span className="mono">
          {getArchetypeLabel(archKey, isEn)} · {getStageLabel(String(liveItem.stage || ''), isEn)}
        </span>
      </div>

      <div className="segmented" role="tablist">
        {(
          [
            ['ledger', `${t('关联实仓与现货', 'Positions & Spot')} (${openPerps.length + spotBalances.length})`],
            ['executions', t('该策略成交回报', 'Executions')],
            ['candidates', t('实时候选差价信号', 'Candidate Signals')],
            ['orders', `${t('委托与交易所流水', 'Orders & Fills')} (${orders.length + trades.length})`],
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

      {tab === 'ledger' ? (
        <div className="grid-2">
          <StrategyPerps
            positions={openPerps}
            source={ledgerPosition}
            loaded={!!ledger}
            busy={busy}
            onClose={handleClosePositions}
          />

          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">{t('关联账户非稳定币现货库存', 'Scoped Base Spot Inventory')}</h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('交易所 / 币种', 'Exchange / Asset')}</th>
                    <th>{t('持仓数量', 'Balance')}</th>
                    <th>{t('估值 / 操作', 'Est. USD / Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {spotBalances.length > 0 ? (
                    spotBalances.map((b) => (
                      <tr key={`${b.exchange}-${b.asset}`}>
                        <td className="mono">
                          {b.exchange.toUpperCase()} · {b.asset}
                        </td>
                        <td className="mono">{b.amount ?? b.quantity ?? '0'}</td>
                        <td className="mono">
                          ${fmtNum(b.estimated_usd ?? 0, 2)}{' '}
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busy}
                            onClick={() => handleSellSpot({ exchange: b.exchange, asset: b.asset })}
                          >
                            {t('卖出', 'Sell')}
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="muted">
                        {t('无非稳定币现货尾仓', 'No base-asset spot inventory')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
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
                  <th>{t('执行摘要', 'Summary')}</th>
                  <th>{t('净盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {(liveItem.recent_executions ?? []).length > 0 ? (
                  (liveItem.recent_executions ?? []).map((ex) => {
                    const legsSummary =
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
                        <td>{ex.summary || legsSummary || ex.strategy}</td>
                        <td className="mono"><PnlAmount value={ex.realized_pnl_usd} /></td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('该策略暂无近期成交记录', 'No executions recorded for this instance')}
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
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('路径', 'Route')}</th>
                  <th>{t('扣费净差价', 'Net Edge')}</th>
                </tr>
              </thead>
              <tbody>
                {(liveItem.recent_candidates ?? []).length > 0 ? (
                  (liveItem.recent_candidates ?? []).map((cand) => (
                    <tr key={cand.id || `${cand.route_key}-${cand.detected_at_ms}`}>
                      <td className="mono muted">{fmtDateTime(cand.detected_at_ms)}</td>
                      <td>{cand.summary || cand.route_key}</td>
                      <td className="mono">{bpsToPctText(cand.net_edge_bps)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
                      {t('等待实时差价候选信号...', 'Waiting for live candidate spreads...')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'orders' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Updated')}</th>
                  <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                  <th>{t('方向 / 状态', 'Side / Status')}</th>
                  <th>{t('均价 / 数量', 'Price / Qty')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.length > 0 ? (
                  orders.slice(0, 40).map((o) => (
                    <tr key={`${o.exchange}-${o.order_id || `${o.symbol}-${o.updated_at_ms}`}`}>
                      <td className="mono muted">{fmtDateTime(o.updated_at_ms)}</td>
                      <td className="mono">
                        {o.exchange.toUpperCase()} · {o.symbol}
                      </td>
                      <td className="mono">
                        {o.side.toUpperCase()} · <span className="tag">{o.status}</span>
                      </td>
                      <td className="mono">
                        ${fmtNum(o.avg_fill_price ?? o.price, 4)} · {o.executed_qty}/{o.orig_qty}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无近期交易所委托记录', 'No recent venue orders')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** 账本跳转后将同一账户、合约和方向的实仓置顶，明确实际平仓指令的范围。 */
function StrategyPerps({ positions, source, loaded, busy, onClose }: {
  positions: DeskPublicPosition[];
  source?: DeskPublicPosition;
  loaded: boolean;
  busy: boolean;
  onClose: (scope: Pick<DeskPublicPosition, 'exchange' | 'symbol'>) => void;
}) {
  const { t } = useI18n();
  const match = source && positions.find((row) => sameLedgerPosition(row, source));
  const rows = match ? [match, ...positions.filter((row) => row !== match)] : positions;
  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{t('关联交易所永续实仓', 'Scoped Perpetual Positions')}</h3>
        {source && loaded && !match && (
          <span className="tag tag-warning">
            {t('当前策略范围内未找到原仓位', 'Original position not found in scope')} · {source.account_id} · {source.symbol} {source.direction}
          </span>
        )}
        {source && match && (
          <span className="muted">{t(
            '高亮仅用于定位。平仓按策略和市场执行，无法限定账户或方向。',
            'Highlight locates the row. Close applies to the strategy and market across accounts and sides.'
          )}</span>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('交易所 / 币对', 'Exchange / Pair')}</th>
              <th>{t('方向 / 数量', 'Side / Qty')}</th>
              <th>{t('未实现盈亏 / 操作', 'uPnL / Action')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((p) => (
                <tr
                  key={p.uid || [p.account_id, p.exchange, p.symbol, p.direction].join('-')}
                  data-ledger-match={p === match || undefined}
                >
                  <td className="mono">
                    {p.exchange.toUpperCase()} · {p.symbol}
                    <div className="muted">{p.account_id}</div>
                  </td>
                  <td className="mono">
                    {p.direction} · {p.quantity}
                  </td>
                  <td className="mono">
                    <PnlAmount value={p.unrealized_pnl_usd} />{' '}
                    <button
                      type="button"
                      className="btn btn-xs btn-danger"
                      disabled={busy}
                      onClick={() =>
                        onClose({ exchange: p.exchange, symbol: p.symbol })
                      }
                    >
                      {t('平仓', 'Close')}
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="muted">
                  {t('当前无关联永续实仓', 'No open perpetual positions')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
