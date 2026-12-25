/**
 * 策略实例与晋级生命周期管理单页（`adm-instances`）：
 * 严格对齐 `POST /api/admin/instances/:id/toggle`、`PUT /api/admin/instances?mode=edit`（`expected_version` CAS）与 `POST /api/admin/strategies/deploy-observation-matrix`。
 */

import React, { useMemo, useState } from 'react';
import {
  PnlAmount,
  StrategyStatusHint,
  StrategyStatusTag,
  fmtNum,
  fmtUsd,
  getArchetypeLabel,
  getStageLabel,
  parseStrictFiniteNumber,
  resolveStrategyStatusPresentation,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  fmtKlineTf,
  KlinePromoteLiveModal,
  KlineTrialEditModal,
} from '../../components/modals/KlineTrialEditModal';
import { StrategyTotals } from '../../components/StrategyTotals';
import type {
  DashboardStatePayload,
  InstanceLifecycleStage,
  StrategyInstance,
} from '../../types/domain';

export type InstanceSortKey = 'default' | 'pnl' | 'capital';
export type InstanceSortDir = 'desc' | 'asc';

export interface InstanceSortState {
  key: InstanceSortKey;
  dir: InstanceSortDir;
}

/**
 * 策略列表排序三态切换：未激活 -> 降序 -> 升序 -> 恢复默认顺序。
 */
export function nextInstanceSortState(
  current: InstanceSortState,
  targetKey: InstanceSortKey,
): InstanceSortState {
  if (targetKey === 'default') return { key: 'default', dir: 'desc' };
  if (current.key !== targetKey) return { key: targetKey, dir: 'desc' };
  if (current.dir === 'desc') return { key: targetKey, dir: 'asc' };
  return { key: 'default', dir: 'desc' };
}

/**
 * 提取策略列表盈亏列的单一事实源数值，确保页面展示与盈亏排序完全一致。
 * K 线模拟试跑策略优先取模拟总盈亏，其余策略取累计已实现盈亏。
 */
export function resolveInstanceDisplayPnl(inst: StrategyInstance): number | null {
  const kp = inst.kline_profile;
  if (kp && kp.execution_mode === 'paper') {
    const totalNet = parseStrictFiniteNumber(kp.total_net_pnl_usd);
    if (totalNet !== null) return totalNet;
    const equity = parseStrictFiniteNumber(kp.equity_usd);
    const capital = parseStrictFiniteNumber(inst.allocated_capital_usd);
    if (equity !== null && capital !== null) return equity - capital;
    return null;
  }
  return parseStrictFiniteNumber(inst.realized_pnl_usd);
}

/** 比较可空有限数值；缺失值始终排在列表末尾。 */
function compareNullableFiniteNumber(
  a: number | null,
  b: number | null,
  dir: InstanceSortDir,
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === 'desc' ? b - a : a - b;
}

/**
 * 按选定维度稳定排序策略实例：
 * - `pnl`：按列表展示盈亏排序
 * - `capital`：优先按资金配额排序，配额相同时按单笔金额同向次级排序
 */
export function sortStrategyInstances(
  list: StrategyInstance[],
  sort: InstanceSortState,
): StrategyInstance[] {
  if (sort.key === 'default') return list;
  const sorted = [...list];
  sorted.sort((a, b) => {
    if (sort.key === 'pnl') {
      return compareNullableFiniteNumber(
        resolveInstanceDisplayPnl(a),
        resolveInstanceDisplayPnl(b),
        sort.dir,
      );
    }
    const capitalCmp = compareNullableFiniteNumber(
      parseStrictFiniteNumber(a.allocated_capital_usd),
      parseStrictFiniteNumber(b.allocated_capital_usd),
      sort.dir,
    );
    if (capitalCmp !== 0) return capitalCmp;
    return compareNullableFiniteNumber(
      parseStrictFiniteNumber(a.order_notional_usd),
      parseStrictFiniteNumber(b.order_notional_usd),
      sort.dir,
    );
  });
  return sorted;
}

