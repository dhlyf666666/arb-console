/**
 * 分布式执行节点拓扑、排空演练与租约围栏策略单页（`adm-fleet`）：
 * 对齐 `POST /api/admin/fleet/nodes/:id/drain`、`POST /api/admin/fleet/nodes/:id/failover-drill` 与 `PUT /api/admin/fleet/policy`（强制校验 `heartbeat_timeout_ms > lease_ttl_ms`）。
 * 集群租约策略尚未水合时硬锁保存按钮，节点排空与故障演练配备 `busyNodeId` 防连点锁，未水合指标诚实显示 `'—'`。
 */

import React, { useEffect, useState } from 'react';
import { fmtNum, fmtTime, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload, WorkerNodeSnapshot } from '../../types/domain';

export default function FleetNodesPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const fleet = state?.fleet;
  const nodes = fleet?.nodes ?? [];
  const policyHydrated = Boolean(fleet && typeof fleet.lease_ttl_ms === 'number');

  const [autoFailover, setAutoFailover] = useState<boolean>(
    fleet?.auto_failover_enabled ?? true
  );
  const [leaseTtlMs, setLeaseTtlMs] = useState(String(fleet?.lease_ttl_ms ?? 5000));
  const [heartbeatTimeoutMs, setHeartbeatTimeoutMs] = useState(
    String(fleet?.heartbeat_timeout_ms ?? 8000)
  );
  const [busyPolicy, setBusyPolicy] = useState(false);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);

  useEffect(() => {
    if (!fleet) return;
    if (typeof fleet.auto_failover_enabled === 'boolean') {
      setAutoFailover(fleet.auto_failover_enabled);
    }
    if (typeof fleet.lease_ttl_ms === 'number') {
      setLeaseTtlMs(String(fleet.lease_ttl_ms));
    }
    if (typeof fleet.heartbeat_timeout_ms === 'number') {
      setHeartbeatTimeoutMs(String(fleet.heartbeat_timeout_ms));
    }
  }, [fleet?.auto_failover_enabled, fleet?.lease_ttl_ms, fleet?.heartbeat_timeout_ms]);

  const toggleDrain = async (node: WorkerNodeSnapshot) => {
    if (busyNodeId) return;
    const isDraining = node.draining ?? node.status === 'draining';
    const nextDrain = !isDraining;
    if (nextDrain) {
      const ok = await onRequestConfirm({
        title: t('确认排空执行工作节点', 'Confirm Draining Execution Worker Node'),
        subject: {
          label: t('目标工作节点', 'Worker Node'),
          value: `${node.node_id} (${node.region})`,
        },
        message: t(
          `排空后该节点承载的 ${node.assigned_instance_ids.length} 个策略租约将立即迁移至其他在线节点，且该节点不再接收新租约。确定继续吗？`,
          `Draining migrates ${node.assigned_instance_ids.length} strategy lease(s) off ${node.node_id} and stops new assignments. Proceed?`
        ),
        consequence: t(
          '若集群当前无其他在线工作节点，排空将导致策略实例进入无可用承载节点挂起态。',
          'If no standby workers are online, drained strategy leases will remain unassigned until undrained.'
        ),
        confirmLabel: t('确认排空节点', 'Drain Worker Node'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusyNodeId(node.node_id);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/fleet/nodes/${encodeURIComponent(node.node_id)}/drain`,
        {
          method: 'POST',
          body: JSON.stringify({ drain: nextDrain }),
        }
      );
      onToast(
        nextDrain
          ? t(`节点 ${node.node_id} 已设为排空维护，策略自动迁移中`, `Node ${node.node_id} draining`)
          : t(`节点 ${node.node_id} 已恢复上线接单`, `Node ${node.node_id} resumed`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyNodeId(null);
    }
  };

  const triggerFailoverDrill = async (nodeId: string) => {
    if (busyNodeId) return;
    const ok = await onRequestConfirm({
      title: t('确认执行节点租约故障转移演练', 'Confirm Worker Lease Failover Drill'),
      subject: {
        label: t('演练节点', 'Target Node'),
        value: nodeId,
      },
      message: t(
        `将强制递增节点 ${nodeId} 的租约围栏纪元 (Epoch) 并模拟失联重调度。确定立即注入演练吗？`,
        `Force-increment fencing epoch for ${nodeId} and trigger live lease failover reassignment?`
      ),
      consequence: t(
        '演练期间承载策略将短暂经历租约切换窗口。',
        'Assigned strategies will undergo a brief lease handoff window during failover.'
      ),
      confirmLabel: t('确认触发故障演练', 'Run Failover Drill'),
      danger: true,
    });
    if (!ok) return;

    setBusyNodeId(nodeId);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/fleet/nodes/${encodeURIComponent(nodeId)}/failover-drill`,
        { method: 'POST', body: '{}' }
      );
      onToast(
        t(`已触发节点 ${nodeId} 租约纪元递增与故障转移演练`, `Failover drill executed on ${nodeId}`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyNodeId(null);
    }
  };

  const saveFleetPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyHydrated) {
      onToast(
        t('集群租约策略尚未同步水合，禁止覆写保存', 'Fleet lease policy is not hydrated yet'),
        true
      );
      return;
    }
    const ttl = parseStrictFiniteNumber(leaseTtlMs);
    const hbTimeout = parseStrictFiniteNumber(heartbeatTimeoutMs);
    if (ttl === null || ttl < 1000 || hbTimeout === null || hbTimeout <= ttl) {
      onToast(
        t(
          '防脑裂租约围栏不变量：心跳超时时间必须严格大于租约 TTL（且 TTL >= 1000ms）',
          'Fencing invariant: heartbeat_timeout_ms must be strictly greater than lease_ttl_ms (>= 1000ms)'
        ),
        true
      );
      return;
    }

    setBusyPolicy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/fleet/policy', {
        method: 'PUT',
        body: JSON.stringify({
          auto_failover_enabled: autoFailover,
          lease_ttl_ms: Math.round(ttl),
          heartbeat_timeout_ms: Math.round(hbTimeout),
        }),
      });
      onToast(t('分布式租约围栏与自动故障转移策略已更新', 'Fleet fencing & failover policy updated'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyPolicy(false);
    }
  };

  return (
    <section id="view-adm-fleet" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('在线执行工作节点', 'Online Workers')}</span>
          <div className="kpi-value pos">
            {fleet?.online_workers_count != null ? fleet.online_workers_count : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('排空维护 / 离线节点', 'Draining / Offline')}</span>
          <div className="kpi-value">
            {fleet &&
            fleet.draining_workers_count != null &&
            fleet.offline_workers_count != null
              ? `${fleet.draining_workers_count} / ${fleet.offline_workers_count}`
              : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('管控面调度纪元 (Epoch)', 'Control-Plane Epoch')}</span>
          <div className="kpi-value mono">
            {fleet?.control_plane_epoch != null ? fleet.control_plane_epoch : '—'}
          </div>
        </div>
      </div>

      <form className="panel" onSubmit={saveFleetPolicy}>
        <div className="panel-header">
          <h3 className="panel-title">
            {t('防脑裂租约 TTL 与自动故障转移策略', 'Split-Brain Fencing & Failover Policy')}
          </h3>
          <button
            type="submit"
            className="btn btn-xs btn-primary"
            disabled={busyPolicy || !policyHydrated}
          >
            {busyPolicy ? t('更新中...', 'Saving...') : t('保存集群策略', 'Save Policy')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('节点租约有效期 (Lease TTL ms)', 'Lease TTL (ms)')}</label>
            <input
              className="mono"
              type="number"
              min={1000}
              disabled={!policyHydrated}
              value={leaseTtlMs}
              onChange={(e) => setLeaseTtlMs(e.target.value)}
            />
          </div>
          <div className="field">
            <label>
              {t('心跳失联接管阈值 (Heartbeat Timeout ms > TTL)', 'Heartbeat Timeout (ms > TTL)')}
            </label>
            <input
              className="mono"
              type="number"
              min={1500}
              disabled={!policyHydrated}
              value={heartbeatTimeoutMs}
              onChange={(e) => setHeartbeatTimeoutMs(e.target.value)}
            />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                disabled={!policyHydrated}
                checked={autoFailover}
                onChange={(e) => setAutoFailover(e.target.checked)}
              />
              {t('开启节点失联自动接管', 'Enable Auto-Failover')}
            </label>
          </div>
        </div>
      </form>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            {t('跨地域执行节点拓扑与交易所网络 RTT', 'Multi-Region Execution Workers & Venue RTTs')}
          </h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('节点 ID / 地域', 'Node / Region')}</th>
                <th>{t('状态 / 租约纪元', 'Status / Epoch')}</th>
                <th>{t('CPU / 内存', 'CPU / Memory')}</th>
                <th>{t('六所实测 RTT 延迟', 'Venue RTTs')}</th>
                <th>{t('承载策略数 / 心跳', 'Strategies / Heartbeat')}</th>
                <th>{t('运维调度', 'Operations')}</th>
              </tr>
            </thead>
            <tbody>
              {nodes.length > 0 ? (
                nodes.map((n) => {
                  const isDraining = n.draining ?? n.status === 'draining';
                  const memMb = n.memory_mb ?? n.rss_mem_mb;
                  const rowBusy = busyNodeId === n.node_id;
                  return (
                    <tr key={n.node_id}>
                      <td>
                        <strong className="mono">{n.node_id}</strong>
                        <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                          {n.region}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`tag ${
                            n.status === 'online'
                              ? 'tag-positive'
                              : isDraining
                                ? 'tag-warning'
                                : 'tag-negative'
                          }`}
                        >
                          {n.status}
                        </span>{' '}
                        <span className="mono muted">e{n.node_lease_epoch}</span>
                      </td>
                      <td className="mono">
                        {n.cpu_usage_pct != null ? `${fmtNum(n.cpu_usage_pct, 1)}%` : '—'} ·{' '}
                        {memMb != null ? `${fmtNum(memMb, 0)} MB` : '—'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {(n.venue_latencies ?? []).map((vl) => (
                            <span key={vl.exchange} className="tag mono">
                              {vl.exchange.toUpperCase()} {fmtNum(vl.rtt_ms, 1)}ms
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="mono">
                        {n.assigned_instance_ids.length} · {fmtTime(n.last_heartbeat_ms)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={rowBusy}
                            onClick={() => toggleDrain(n)}
                          >
                            {isDraining ? t('恢复上线', 'Undrain') : t('排空维护', 'Drain')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-tinted"
                            disabled={rowBusy}
                            onClick={() => triggerFailoverDrill(n.node_id)}
                          >
                            {t('故障演练', 'Failover Drill')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="muted">
                    {t('暂无已注册的远程执行工作节点', 'No remote worker nodes registered')}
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
