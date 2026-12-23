/**
 * 单策略实例深度管控详情页（`adm-strategy-detail`）：
 * 对齐 `GET /api/admin/instances/:id/runtime`（`strategy_ledger`）及 `/toggle`、`/pause-new-orders`、`/close-positions`、`/sell-spot`。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RecordStatus,
  StrategyExecutionOverview,
  StrategyStatusHint,
  StrategyTitle,
  bpsToPctText,
  classifyExecutionKind,
  fmtDateTime,
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  PnlAmount,
  getArchetypeLabel,
  getStageLabel,
  parseStrictFiniteNumber,
  resolveStrategyInstrumentScope,
  resolveStrategyStatusPresentation,
  trimQuantityZeros,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  fmtKlineTf,
  KlinePineScriptModal,
  KlinePromoteLiveModal,
} from '../../components/modals/KlineTrialEditModal';
import { sameLedgerPosition } from './LedgerPositions';
import type {
  DashboardStatePayload,
  DeskPublicOrder,
  DeskPublicPosition,
  DeskPublicTrade,
  ExchangeId,
  ExecutionReport,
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
  usd_value?: string | number;
  is_quote_currency?: boolean;
}

interface StrategyPositionHistoryRow {
  kind?: string;
  exchange: ExchangeId;
  symbol: string;
  direction?: string;
  closed_qty?: string | number;
  notional_usd?: string | number;
  entry_price?: string | number;
  exit_price?: string | number;
  realized_pnl_usd?: string | number;
  funding_usd?: string | number;
  close_reason?: string;
  opened_at_ms?: number;
  closed_at_ms: number;
}

interface StrategyLedgerView {
  uses_spot?: boolean;
  uses_perp?: boolean;
  open_hedged_positions?: HedgedPosition[];
  open_perp_positions?: DeskPublicPosition[];
  position_history?: StrategyPositionHistoryRow[];
  spot_balances?: StrategyScopedSpotBalance[];
  order_history?: DeskPublicOrder[];
  trade_history?: DeskPublicTrade[];
  executions?: ExecutionReport[];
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
  const [runtimeSnap, setRuntimeSnap] = useState<StrategyRuntimeDetailResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [pineOpen, setPineOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);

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

  const liveRevision = `${state?.exchange_ledger?.last_synced_at_ms ?? 0}:${state?.stats?.trades_filled ?? 0}:${state?.stats?.trades_rolled_back ?? 0}:${state?.positions?.length ?? 0}`;
  const prevRevisionRef = useRef(liveRevision);
  useEffect(() => {
    if (!state || prevRevisionRef.current === liveRevision) return;
    prevRevisionRef.current = liveRevision;
    void loadRuntime();
  }, [liveRevision, loadRuntime, state]);

  const wsItem = state?.live_strategies?.find((s) => s.instance_id === instanceId);
  const liveItem: InstanceLiveMonitorView = useMemo(() => {
    const base =
      runtimeSnap?.detail ||
      wsItem || {
        instance_id: instanceId,
        name: runtimeSnap?.instance?.name || instanceId,
        archetype: runtimeSnap?.instance?.archetype,
        stage: runtimeSnap?.instance?.stage,
        enabled: runtimeSnap?.instance?.enabled ?? false,
        pause_new_orders: runtimeSnap?.instance?.pause_new_orders ?? false,
      };
    return wsItem ? { ...base, ...wsItem } : base;
  }, [instanceId, runtimeSnap?.detail, runtimeSnap?.instance, wsItem]);

  const archKey = (liveItem.archetype || 'spatial_taker_taker') as StrategyArchetype;
  const ledger = runtimeSnap?.strategy_ledger;
  const scope = resolveStrategyInstrumentScope(liveItem.archetype, {
    uses_spot: ledger?.uses_spot ?? liveItem.uses_spot,
    uses_perp: ledger?.uses_perp ?? liveItem.uses_perp,
  });
  const { usesSpot, usesPerp } = scope;
  const klineProfile = liveItem.kline_profile ?? runtimeSnap?.instance?.kline_profile ?? null;
  const isPaperMode = klineProfile?.execution_mode === 'paper' || liveItem.stage === 'shadow_paper';
  const statusInfo = resolveStrategyStatusPresentation(liveItem, state ?? undefined, isEn);

  const handleResetKlineBreaker = async () => {
    const ok = await onRequestConfirm({
      title: t('确认重置熔断/隔离并重新启用', 'Reset Breaker / Quarantine & Resume'),
      message: t(
        '请确认已完成交易所真实持仓核对，重置后策略将从下一根已闭合 K 线恢复运行。',
        'Ensure exchange positions are reconciled before resetting breaker or quarantine.'
      ),
      confirmLabel: t('确认重置并启用', 'Reset & Resume'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/kline-lab/trials/${encodeURIComponent(instanceId)}/toggle`,
        {
          method: 'POST',
          body: JSON.stringify({
            enabled: true,
            reset_circuit_breaker: true,
            clear_ambiguous_quarantine: true,
          }),
        }
      );
      onToast(t('已重置熔断/隔离并恢复运行', 'Breaker/quarantine reset and resumed'));
      onRefresh();
      await loadRuntime();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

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
    const alsoStop = Boolean(opts?.also_stop_strategy);
    const scopeText =
      opts?.exchange && opts?.symbol
        ? `${opts.exchange.toUpperCase()} · ${opts.symbol}`
        : `${liveItem.name} (${instanceId})`;
    const ok = await onRequestConfirm({
      title: alsoStop
        ? t('确认平仓并停止该策略', 'Confirm Close & Stop Strategy')
        : t('确认平掉策略关联永续实仓', 'Confirm Closing Strategy Perpetual Positions'),
      subject: {
        label: t('平仓目标范围', 'Target Scope'),
        value: scopeText,
      },
      message: alsoStop
        ? t(
            '系统将立即冻结新开仓、撤销关联挂单并强制平掉全部在途实仓（含单腿持仓），待交易所确认仓位与挂单归零后自动停用策略。',
            'Freezes new orders, cancels resting orders, force-closes all open positions (including single-leg positions), and stops the strategy only after the exchange confirms flat.'
          )
        : t(
            '将立即暂停新开仓、撤销关联挂单并强制平掉目标范围实仓（含单腿持仓），待交易所核验归零后返回确认。',
            'Pauses new orders, cancels resting orders, force-closes scoped positions (including single-leg positions), and waits for exchange flat verification.'
          ),
      consequence:
        usesSpot && usesPerp
          ? t(
              '注意：若仅平掉永续腿而未同步处理对应现货多头库存，将产生单边方向性敞口，请视需要配合「卖出现货库存」。',
              'Closing perpetual hedges without selling paired spot inventory leaves directional spot exposure.'
            )
          : t(
              '高危实盘操作：市价 / IOC 强平将产生盘口冲击与 Taker 费率，请确认目标范围无误。',
              'Market / IOC force-close incurs taker fees and book impact. Confirm target scope.'
            ),
      confirmLabel: alsoStop
        ? t('确认平仓并停用', 'Close & Stop Strategy')
        : t('确认平掉永续实仓', 'Close Strategy Perps'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      const { close_report: report } = await adminApiFetch<{
        close_report?: {
          delegated_to_worker: boolean;
          target_worker_node_id?: string | null;
          worker_ack_received?: boolean;
          verified_flat?: boolean;
          strategy_stopped?: boolean;
          remaining_open_positions?: number;
          remaining_open_orders?: number;
          canceled_orders_count?: number;
          total_closed: number;
          errors: string[];
        };
      }>(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/close-positions`,
        {
          method: 'POST',
          body: JSON.stringify({
            exchange: opts?.exchange ?? null,
            symbol: opts?.symbol ?? null,
            hedged_position_id: opts?.hedged_position_id ?? null,
            also_stop_strategy: alsoStop,
          }),
        }
      );
      // 仅在交易所权威核验持仓与挂单均已归零（verified_flat）后才提示操作成功。
      const firstErr = report?.errors?.find((e) => Boolean(e && e.trim()));
      const verifiedFlat = Boolean(report?.verified_flat);
      if (alsoStop) {
        if (verifiedFlat && report?.strategy_stopped) {
          onToast(
            t(
              '交易所已确认仓位与挂单清空，策略已安全停用',
              'Exchange confirmed flat (0 positions & orders). Strategy stopped.'
            )
          );
        } else {
          onToast(
            firstErr ||
              t(
                '已暂停新开仓，但交易所尚未确认完全平仓，策略保持只平不开，请核对账本或重试',
                'New orders paused, but exchange flat state is unconfirmed. Strategy kept in close-only mode.'
              ),
            true
          );
        }
      } else if (verifiedFlat) {
        onToast(
          t(
            '交易所已确认该策略关联实仓与挂单全部清空',
            'Exchange confirmed strategy positions and resting orders are flat.'
          )
        );
      } else {
        onToast(
          firstErr ||
            t(
              '已暂停新开仓，但交易所平仓结果尚未确认归零，请核对交易所账本',
              'New orders paused, but exchange flat confirmation failed. Check the exchange ledger.'
            ),
          true
        );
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
      consequence:
        usesSpot && usesPerp
          ? t(
              '高危实盘操作：市价变现将产生盘口冲击与 Taker 费率；若关联永续空单仍在途，卖出现货将留下裸空敞口。',
              'Market liquidation incurs taker fees and leaves unhedged short exposure if paired perp shorts remain open.'
            )
          : t(
              '高危实盘操作：市价变现将产生盘口冲击与 Taker 费率，请确认目标现货范围无误。',
              'Market liquidation incurs taker fees and book impact. Confirm target spot scope.'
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

  const openPerps = usesPerp ? (ledger?.open_perp_positions ?? []) : [];
  const openHedges = usesPerp ? (ledger?.open_hedged_positions ?? []) : [];
  const positionHistory = usesPerp ? (ledger?.position_history ?? []) : [];
  const visibleSpotBalances = useMemo(
    () =>
      usesSpot
        ? (ledger?.spot_balances ?? []).filter((b) => {
            if (b.is_quote_currency) return false;
            const qty = parseStrictFiniteNumber(b.amount ?? b.quantity);
            return qty !== null && qty > 0;
          })
        : [],
    [ledger?.spot_balances, usesSpot]
  );
  const orders = ledger?.order_history ?? [];
  const trades = ledger?.trade_history ?? [];
  const executions = (
    ledger?.executions && ledger.executions.length > 0
      ? ledger.executions
      : (liveItem.recent_executions ?? [])
  ).filter((ex) => !ex.execution_instance_id || ex.execution_instance_id === instanceId);
  const candidates = liveItem.recent_candidates ?? [];

  const ledgerTabLabel =
    usesPerp && usesSpot
      ? `${t('持仓与现货', 'Positions & Spot')} (${openPerps.length + visibleSpotBalances.length})`
      : usesPerp
        ? isPaperMode
          ? `${t('虚拟持仓', 'Virtual Positions')} (${openPerps.length})`
          : `${t('当前持仓', 'Open Positions')} (${openPerps.length})`
        : `${t('现货库存', 'Spot Inventory')} (${visibleSpotBalances.length})`;

  const tabs = [
    ['ledger', ledgerTabLabel],
    ...(usesPerp
      ? ([['history', `${t('已平仓历史', 'Closed History')} (${positionHistory.length})`]] as const)
      : []),
    ['executions', `${t('策略成交回报', 'Executions')} (${executions.length})`],
    ['candidates', `${t('实时候选信号', 'Candidates')} (${candidates.length})`],
    ['orders', `${t('委托与成交明细', 'Orders & Fills')} (${trades.length + orders.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);
  return (
    <section id="adm-strategy-detail" className="strategy-detail">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="detail-heading">
          <button type="button" className="btn btn-xs" onClick={onBack}>
            ← {ledgerPosition ? t('返回交易所账本', 'Back to ledger') : t('返回列表', 'Back')}
          </button>
          <StrategyTitle
            item={liveItem}
            status={statusInfo}
            metaText={
              klineProfile
                ? `${isEn ? klineProfile.family_label_en : klineProfile.family_label_zh} · ${fmtKlineTf(klineProfile.timeframe)} · ${getStageLabel(liveItem.stage ?? '', isEn)}`
                : `${getArchetypeLabel(archKey, isEn)} · ${getStageLabel(liveItem.stage ?? '', isEn)}`
            }
          />
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-xs" disabled={busy} onClick={() => void loadRuntime()}>
            {t('刷新实况', 'Refresh')}
          </button>
          <button type="button" className="btn btn-xs" onClick={() => onOpenGuide(archKey)}>
            {t('策略说明', 'Strategy Guide')}
          </button>
          {klineProfile && klineProfile.execution_mode === 'paper' && (runtimeSnap?.instance?.symbols?.length ?? 0) === 1 ? (
            <button type="button" className="btn btn-xs btn-primary" onClick={() => setPromoteOpen(true)}>
              {t('升级为实盘', 'Promote to Live')}
            </button>
          ) : null}
          {klineProfile && klineProfile.execution_mode === 'oms_live' && (liveItem.stage === 'canary_live' || liveItem.stage === 'production_live') ? (
            <button
              type="button"
              className="btn btn-xs btn-warning"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  const ok = await onRequestConfirm({
                    title: t('确认降级为模拟盘', 'Demote to Paper'),
                    message: t(
                      '系统将先锁定只平不开，再执行 reduceOnly 平仓并确认空仓后撤回实盘租约。',
                      'System will pause new entries, unwind via reduceOnly, verify flat, and revoke the live lease.',
                    ),
                    confirmLabel: t('确认平仓并降级', 'Unwind & Demote'),
                    danger: true,
                  });
                  if (!ok) return;
                  setBusy(true);
                  try {
                    await adminApiFetch(apiConfig, '/api/admin/kline-lab/demote-paper', {
                      method: 'POST',
                      body: JSON.stringify({ instance_id: instanceId, unwind_open_positions: true }),
                    });
                    onToast(t('已确认空仓并降级为模拟盘', 'Demoted to paper'));
                    onRefresh();
                    await loadRuntime();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : String(err), true);
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              {t('降级为模拟盘', 'Demote to Paper')}
            </button>
          ) : null}
          {klineProfile ? (
            <button type="button" className="btn btn-xs btn-tinted" onClick={() => setPineOpen(true)}>
              Pine Script
            </button>
          ) : null}
          {klineProfile && (klineProfile.circuit_broken || klineProfile.ambiguous_quarantined) ? (
            <button
              type="button"
              className="btn btn-xs btn-warning"
              disabled={busy}
              onClick={() => void handleResetKlineBreaker()}
            >
              {t('重置熔断/隔离并启用', 'Reset & Resume')}
            </button>
          ) : null}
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
          {usesPerp && liveItem.enabled ? (
            <button
              id="btn-detail-close-and-stop"
              type="button"
              className="btn btn-xs btn-danger"
              disabled={busy}
              onClick={() => handleClosePositions({ also_stop_strategy: true })}
            >
              {isPaperMode
                ? t('虚拟平仓并停止', 'Close Virtual & Stop')
                : t('平仓并停止策略', 'Close & Stop Strategy')}
            </button>
          ) : null}
          {usesPerp ? (
            <button
              type="button"
              className="btn btn-xs btn-danger"
              disabled={busy}
              onClick={() => handleClosePositions({ also_stop_strategy: false })}
            >
              {isPaperMode
                ? t('虚拟平仓', 'Close Virtual')
                : t('平掉该策略实仓', 'Close Strategy Perps')}
            </button>
          ) : null}
          {usesSpot ? (
            <button
              type="button"
              className="btn btn-xs btn-danger"
              disabled={busy}
              onClick={() => handleSellSpot({ also_stop_strategy: false })}
            >
              {t('卖出现货库存', 'Liquidate Spot')}
            </button>
          ) : null}
        </div>
      </div>

      {isPaperMode ? (
        <div className="alert-banner tone-warn" role="status">
          {t(
            '模拟试跑模式：本页仅展示基于实时行情的本地虚拟成交与虚拟持仓，不会向交易所发送任何真实订单。实盘交易须通过受控 RawL2 多折验证模型并经主 OMS 实例准入执行。',
            'Paper trial mode: this page shows local simulated fills and virtual positions driven by live market data. No real exchange orders are placed. Live trading requires RawL2 multi-fold validation via main OMS instances.'
          )}
        </div>
      ) : null}

      <StrategyStatusHint status={statusInfo} detail />

      {klineProfile ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('K线技术指标与风控档案', 'Kline Signal Indicators & Risk')}
            </h3>
            <span className="tag mono">
              {isEn ? klineProfile.family_label_en : klineProfile.family_label_zh} · {fmtKlineTf(klineProfile.timeframe)} · {klineProfile.venue.toUpperCase()}
            </span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 'var(--text-footnote)' }}>
              <strong>{t('规则参数：', 'Parameters: ')}</strong>
              {klineProfile.param_summary_zh}
            </div>
            <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t('最新已闭合 K 线指标：', 'Latest Closed Bar: ')}
              {klineProfile.latest_indicator_summary}
            </div>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">{t('策略权益 / 本金', 'Equity / Capital')}</div>
                <div className="kpi-value mono">{fmtUsd(klineProfile.equity_usd, 2)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{t('总净盈亏 (含浮盈)', 'Total Net PnL')}</div>
                <div className={`kpi-value mono ${Number(klineProfile.total_net_pnl_usd ?? klineProfile.net_pnl_usd) >= 0 ? 'pos' : 'neg'}`}>
                  {fmtSignedUsd(klineProfile.total_net_pnl_usd ?? klineProfile.net_pnl_usd, 4)}
                </div>
                <div className="kpi-sub">
                  {t('已落袋', 'Realized')} {fmtSignedUsd(klineProfile.net_pnl_usd, 4)} · {t('浮盈', 'uPnL')}{' '}
                  {fmtSignedUsd(klineProfile.unrealized_pnl_usd ?? 0, 4)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{t('资金费净额 / 手续费', 'Funding / Fees')}</div>
                <div className="kpi-value mono">
                  {fmtSignedUsd(klineProfile.funding_net_usd, 3)} / {fmtUsd(klineProfile.fees_paid_usd, 3)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{t('当前回撤 / 硬熔断线', 'Drawdown / Breaker')}</div>
                <div className="kpi-value mono">
                  {fmtNum(klineProfile.current_drawdown_pct, 2)}% / {fmtNum(klineProfile.max_drawdown_circuit_breaker_pct, 0)}%
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <StrategyExecutionOverview
        item={liveItem}
        fallbackOpenCount={usesPerp ? openPerps.length + openHedges.length : 0}
      />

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

      {tab === 'ledger' ? (
        usesPerp && usesSpot ? (
          <div className="grid-2">
            <StrategyPerps
              positions={openPerps}
              source={ledgerPosition}
              loaded={!!ledger}
              busy={busy}
              isPaperMode={isPaperMode}
              onClose={handleClosePositions}
            />
            <StrategySpotInventory
              balances={visibleSpotBalances}
              busy={busy}
              onSell={handleSellSpot}
            />
          </div>
        ) : usesPerp ? (
          <StrategyPerps
            positions={openPerps}
            source={ledgerPosition}
            loaded={!!ledger}
            busy={busy}
            isPaperMode={isPaperMode}
            onClose={handleClosePositions}
          />
        ) : (
          <StrategySpotInventory
            balances={visibleSpotBalances}
            busy={busy}
            onSell={handleSellSpot}
          />
        )
      ) : null}

      {usesPerp && tab === 'history' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('币对 / 类型', 'Pair / Kind')}</th>
                  <th>{t('交易所 / 方向', 'Venue / Side')}</th>
                  <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
                  <th>{t('开 / 平均价', 'Entry → Exit')}</th>
                  <th>{t('平仓原因 / 时间', 'Reason / Closed')}</th>
                  <th className="amount">{t('资金费 / 盈亏', 'Funding / PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {positionHistory.length > 0 ? (
                  positionHistory.map((row, idx) => (
                    <tr key={`${row.exchange}-${row.symbol}-${row.closed_at_ms}-${idx}`}>
                      <td>
                        <strong>{row.symbol}</strong>
                        <div className="muted">{row.kind === 'hedged_spot_perp' ? t('对冲组合', 'Hedge') : t('永续合约', 'Perp')}</div>
                      </td>
                      <td className="mono">
                        {row.exchange.toUpperCase()} · {row.direction || '—'}
                      </td>
                      <td className="mono">
                        {trimQuantityZeros(row.closed_qty)}
                        <div className="muted">{fmtUsd(row.notional_usd)}</div>
                      </td>
                      <td className="mono">
                        ${fmtNum(row.entry_price ?? 0, 4)} → ${fmtNum(row.exit_price ?? 0, 4)}
                      </td>
                      <td>
                        <div>{row.close_reason || '—'}</div>
                        <div className="mono muted">{fmtDateTime(row.closed_at_ms)}</div>
                      </td>
                      <td className="amount mono">
                        <strong><PnlAmount value={row.realized_pnl_usd} /></strong>
                        {row.funding_usd != null && parseStrictFiniteNumber(row.funding_usd) !== 0 ? (
                          <div className="muted">
                            {t('资金费', 'Fund')} <PnlAmount value={row.funding_usd} />
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('该策略暂无已平仓历史记录', 'No closed position history for this instance')}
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
                    const legsSummary =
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
                          <div>{ex.summary || legsSummary || ex.strategy}</div>
                          {ex.summary && legsSummary ? (
                            <div className="mono muted">{legsSummary}</div>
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
                  <th>{t('路径与摘要', 'Route / Summary')}</th>
                  <th className="amount">{t('毛差价 / 预估费率', 'Gross / Est. Fee')}</th>
                  <th className="amount">{t('扣费净差价', 'Net Edge')}</th>
                </tr>
              </thead>
              <tbody>
                {candidates.length > 0 ? (
                  candidates.map((cand) => (
                    <tr key={cand.id || `${cand.route_key}-${cand.detected_at_ms}`}>
                      <td className="mono muted">{fmtDateTime(cand.detected_at_ms)}</td>
                      <td>
                        <div>{cand.summary || cand.route_key}</div>
                        {cand.summary ? <div className="mono muted">{cand.route_key}</div> : null}
                      </td>
                      <td className="amount mono">
                        {cand.raw_spread_bps != null ? `${fmtNum(cand.raw_spread_bps, 2)} bps` : '—'} /{' '}
                        {cand.estimated_cost_bps != null ? `${fmtNum(cand.estimated_cost_bps, 2)} bps` : '—'}
                      </td>
                      <td className="amount mono">
                        {bpsToPctText(cand.edge_estimate?.mean_net_bps ?? cand.factor_score_bps)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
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
        <div className="grid-2">
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {isPaperMode
                  ? t('模拟虚拟成交明细', 'Paper Virtual Fills')
                  : t('交易所真实成交明细', 'Venue Trade Fills')}{' '}
                ({trades.length})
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
                  {trades.length > 0 ? (
                    trades.slice(0, 40).map((tr) => (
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
                            {fmtNum(tr.fee ?? 0, 5)} {tr.fee_asset || 'USD'}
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
                        {t('暂无近期交易所成交明细', 'No recent venue trade fills')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {isPaperMode
                  ? t('模拟虚拟委托订单', 'Paper Virtual Orders')
                  : t('交易所委托订单', 'Venue Orders')}{' '}
                ({orders.length})
              </h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('时间', 'Updated')}</th>
                    <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                    <th>{t('方向 / 状态', 'Side / Status')}</th>
                    <th className="amount">{t('均价 / 数量', 'Price / Qty')}</th>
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
                        <td className="amount mono">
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
        </div>
      ) : null}

      {klineProfile ? (
        <KlinePineScriptModal
          strategyId={pineOpen ? (klineProfile.source_paper_strategy_id || instanceId) : null}
          apiConfig={apiConfig}
          onToast={onToast}
          onClose={() => setPineOpen(false)}
        />
      ) : null}
      {promoteOpen ? (
        <KlinePromoteLiveModal
          sourceInstance={runtimeSnap?.instance ?? null}
          accounts={state?.accounts ?? []}
          allInstances={state?.instances ?? []}
          apiConfig={apiConfig}
          onToast={onToast}
          onDone={() => {
            onRefresh();
            void loadRuntime();
          }}
          onClose={() => setPromoteOpen(false)}
        />
      ) : null}
    </section>
  );
}

/** 账本跳转后将同一账户、合约和方向的实仓置顶，明确实际平仓指令的范围。 */
function StrategyPerps({ positions, source, loaded, busy, isPaperMode, onClose }: {
  positions: DeskPublicPosition[];
  source?: DeskPublicPosition;
  loaded: boolean;
  busy: boolean;
  isPaperMode?: boolean;
  onClose: (scope: Pick<DeskPublicPosition, 'exchange' | 'symbol'>) => void;
}) {
  const { t } = useI18n();
  const match = source && positions.find((row) => sameLedgerPosition(row, source));
  const rows = match ? [match, ...positions.filter((row) => row !== match)] : positions;
  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">
          {isPaperMode
            ? t('当前策略虚拟模拟持仓（非交易所实仓）', 'Strategy Virtual Paper Positions (Not Real Venue Positions)')
            : t('当前策略永续实仓', 'Strategy Perpetual Positions')}
        </h3>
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
                      {isPaperMode ? t('虚拟平仓', 'Close Virtual') : t('平仓', 'Close')}
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="muted">
                  {isPaperMode
                    ? t('当前无虚拟模拟持仓', 'No open virtual paper positions')
                    : t('当前无关联永续实仓', 'No open perpetual positions')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染策略范围内的非零非稳定币现货库存并提供单币种变现入口。 */
function StrategySpotInventory({
  balances,
  busy,
  onSell,
}: {
  balances: StrategyScopedSpotBalance[];
  busy: boolean;
  onSell: (scope: { exchange: ExchangeId; asset: string }) => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{t('当前策略现货库存', 'Strategy Base Spot Inventory')}</h3>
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
            {balances.length > 0 ? (
              balances.map((b) => (
                <tr key={`${b.exchange}-${b.asset}`}>
                  <td className="mono">
                    {b.exchange.toUpperCase()} · {b.asset}
                  </td>
                  <td className="mono">{b.amount ?? b.quantity ?? '0'}</td>
                  <td className="mono">
                    ${fmtNum(b.estimated_usd ?? b.usd_value ?? 0, 2)}{' '}
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => onSell({ exchange: b.exchange, asset: b.asset })}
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
  );
}
