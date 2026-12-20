/**
 * 策略实例与晋级生命周期管理单页（`adm-instances`）：
 * 严格对齐 `POST /api/admin/instances/:id/toggle`、`PUT /api/admin/instances?mode=edit`（`expected_version` CAS）与 `POST /api/admin/strategies/deploy-observation-matrix`。
 */

import React from 'react';
import {
  PnlAmount,
  fmtUsd,
  getArchetypeLabel,
  getStageLabel,
  resolveStrategyStatusPresentation,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import { StrategyTotals } from '../../components/StrategyTotals';
import type {
  DashboardStatePayload,
  InstanceLifecycleStage,
  StrategyInstance,
} from '../../types/domain';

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
  const statusTagClass = { muted: '', pos: 'tag-positive', neg: 'tag-negative', warn: 'tag-warning' };

  const toggleEnabled = async (inst: StrategyInstance) => {
    const nextEnabled = !inst.enabled;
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
    }
  };

  const promoteStage = async (inst: StrategyInstance, nextStage: InstanceLifecycleStage) => {
    if (nextStage === 'production_live' && inst.stage !== 'production_live') {
      const ok = await onRequestConfirm({
        title: t('确认晋升策略至全额实盘 (production_live)', 'Confirm Promotion to Production Live'),
        subject: {
          label: t('策略实例', 'Strategy Instance'),
          value: `${inst.name} (${inst.instance_id})`,
        },
        message: t(
          `晋升后该策略将以全额配额 ($${inst.allocated_capital_usd}) 参与真实实盘发单。确定切换至 production_live 吗？`,
          `Promoting to production_live authorizes real exchange orders up to $${inst.allocated_capital_usd}. Proceed?`
        ),
        consequence: t(
          '请确认该实例已在金丝雀灰度 (canary_live) 跑通完整开平仓与手续费对账闭环。',
          'Ensure canary_live execution, slippage, and fee reconciliation have been verified first.'
        ),
        confirmLabel: t('确认晋升全额实盘', 'Promote to Production Live'),
        danger: true,
      });
      if (!ok) return;
    }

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
    }
  };

  const deployObservationMatrix = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/strategies/deploy-observation-matrix', {
        method: 'POST',
        body: JSON.stringify({ max_usdt_pairs: 24 }),
      });
      onToast(t('已编排 18 策略全市场影子观测矩阵', '18-Strategy shadow observation matrix deployed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const deleteInstance = async (inst: StrategyInstance) => {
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
        <div className="panel-header instance-header">
          <h3 className="panel-title">
            {t('策略实例', 'Strategies')} ({state?.instances?.length ?? '—'})
          </h3>
          <StrategyTotals instances={state?.instances} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-xs btn-tinted" onClick={deployObservationMatrix}>
              {t('部署 18 套影子策略', 'Deploy 18-Algo Shadow Matrix')}
            </button>
            <button type="button" className="btn btn-xs btn-primary" onClick={onOpenCreateInstance}>
              {t('+ 新建策略实例', '+ Create Strategy')}
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="instance-list">
            <thead>
              <tr>
                <th>{t('策略名称 / 原型', 'Name / Archetype')}</th>
                <th className="amount">{t('累计已实现盈亏', 'Realized PnL')}</th>
                <th>{t('当前阶段', 'Stage')}</th>
                <th>{t('资金配额 / 单笔金额', 'Capital / Order Size')}</th>
                <th>{t('运行状态 / 原因与处理', 'Status / Cause & Fix')}</th>
                <th className="amount">{t('操作', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {instances.length > 0 ? (
                instances.map((inst) => (
                  <tr key={inst.instance_id}>
                    <td>
                      <strong>{inst.name}</strong>
                      <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                        {getArchetypeLabel(inst.archetype, isEn)} ·{' '}
                        <span className="mono">
                          {inst.instance_id} (v{inst.version ?? 1})
                        </span>
                      </div>
                    </td>
                    <td className="amount">
                      <span className="mono"><PnlAmount value={inst.realized_pnl_usd} /></span>
                      <div className="muted">
                        {t(`执行 ${inst.trades_count ?? '—'} 笔`, `${inst.trades_count ?? '—'} executions`)}
                      </div>
                    </td>
                    <td>
                      <select
                        className="nav-search-input"
                        aria-label={t('当前阶段', 'Stage') + ' · ' + inst.name}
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
                    </td>
                    <td>
                      {(() => {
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
                        const showHint =
                          inst.enabled && st.code !== 'running' && st.code !== 'paper_mode';
                        return (
                          <>
                            <span className={`tag ${statusTagClass[st.tone]}`} title={st.reason}>
                              {st.label}
                            </span>
                            {showHint ? (
                              <div className="strategy-status-hint">
                                <div>
                                  <strong>{t('原因：', 'Cause: ')}</strong>
                                  {st.reason}
                                </div>
                                {st.resolution ? (
                                  <div>
                                    <strong>{t('解决：', 'Fix: ')}</strong>
                                    {st.resolution}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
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
                          {t('实仓详情', 'Runtime')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => toggleEnabled(inst)}
                        >
                          {inst.enabled ? t('停用', 'Stop') : t('启用', 'Start')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onOpenEditInstance(inst)}
                        >
                          {t('参数', 'Edit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          onClick={() => deleteInstance(inst)}
                        >
                          {t('删除', 'Delete')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="muted">
                    {state?.instances
                      ? t('暂无策略实例，可通过部署向导或右上角创建', 'No strategy instances configured')
                      : t('正在同步策略列表', 'Syncing strategies')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
