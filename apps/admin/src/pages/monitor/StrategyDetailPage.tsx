/**
 * 单策略实例深度管控详情页（`adm-strategy-detail`）：
 * 对齐 `GET /api/admin/instances/:id/runtime`（`strategy_ledger`）及 `/toggle`、`/pause-new-orders`、`/close-positions`、`/sell-spot`。
 * 使用 `countDeduplicatedOpenPositions` 对对冲组及其覆盖的底层合约腿去重计数（彻底消除对冲组 + 2 条底层合约腿重复累加为 3 倍的问题），
 * 并将 K 线技术指标面板与账本子表拆分为单一职责子组件。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StrategyExecutionOverview,
  StrategyStatusHint,
  StrategyTitle,
  countDeduplicatedOpenPositions,
  getArchetypeLabel,
  getStageLabel,
  parseStrictFiniteNumber,
  resolveStrategyInstrumentScope,
  resolveStrategyStatusPresentation,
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
import { StrategyDetailKlineCard } from './StrategyDetailKlineCard';
import {
  StrategyCandidatesTable,
  StrategyClosedHistoryTable,
  StrategyExecutionsTable,
  StrategyOrdersAndTradesGrid,
  StrategyPerps,
  StrategySpotInventory,
  type StrategyLedgerView,
} from './StrategyDetailLedgerTabs';
import type {
  DashboardStatePayload,
  DeskPublicPosition,
  ExchangeId,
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
    if (busy) return;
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

  const requiresLiveConfirm =
    liveItem.stage === 'canary_live' ||
    liveItem.stage === 'production_live' ||
    klineProfile?.execution_mode === 'oms_live' ||
    (!isPaperMode && state?.stats?.execution_mode === 'live');

  /**
   * 启停策略实例（`POST /api/admin/instances/:id/toggle`），对实盘阶段强制二次确认与 `busy` 互斥锁（对齐 `InstancesPage` / `LiveMonitorPage`）。
   */
  const handleToggleEnabled = async () => {
    if (busy) return;
    const nextEnabled = !liveItem.enabled;
    if (requiresLiveConfirm) {
      const allocCap = liveItem.allocated_capital_usd ?? runtimeSnap?.instance?.allocated_capital_usd;
      const ordCap = liveItem.order_notional_usd ?? runtimeSnap?.instance?.order_notional_usd;
      const quotaNote =
        allocCap != null && ordCap != null ? `（配额 $${allocCap}，单笔 $${ordCap}）` : '';
      const ok = await onRequestConfirm({
        title: nextEnabled
          ? t(`确认启用实盘策略 ${liveItem.name}`, `Confirm Enabling Live Strategy ${liveItem.name}`)
          : t(`确认停用实盘策略 ${liveItem.name}`, `Confirm Stopping Live Strategy ${liveItem.name}`),
        subject: {
          label: t('策略实例与阶段', 'Strategy & Stage'),
          value: `${liveItem.name} (${instanceId}) · ${getStageLabel(liveItem.stage ?? '', isEn)}`,
        },
        message: nextEnabled
          ? t(
              `启用后该策略将在 ${getStageLabel(liveItem.stage ?? '', isEn)} 阶段立即参与实盘信号评估与发单${quotaNote}。确定启用吗？`,
              `Enabling resumes live order evaluation in ${liveItem.stage ?? 'live'}. Proceed?`
            )
          : t(
              '仅停用策略将阻断后续新开仓，但不会自动平掉既有在途持仓（如需平仓请执行「平仓并停止策略」）。确定停用吗？',
              'Stopping halts new orders without automatically closing existing open positions. Proceed?'
            ),
        confirmLabel: nextEnabled ? t('确认启用', 'Enable') : t('确认停用', 'Stop'),
        danger: nextEnabled,
      });
      if (!ok) return;
    }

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

  /**
   * 暂停或恢复该策略开立新单（`POST /api/admin/instances/:id/pause-new-orders`），对实盘阶段强制二次确认与 `busy` 互斥锁。
   */
  const handleTogglePauseNewOrders = async () => {
    if (busy) return;
    const nextPause = !liveItem.pause_new_orders;
    if (requiresLiveConfirm) {
      const ok = await onRequestConfirm({
        title: nextPause
          ? t(`确认暂停 ${liveItem.name} 开立新单`, `Confirm Pausing New Orders for ${liveItem.name}`)
          : t(`确认恢复 ${liveItem.name} 开立新单`, `Confirm Resuming New Orders for ${liveItem.name}`),
        subject: {
          label: t('策略实例与阶段', 'Strategy & Stage'),
          value: `${liveItem.name} (${instanceId}) · ${getStageLabel(liveItem.stage ?? '', isEn)}`,
        },
        message: nextPause
          ? t(
              '切换为只平不开（收敛模式）后，该策略将立即停止一切新开仓委托，仅保留在途头寸收敛与平仓。确定切换吗？',
              'Switching to close-only draining mode blocks all new entries while keeping exit/unwind handling active. Proceed?'
            )
          : t(
              '恢复开新单后，该实盘策略将立即重新按实时盘口信号下发新开仓委托。确定恢复吗？',
              'Resuming new orders immediately authorizes live entry order dispatch on qualified signals. Proceed?'
            ),
        confirmLabel: nextPause
          ? t('确认暂停开新单', 'Pause New Orders')
          : t('确认恢复开新单', 'Resume New Orders'),
        danger: !nextPause,
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(instanceId)}/pause-new-orders`,
        {
          method: 'POST',
          body: JSON.stringify({ pause_new_orders: nextPause }),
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
    if (busy) return;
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
    if (busy) return;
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

  const handleDemoteToPaper = async () => {
    if (busy) return;
    const ok = await onRequestConfirm({
      title: t('确认降级为模拟盘', 'Demote to Paper'),
      message: t(
        '系统将先锁定只平不开，再执行 reduceOnly 平仓并确认空仓后撤回实盘租约。',
        'System will pause new entries, unwind via reduceOnly, verify flat, and revoke the live lease.'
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
  };

  const openPerps = usesPerp ? (ledger?.open_perp_positions ?? []) : [];
  const openHedges = usesPerp ? (ledger?.open_hedged_positions ?? []) : [];
  const deduplicatedOpenPerpCount = usesPerp
    ? countDeduplicatedOpenPositions(openHedges, openPerps)
    : 0;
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
      ? `${t('持仓与现货', 'Positions & Spot')} (${deduplicatedOpenPerpCount + visibleSpotBalances.length})`
      : usesPerp
        ? isPaperMode
          ? `${t('虚拟持仓', 'Virtual Positions')} (${deduplicatedOpenPerpCount})`
          : `${t('当前持仓', 'Open Positions')} (${deduplicatedOpenPerpCount})`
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
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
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
          {klineProfile &&
          klineProfile.execution_mode === 'paper' &&
          (runtimeSnap?.instance?.symbols?.length ?? 0) === 1 ? (
            <button
              type="button"
              className="btn btn-xs btn-primary"
              disabled={busy}
              onClick={() => setPromoteOpen(true)}
            >
              {t('升级为实盘', 'Promote to Live')}
            </button>
          ) : null}
          {klineProfile &&
          klineProfile.execution_mode === 'oms_live' &&
          (liveItem.stage === 'canary_live' || liveItem.stage === 'production_live') ? (
            <button
              type="button"
              className="btn btn-xs btn-warning"
              disabled={busy}
              onClick={() => void handleDemoteToPaper()}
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

      {klineProfile ? <StrategyDetailKlineCard klineProfile={klineProfile} /> : null}

      <StrategyExecutionOverview
        item={liveItem}
        fallbackOpenCount={ledger ? deduplicatedOpenPerpCount : undefined}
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
        <StrategyClosedHistoryTable rows={positionHistory} />
      ) : null}

      {tab === 'executions' ? <StrategyExecutionsTable executions={executions} /> : null}

      {tab === 'candidates' ? <StrategyCandidatesTable candidates={candidates} /> : null}

      {tab === 'orders' ? (
        <StrategyOrdersAndTradesGrid
          trades={trades}
          orders={orders}
          isPaperMode={isPaperMode}
        />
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
