/**
 * 观测台跨地域执行节点拓扑、RTT 延迟与故障切换历史只读单页（`desk-fleet`）：
 * 对齐 `fleet.recent_failovers`（`trigger_reason`）与 `memory_mb`。
 */

import React, { useEffect, useState } from 'react';
import { fmtDateTime, fmtNum, fmtTime, useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function FleetReadOnlyPage({
  initialTab,
  state,
}: {
  initialTab?: string;
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<'nodes' | 'migrations'>(
    initialTab === 'migrations' ? 'migrations' : 'nodes'
  );
  const nodes = state?.fleet?.nodes ?? [];
  const migrations = state?.fleet?.recent_failovers ?? [];

  useEffect(() => {
    if (initialTab === 'nodes' || initialTab === 'migrations') {
      setTab(initialTab);
    }
  }, [initialTab]);

  return (
    <section id="view-desk-fleet" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="segmented" role="tablist">
        <button
          id="desk-fleet-tab-nodes"
          type="button"
          role="tab"
          aria-selected={tab === 'nodes'}
          className={`seg-btn ${tab === 'nodes' ? 'is-active' : ''}`}
          onClick={() => setTab('nodes')}
        >
          {t('执行节点', 'Workers')} ({nodes.length})
        </button>
        <button
          id="desk-fleet-tab-migrations"
          type="button"
          role="tab"
          aria-selected={tab === 'migrations'}
          className={`seg-btn ${tab === 'migrations' ? 'is-active' : ''}`}
          onClick={() => setTab('migrations')}
        >
          {t('迁移记录', 'Migrations')} ({migrations.length})
        </button>
      </div>

      {tab === 'nodes' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('节点 / 区域', 'Node / Region')}</th>
                  <th>{t('状态 / 纪元', 'Status / Epoch')}</th>
                  <th>{t('CPU / 内存', 'CPU / RSS')}</th>
                  <th>{t('交易所 RTT', 'Venue RTTs')}</th>
                  <th>{t('承载策略 / 心跳', 'Strategies / Heartbeat')}</th>
                </tr>
              </thead>
              <tbody>
                {nodes.map((n) => (
                  <tr key={n.node_id}>
                    <td className="mono">
                      <strong>{n.node_id}</strong> ({n.region})
                    </td>
                    <td>
                      <span className={`tag ${n.status === 'online' ? 'tag-positive' : 'tag-warning'}`}>
                        {n.status}
                      </span>{' '}
                      <span className="mono muted">e{n.node_lease_epoch}</span>
                    </td>
                    <td className="mono">
                      {fmtNum(n.cpu_usage_pct ?? 0, 1)}% ·{' '}
                      {fmtNum(n.memory_mb ?? n.rss_mem_mb ?? 0, 0)}MB
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('策略', 'Strategy')}</th>
                  <th>{t('接管路径', 'Failover Route')}</th>
                  <th>{t('纪元 / 原因', 'Epoch / Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {migrations.map((m) => (
                  <tr
                    key={
                      m.event_id ||
                      `${m.instance_id}-${m.from_node_id}-${m.to_node_id}-${m.new_lease_epoch}-${m.timestamp_ms}`
                    }
                  >
                    <td className="mono muted">{fmtDateTime(m.timestamp_ms)}</td>
                    <td className="mono">{m.strategy_name || m.instance_id}</td>
                    <td className="mono">
                      {m.from_node_id} → {m.to_node_id}
                    </td>
                    <td>
                      e{m.new_lease_epoch} · {m.trigger_reason || m.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