export default function InstancesPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onOpenCreateInstance,
  onOpenEditInstance,
  onOpenStrategyDetail,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onOpenCreateInstance: () => void;
  onOpenEditInstance: (inst: StrategyInstance) => void;
  onOpenStrategyDetail: (instanceId: string) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const instances = state?.instances ?? [];
  const conflicts = state?.pool_conflicts ?? [];
  const liveMap = new Map((state?.live_strategies ?? []).map((s) => [s.instance_id, s]));

  const [engineFilter, setEngineFilter] = useState<'all' | 'arb' | 'kline'>('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'live' | 'paper'>('all');
  const [sortState, setSortState] = useState<InstanceSortState>({ key: 'default', dir: 'desc' });
  const [query, setQuery] = useState('');
  const [syncingKline, setSyncingKline] = useState(false);
  const [deployingMatrix, setDeployingMatrix] = useState(false);
  const [busyInstanceId, setBusyInstanceId] = useState<string | null>(null);
  const [editingKlineInst, setEditingKlineInst] = useState<StrategyInstance | null>(null);
  const [promotingKlineInst, setPromotingKlineInst] = useState<StrategyInstance | null>(null);

  const hasKlineStrategies = useMemo(() => instances.some((i) => Boolean(i.kline_profile)), [instances]);

  const filteredInstances = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = instances.filter((inst) => {
      const isKline = Boolean(inst.kline_profile);
      if (engineFilter === 'arb' && isKline) return false;
      if (engineFilter === 'kline' && !isKline) return false;
      const isLiveStage = inst.stage === 'canary_live' || inst.stage === 'production_live';
      if (modeFilter === 'live' && !isLiveStage) return false;
      if (modeFilter === 'paper' && isLiveStage) return false;
      if (q) {
        const kp = inst.kline_profile;
        const hay = `${inst.name} ${inst.instance_id} ${inst.symbols.join(' ')} ${kp?.family_label_zh ?? ''} ${kp?.param_summary_zh ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortStrategyInstances(matched, sortState);
  }, [engineFilter, instances, modeFilter, query, sortState]);

  const toggleSort = (key: InstanceSortKey) => {
    setSortState((prev) => nextInstanceSortState(prev, key));
  };

  const renderSortArrow = (key: Exclude<InstanceSortKey, 'default'>) => {
    if (sortState.key !== key) return '↕';
    return sortState.dir === 'desc' ? '↓' : '↑';
  };

  const syncKlineNow = async () => {
    setSyncingKline(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/trials/seed-verified-24', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已完成 K 线行情与账本同步', 'Synced Kline feeds and ledgers'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingKline(false);
    }
  };

  const toggleEnabled = async (inst: StrategyInstance) => {
    if (busyInstanceId === inst.instance_id) return;
    const nextEnabled = !inst.enabled;
    const isLiveStage = inst.stage === 'canary_live' || inst.stage === 'production_live';
    if (isLiveStage) {
      const ok = await onRequestConfirm({
        title: nextEnabled
          ? t(`确认启用实盘策略 ${inst.name}`, `Confirm Enabling Live Strategy ${inst.name}`)
          : t(`确认停用实盘策略 ${inst.name}`, `Confirm Stopping Live Strategy ${inst.name}`),
        subject: {
          label: t('策略实例与阶段', 'Strategy & Stage'),
          value: `${inst.name} (${inst.instance_id}) · ${getStageLabel(inst.stage, isEn)}`,
        },
        message: nextEnabled
          ? t(
              `启用后该策略将在 ${getStageLabel(inst.stage, isEn)} 阶段立即参与实盘信号评估与发单（配额 $${inst.allocated_capital_usd}，单笔 $${inst.order_notional_usd}）。确定启用吗？`,
              `Enabling resumes live order evaluation in ${inst.stage} (capital $${inst.allocated_capital_usd}, order $${inst.order_notional_usd}). Proceed?`
            )
          : t(
              '仅停用策略将阻断后续新开仓，但不会自动平掉既有在途持仓（如需平仓请进入详情执行「平仓并停止策略」）。确定停用吗？',
              'Stopping halts new orders without automatically closing existing open positions. Proceed?'
            ),
        confirmLabel: nextEnabled ? t('确认启用', 'Enable') : t('确认停用', 'Stop'),
        danger: nextEnabled,
      });
      if (!ok) return;
    }

    setBusyInstanceId(inst.instance_id);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(inst.instance_id)}/toggle`,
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
          ? t(`已启动策略 ${inst.name}`, `Started ${inst.name}`)
          : t(`已停用策略 ${inst.name}`, `Stopped ${inst.name}`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyInstanceId(null);
    }
  };

  const demoteKlineToPaper = async (inst: StrategyInstance) => {
    if (busyInstanceId === inst.instance_id) return;
    const ok = await onRequestConfirm({
      title: t(`确认降级 ${inst.name} 为模拟盘`, `Demote ${inst.name} to Paper`),
      subject: {
        label: t('策略实例', 'Strategy Instance'),
        value: `${inst.name} (${inst.instance_id})`,
      },
      message: t(
        '系统将先锁定只平不开，再委派 worker 执行 reduceOnly 平仓并确认空仓后撤回实盘租约。历史真实已实现盈亏会完整保留。',
        'System will freeze new entries, unwind open positions via reduceOnly, verify flat, and revoke the live lease while preserving realized PnL.',
      ),
      confirmLabel: t('确认平仓并降级', 'Unwind & Demote'),
      danger: true,
    });
    if (!ok) return;
    setBusyInstanceId(inst.instance_id);
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/demote-paper', {
        method: 'POST',
        body: JSON.stringify({
          instance_id: inst.instance_id,
          unwind_open_positions: true,
        }),
      });
      onToast(t(`已确认空仓并降级为模拟盘：${inst.name}`, `Demoted ${inst.name} to paper`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyInstanceId(null);
    }
  };

  const promoteStage = async (inst: StrategyInstance, nextStage: InstanceLifecycleStage) => {
    if (busyInstanceId === inst.instance_id || nextStage === inst.stage) return;
    const kp = inst.kline_profile;
    if (kp && kp.execution_mode === 'paper' && (nextStage === 'canary_live' || nextStage === 'production_live')) {
      setPromotingKlineInst(inst);
      return;
    }
    if (kp && kp.execution_mode === 'oms_live' && (nextStage === 'shadow_paper' || nextStage === 'backtest')) {
      await demoteKlineToPaper(inst);
      return;
    }
    if (kp && kp.execution_mode === 'oms_live' && nextStage === 'production_live') {
      setPromotingKlineInst(inst);
      return;
    }
    if ((nextStage === 'canary_live' || nextStage === 'production_live') && inst.stage !== nextStage) {
      const isProd = nextStage === 'production_live';
      const ok = await onRequestConfirm({
        title: isProd
          ? t('确认晋升策略至全额实盘 (production_live)', 'Confirm Promotion to Production Live')
          : t('确认切换策略至金丝雀小额实盘 (canary_live)', 'Confirm Switching to Canary Live'),
        subject: {
          label: t('策略实例与风险配额', 'Strategy & Risk Quota'),
          value: `${inst.name} (${inst.instance_id}) · ${t('配额', 'Cap')} $${inst.allocated_capital_usd} / ${t('单笔', 'Order')} $${inst.order_notional_usd}`,
        },
        message: isProd
          ? t(
              `晋升后该策略将以全额配额 ($${inst.allocated_capital_usd}，单笔 $${inst.order_notional_usd}) 参与真实实盘发单。确定切换至 production_live 吗？`,
              `Promoting to production_live authorizes real exchange orders up to $${inst.allocated_capital_usd} ($${inst.order_notional_usd}/order). Proceed?`
            )
          : t(
              `切换至金丝雀灰度实盘 (canary_live) 后，策略在 LIVE 全局模式下将向绑定交易所下发真实小额委托（配额 $${inst.allocated_capital_usd}，单笔 $${inst.order_notional_usd}）。确定切换吗？`,
              `Switching to canary_live authorizes real small-notional exchange orders in LIVE mode (cap $${inst.allocated_capital_usd}, order $${inst.order_notional_usd}). Proceed?`
            ),
        consequence: isProd
          ? t(
              '高危实盘变更：请确认该实例已在金丝雀灰度 (canary_live) 跑通完整开平仓与手续费对账闭环。',
              'Ensure canary_live execution, slippage, and fee reconciliation have been verified first.'
            )
          : t(
              '真实发单风险提示：请核验绑定账户零提币权限、杠杆排他性与单策略止损红线均已就绪。',
              'Verify bound zero-withdrawal account permissions, leverage exclusivity, and max-loss guard before going live.'
            ),
        confirmLabel: isProd
          ? t('确认晋升全额实盘', 'Promote to Production Live')
          : t('确认切入金丝雀实盘', 'Switch to Canary Live'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusyInstanceId(inst.instance_id);
    try {
      await adminApiFetch(apiConfig, '/api/admin/instances?mode=edit', {
        method: 'PUT',
        body: JSON.stringify({
          ...inst,
          stage: nextStage,
          expected_version: inst.version ?? 1,
        }),
      });
      onToast(
        t(
          `策略阶段已更新为 ${getStageLabel(nextStage, isEn)}`,
          `Stage updated to ${nextStage}`
        )
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyInstanceId(null);
    }
  };

  const deployObservationMatrix = async () => {
    if (deployingMatrix) return;
    setDeployingMatrix(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/strategies/deploy-observation-matrix', {
        method: 'POST',
        body: JSON.stringify({ max_usdt_pairs: 24 }),
      });
      onToast(t('已编排 18 策略全市场影子观测矩阵', '18-Strategy shadow observation matrix deployed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeployingMatrix(false);
    }
  };

  const deleteInstance = async (inst: StrategyInstance) => {
    if (busyInstanceId === inst.instance_id) return;
    const ok = await onRequestConfirm({
      title: t(`确认删除策略实例 ${inst.name}`, `Delete Strategy ${inst.name}`),
      message: t(
        '删除前请确认该策略关联持仓已平仓收敛。是否继续删除？',
        'Ensure open positions are closed before deleting this strategy instance. Proceed?'
      ),
      confirmLabel: t('确认删除', 'Delete'),
      danger: true,
    });
    if (!ok) return;

    setBusyInstanceId(inst.instance_id);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/instances/${encodeURIComponent(inst.instance_id)}`,
        { method: 'DELETE' }
      );
      onToast(t('策略实例已删除', 'Strategy instance deleted'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyInstanceId(null);
    }
  };

  return (
    <section id="view-adm-instances" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {conflicts.length > 0 ? (
        <div className="alert-banner tone-warn">
          <span>
            {t(
              `同账户池合约杠杆排他提示：当前检测到 ${conflicts.length} 个策略实例共享同一合约账户并存在币对重叠，已自动隔离冲突币对。`,
              `Account pool exclusivity guard: ${conflicts.length} shared-account symbol overlaps isolated.`
            )}
          </span>
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-header instance-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h3 className="panel-title">
            {t('策略实例', 'Strategies')} ({state?.instances?.length ?? '—'})
          </h3>
          <StrategyTotals instances={state?.instances} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {hasKlineStrategies ? (
              <button
                type="button"
                className="btn btn-xs"
                disabled={syncingKline}
                onClick={() => void syncKlineNow()}
              >
                {syncingKline ? t('同步 K 线中...', 'Syncing...') : t('同步 K 线行情', 'Sync Klines')}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-xs btn-tinted"
              disabled={deployingMatrix}
              onClick={deployObservationMatrix}
            >
              {deployingMatrix
                ? t('部署中...', 'Deploying...')
                : t('部署 18 套影子策略', 'Deploy 18-Algo Shadow Matrix')}
            </button>
            <button type="button" className="btn btn-xs btn-primary" onClick={onOpenCreateInstance}>
              {t('+ 新建策略实例', '+ Create Strategy')}
            </button>
          </div>
        </div>

        <div className="list-toolbar" style={{ padding: '8px 16px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="segmented" role="group" aria-label={t('策略类型筛选', 'Engine Filter')}>
            <button type="button" className={`seg-btn ${engineFilter === 'all' ? 'is-active' : ''}`} onClick={() => setEngineFilter('all')}>
              {t('全部引擎', 'All')}
            </button>
            <button type="button" className={`seg-btn ${engineFilter === 'arb' ? 'is-active' : ''}`} onClick={() => setEngineFilter('arb')}>
              {t('套利与量化', 'Arb & Quant')}
            </button>
            <button type="button" className={`seg-btn ${engineFilter === 'kline' ? 'is-active' : ''}`} onClick={() => setEngineFilter('kline')}>
              {t('K线信号', 'Kline Signal')}
            </button>
          </div>
          <div className="segmented" role="group" aria-label={t('运行阶段筛选', 'Stage Filter')}>
            <button type="button" className={`seg-btn ${modeFilter === 'all' ? 'is-active' : ''}`} onClick={() => setModeFilter('all')}>
              {t('全部阶段', 'All Stages')}
            </button>
            <button type="button" className={`seg-btn ${modeFilter === 'live' ? 'is-active' : ''}`} onClick={() => setModeFilter('live')}>
              {t('实盘', 'Live')}
            </button>
            <button type="button" className={`seg-btn ${modeFilter === 'paper' ? 'is-active' : ''}`} onClick={() => setModeFilter('paper')}>
              {t('模拟试跑', 'Paper')}
            </button>
          </div>
          <input
            type="search"
            className="nav-search-input"
            aria-label={t('搜索策略', 'Search strategies')}
            placeholder={t('搜索名称、ID、币种或参数...', 'Search name, ID, symbol...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ minWidth: 200 }}
          />
          <div className="segmented" role="group" aria-label={t('策略排序', 'Sort Strategies')}>
            <button
              type="button"
              className={`seg-btn ${sortState.key === 'default' ? 'is-active' : ''}`}
              onClick={() => toggleSort('default')}
            >
              {t('默认排序', 'Default')}
            </button>
            <button
              type="button"
              className={`seg-btn ${sortState.key === 'pnl' ? 'is-active' : ''}`}
              aria-pressed={sortState.key === 'pnl'}
              onClick={() => toggleSort('pnl')}
            >
              {t('盈亏', 'PnL')}
              {sortState.key === 'pnl' ? ` ${sortState.dir === 'desc' ? '↓' : '↑'}` : ''}
            </button>
            <button
              type="button"
              className={`seg-btn ${sortState.key === 'capital' ? 'is-active' : ''}`}
              aria-pressed={sortState.key === 'capital'}
              onClick={() => toggleSort('capital')}
            >
              {t('资金', 'Capital')}
              {sortState.key === 'capital' ? ` ${sortState.dir === 'desc' ? '↓' : '↑'}` : ''}
            </button>
          </div>
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 'var(--text-caption-1)' }}>
            {t(`显示 ${filteredInstances.length} / ${instances.length} 组`, `${filteredInstances.length} / ${instances.length}`)}
          </span>
        </div>

        <div className="table-wrap">
          <table className="instance-list">
            <thead>
              <tr>
                <th>{t('策略名称 / 原型', 'Name / Archetype')}</th>
                <th
                  className="amount"
                  aria-sort={
                    sortState.key === 'pnl'
                      ? sortState.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    className={`th-sort-btn ${sortState.key === 'pnl' ? 'is-active' : ''}`}
                    onClick={() => toggleSort('pnl')}
                  >
                    <span>{t('累计已实现盈亏', 'Realized PnL')}</span>
                    <span className="th-sort-icon" aria-hidden="true">
                      {renderSortArrow('pnl')}
                    </span>
                  </button>
                </th>
                <th>{t('当前阶段', 'Stage')}</th>
                <th
                  aria-sort={
                    sortState.key === 'capital'
                      ? sortState.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    className={`th-sort-btn ${sortState.key === 'capital' ? 'is-active' : ''}`}
                    onClick={() => toggleSort('capital')}
                  >
                    <span>{t('资金配额 / 单笔金额', 'Capital / Order Size')}</span>
                    <span className="th-sort-icon" aria-hidden="true">
                      {renderSortArrow('capital')}
                    </span>
                  </button>
                </th>
                <th>{t('运行状态 / 原因与处理', 'Status / Cause & Fix')}</th>
                <th className="amount">{t('操作', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredInstances.length > 0 ? (
                filteredInstances.map((inst) => {
                  const kp = inst.kline_profile;
                  const rowBusy = busyInstanceId === inst.instance_id;
                  return (
                  <tr key={inst.instance_id}>
                    <td>
                      <strong>{inst.name}</strong>
                      {kp ? (
                        <>
                          <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                            <span className="tag" style={{ marginRight: 6 }}>
                              {isEn ? kp.family_label_en : kp.family_label_zh} · {fmtKlineTf(kp.timeframe)}
                            </span>
                            <span className="mono">{inst.symbols.map((s) => s.replace('/USDT', '')).join('/')} · {kp.venue.toUpperCase()}</span>
                          </div>
                          <div className="muted" style={{ fontSize: 'var(--text-caption-2)', marginTop: 2 }}>
                            {kp.param_summary_zh}
                          </div>
                        </>
                      ) : (
                        <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                          {getArchetypeLabel(inst.archetype, isEn)} ·{' '}
                          <span className="mono">
                            {inst.instance_id} (v{inst.version ?? 1})
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="amount">
                      {kp && kp.execution_mode === 'paper' ? (
                        <>
                          <div>
                            <span className="tag" style={{ marginRight: 6 }}>
                              {t('模拟总盈亏', 'Paper Total')}
                            </span>
                            <span className="mono">
                              <PnlAmount value={resolveInstanceDisplayPnl(inst)} />
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                            {kp.open_positions_count > 0
                              ? t(
                                  `权益 ${fmtUsd(kp.equity_usd, 2)} · 持仓 ${kp.open_positions_count} 笔 · 已平 ${kp.ledger_trades_count} 笔`,
                                  `Eq ${fmtUsd(kp.equity_usd, 2)} · ${kp.open_positions_count} open · ${kp.ledger_trades_count} closed`,
                                )
                              : t(
                                  `权益 ${fmtUsd(kp.equity_usd, 2)} · 当前空仓 · 已平 ${kp.ledger_trades_count} 笔`,
                                  `Eq ${fmtUsd(kp.equity_usd, 2)} · flat · ${kp.ledger_trades_count} closed`,
                                )}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="mono"><PnlAmount value={inst.realized_pnl_usd} /></span>
                          {kp ? (
                            <div className="muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                              {t(`执行 ${inst.trades_count ?? 0} 笔 · 权益 ${fmtUsd(kp.equity_usd, 2)}`, `${inst.trades_count ?? 0} fills · Eq ${fmtUsd(kp.equity_usd, 2)}`)}
                            </div>
                          ) : (
                            <div className="muted">
                              {t(`执行 ${inst.trades_count ?? '—'} 笔`, `${inst.trades_count ?? '—'} executions`)}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td>
                      <select
                        className="nav-search-input"
                        aria-label={t('当前阶段', 'Stage') + ' · ' + inst.name}
                        disabled={rowBusy}
                        value={inst.stage}
                        onChange={(e) =>
                          promoteStage(inst, e.target.value as InstanceLifecycleStage)
                        }
                      >
                        <option value="backtest">{getStageLabel('backtest', isEn)}</option>
                        <option value="shadow_paper">{getStageLabel('shadow_paper', isEn)}</option>
                        <option value="canary_live">{getStageLabel('canary_live', isEn)}</option>
                        <option value="production_live">{getStageLabel('production_live', isEn)}</option>
                      </select>
                    </td>
                    <td className="mono">
                      {fmtUsd(inst.allocated_capital_usd, 0)} / {fmtUsd(inst.order_notional_usd, 0)}
                      {kp ? (
                        <div className="muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                          {t(`回撤 ${fmtNum(kp.current_drawdown_pct, 2)}% / ${fmtNum(kp.max_drawdown_circuit_breaker_pct, 0)}%`, `DD ${fmtNum(kp.current_drawdown_pct, 2)}%/${fmtNum(kp.max_drawdown_circuit_breaker_pct, 0)}%`)}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {(() => {
                        if (kp) {
                          if (kp.ambiguous_quarantined) return <span className="tag tag-negative">{t('未知单隔离', 'Quarantined')}</span>;
                          if (kp.circuit_broken) return <span className="tag tag-negative">{t('回撤熔断', 'Breaker')}</span>;
                          if (!inst.enabled) return <span className="tag">{t('已停用', 'Stopped')}</span>;
                          const openPosSummary =
                            kp.execution_mode === 'paper' && kp.open_positions_count > 0
                              ? isEn
                                ? kp.open_position_summary_en
                                : kp.open_position_summary_zh
                              : null;
                          return (
                            <>
                              <span className={`tag ${inst.pause_new_orders ? 'tag-warning' : 'tag-positive'}`}>
                                {inst.pause_new_orders
                                  ? t('只平不开', 'Close-Only')
                                  : kp.execution_mode === 'paper'
                                    ? t('模拟运行', 'Paper Running')
                                    : t('实盘运行', 'Live Running')}
                              </span>
                              {openPosSummary ? (
                                <span className="tag tag-cyan mono" style={{ marginLeft: 6 }}>
                                  {openPosSummary}
                                </span>
                              ) : null}
                              <div className="muted mono" style={{ fontSize: 'var(--text-caption-2)', marginTop: 2 }}>
                                {kp.latest_indicator_summary}
                              </div>
                            </>
                          );
                        }
                        const liveItem = liveMap.get(inst.instance_id);
                        const st = liveItem
                          ? resolveStrategyStatusPresentation(liveItem, state ?? undefined, isEn)
                          : null;
                        if (!st) {
                          return (
                            <span className={`tag ${inst.enabled ? 'tag-positive' : ''}`}>
                              {inst.enabled ? t('已启用', 'Enabled') : t('已停用', 'Stopped')}
                            </span>
                          );
                        }
                        return (
                          <>
                            <StrategyStatusTag status={st} />
                            {inst.enabled && <StrategyStatusHint status={st} />}
                          </>
                        );
                      })()}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-xs btn-tinted"
                          onClick={() => onOpenStrategyDetail(inst.instance_id)}
                        >
                          {kp && kp.execution_mode === 'paper'
                            ? t('模拟详情', 'Paper Detail')
                            : t('实仓详情', 'Runtime')}
                        </button>
                        {kp && kp.execution_mode === 'paper' && !inst.symbols.length ? null : kp && kp.execution_mode === 'paper' && inst.symbols.length === 1 ? (
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={rowBusy}
                            onClick={() => setPromotingKlineInst(inst)}
                          >
                            {kp.promoted_live_instance_id
                              ? t('管理实盘', 'Live Config')
                              : t('升级实盘', 'Go Live')}
                          </button>
                        ) : null}
                        {kp && kp.execution_mode === 'oms_live' && (inst.stage === 'canary_live' || inst.stage === 'production_live') ? (
                          <button
                            type="button"
                            className="btn btn-xs btn-warning"
                            disabled={rowBusy}
                            onClick={() => void demoteKlineToPaper(inst)}
                          >
                            {t('降级模拟', 'To Paper')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={rowBusy}
                          onClick={() => toggleEnabled(inst)}
                        >
                          {inst.enabled ? t('停用', 'Stop') : t('启用', 'Start')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={rowBusy}
                          onClick={() => (kp ? setEditingKlineInst(inst) : onOpenEditInstance(inst))}
                        >
                          {t('参数', 'Edit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          disabled={rowBusy}
                          onClick={() => deleteInstance(inst)}
                        >
                          {t('删除', 'Delete')}
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="muted">
                    {state?.instances
                      ? t('暂无匹配策略实例，可通过筛选条件调整或右上角创建', 'No matching strategy instances')
                      : t('正在同步策略列表', 'Syncing strategies')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <KlineTrialEditModal
        editingInstance={editingKlineInst}
        apiConfig={apiConfig}
        onToast={onToast}
        onDone={onRefresh}
        onClose={() => {
          setEditingKlineInst(null);
        }}
      />

      <KlinePromoteLiveModal
        sourceInstance={promotingKlineInst}
        accounts={state?.accounts ?? []}
        allInstances={instances}
        apiConfig={apiConfig}
        onToast={onToast}
        onDone={onRefresh}
        onClose={() => {
          setPromotingKlineInst(null);
        }}
      />
    </section>
  );
}
