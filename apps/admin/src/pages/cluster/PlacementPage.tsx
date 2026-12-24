/**
 * 策略就近部署与防脑裂租约分配单页（`adm-placement`）：
 * 严格对齐 `POST /api/admin/fleet/assign` `{ instance_id, placement_policy: 'latency_affinity' | 'least_loaded' | 'manual_pin', target_node_id }` 与 `fleet.recent_failovers`。
 * 绑定 `usePageTab` 支持从全局搜索/侧栏直达 `assign`（节点分配）与 `migrations`（迁移记录）子标签，并配备行级 `busyInstanceId` 防连点锁。
 */

import React, { useState } from 'react';
import { fmtDateTime, useI18n, usePageTab } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { DashboardStatePayload, PlacementPolicy } from '../../types/domain';

export default function PlacementPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const assignments = state?.fleet?.assignments ?? [];
  const nodes = state?.fleet?.nodes ?? [];
  const failovers = state?.fleet?.recent_failovers ?? [];
  const [busyInstanceId, setBusyInstanceId] = useState<string | null>(null);

  const tabs = [
    ['assign', `${t('节点分配', 'Assignments')} (${assignments.length})`],
    ['migrations', `${t('迁移记录', 'Migrations')} (${failovers.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  const assignStrategyPlacement = async (instanceId: string, selection: string) => {
    if (busyInstanceId) return;
    const isAutoPolicy = selection === 'latency_affinity' || selection === 'least_loaded';
    const policy: PlacementPolicy = isAutoPolicy
      ? (selection as PlacementPolicy)
      : 'manual_pin';
    const targetNodeId = isAutoPolicy ? null : selection || null;

    setBusyInstanceId(instanceId);
    try {
      await adminApiFetch(apiConfig, '/api/admin/fleet/assign', {
        method: 'POST',
        body: JSON.stringify({
          instance_id: instanceId,
          placement_policy: policy,
          target_node_id: targetNodeId,
        }),
      });
      onToast(t('策略执行节点租约已更新并递增 Epoch', 'Strategy placement lease updated'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyInstanceId(null);
    }
  };

  return (
    <section id="view-adm-placement" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="segmented" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`seg-btn ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'assign' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('策略节点亲和度分配与单活租约纪元', 'Strategy Placement Affinity & Single-Active Leases')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('策略实例', 'Strategy')}</th>
                  <th>{t('当前承载节点 / 区域', 'Assigned Worker')}</th>
                  <th>{t('单活围栏纪元', 'Fencing Epoch')}</th>
                  <th>{t('调度模式 / 手动固定', 'Placement Policy')}</th>
                </tr>
              </thead>
              <tbody>
                {assignments.length > 0 ? (
                  assignments.map((a) => {
                    const pinnedId = a.target_node_id || a.pinned_node_id || '';
                    const selectValue =
                      a.placement_policy === 'manual_pin' && pinnedId
                        ? pinnedId
                        : a.placement_policy === 'least_loaded'
                          ? 'least_loaded'
                          : 'latency_affinity';

                    return (
                      <tr key={a.instance_id}>
                        <td>
                          <strong>{a.strategy_name || a.instance_id}</strong>
                          <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                            {a.instance_id}
                          </div>
                        </td>
                        <td className="mono">
                          {a.assigned_node_id}
                          {a.assigned_region ? ` (${a.assigned_region})` : ''}
                        </td>
                        <td className="mono">Epoch #{a.lease_epoch}</td>
                        <td>
                          <select
                            className="nav-search-input"
                            style={{ minHeight: 30, width: 'auto' }}
                            disabled={busyInstanceId === a.instance_id}
                            value={selectValue}
                            onChange={(e) =>
                              void assignStrategyPlacement(a.instance_id, e.target.value)
                            }
                          >
                            <option value="latency_affinity">
                              {t('自动按最低 RTT 就近分配', 'Auto RTT Affinity')}
                            </option>
                            <option value="least_loaded">
                              {t('自动按最低负载节点分配', 'Auto Least Loaded')}
                            </option>
                            {nodes.map((n) => (
                              <option key={n.node_id} value={n.node_id}>
                                {t(
                                  `固定至 ${n.node_id} (${n.region})`,
                                  `Pin to ${n.node_id} (${n.region})`
                                )}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无策略节点分配记录', 'No active strategy placement leases')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'migrations' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('最近自动故障迁移历史', 'Recent Failover & Migration Events')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('策略', 'Strategy')}</th>
                  <th>{t('迁移路径', 'Migration')}</th>
                  <th>{t('新纪元 / 原因', 'Epoch / Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {failovers.length > 0 ? (
                  failovers.map((ev) => (
                    <tr
                      key={
                        ev.event_id ||
                        `${ev.instance_id}-${ev.from_node_id}-${ev.to_node_id}-${ev.new_lease_epoch}-${ev.timestamp_ms}`
                      }
                    >
                      <td className="mono muted">{fmtDateTime(ev.timestamp_ms)}</td>
                      <td className="mono">{ev.strategy_name || ev.instance_id}</td>
                      <td className="mono">
                        {ev.from_node_id} → {ev.to_node_id}
                      </td>
                      <td>
                        Epoch #{ev.new_lease_epoch} · {ev.trigger_reason || ev.reason || '—'}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无节点自动故障迁移记录', 'No recent failover migration events')}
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
