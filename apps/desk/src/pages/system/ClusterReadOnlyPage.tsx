/**
 * 观测台无锁分片吞吐与策略故障隔离沙盒指标只读单页（`desk-cluster`）：
 * 对齐 `ShardWorkerSnapshot` 与 `StrategySandboxSnapshot` 权威字段。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function ClusterReadOnlyPage({
  initialTab,
  state,
}: {
  initialTab?: string;
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<'shards' | 'sandboxes' | 'planes'>(
    (initialTab as 'shards' | 'sandboxes' | 'planes') || 'shards'
  );

  useEffect(() => {
    if (initialTab === 'shards' || initialTab === 'sandboxes' || initialTab === 'planes') {
      setTab(initialTab);
    }
  }, [initialTab]);

  return (
    <section id="view-desk-cluster" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="segmented" role="tablist">
        {(
          [
            ['shards', t('分片队列', 'Shard Queues')],
            ['sandboxes', t('策略沙箱', 'Sandboxes')],
            ['planes', t('运行平面', 'Runtime Planes')],
          ] as const
        ).map(([k, labelTxt]) => (
          <button
            key={k}
            id={`desk-cluster-tab-${k}`}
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

      {tab === 'shards' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('分片 ID', 'Shard')}</th>
                  <th>{t('承载币对数', 'Symbols')}</th>
                  <th>{t('累计评估次数', 'Evaluations')}</th>
                  <th>{t('队列深度 / Last / P99 耗时', 'Queue / Last / P99')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.cluster?.shards ?? []).map((s) => (
                  <tr key={s.shard_id}>
                    <td className="mono">Shard #{s.shard_id}</td>
                    <td className="mono">{s.assigned_symbols_count}</td>
                    <td className="mono">{s.evaluations_run_total}</td>
                    <td className="mono">
                      q={s.pending_dirty_symbols} · {s.last_eval_us} µs / {s.p99_eval_us ?? 0} µs
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'sandboxes' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('策略沙箱', 'Sandbox')}</th>
                  <th>{t('状态', 'Status')}</th>
                  <th>{t('调用次数 / 异常拦截', 'Evaluations / Panics')}</th>
                  <th>{t('Last / P99 耗时', 'Last / P99 Eval')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.cluster?.sandboxes ?? []).map((sb) => (
                  <tr key={sb.strategy_id}>
                    <td>
                      <strong>{sb.label}</strong>
                    </td>
                    <td>
                      <span className={`tag ${sb.status === 'healthy' ? 'tag-positive' : 'tag-negative'}`}>
                        {sb.status}
                      </span>
                    </td>
                    <td className="mono">
                      {sb.evaluations_total} / {sb.panics_caught_total}
                    </td>
                    <td className="mono">
                      {sb.last_eval_us} µs / {sb.p99_eval_us} µs
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'planes' ? (
        <div className="grid-3">
          <div className="kpi-card">
            <strong>{t('物理只读观测平面 (arb-desk-api)', 'Read-Only Desk Plane')}</strong>
            <span className="muted" style={{ fontSize: 'var(--text-footnote)' }}>
              {t('独立进程 + Snappy 实时控制流，零私钥驻留、零下单路由。', 'Isolated process consuming Snappy telemetry stream with zero keys.')}
            </span>
          </div>
          <div className="kpi-card">
            <strong>{t('无锁分片评估平面 (arb-runtime)', 'Lock-Free Eval Shards')}</strong>
            <span className="muted" style={{ fontSize: 'var(--text-footnote)' }}>
              {t('Arc<str> 零分配倒排索引 + 原子环形缓冲 P99 沙箱监督。', 'Zero-alloc Arc<str> symbol index + lock-free atomic latency ring.')}
            </span>
          </div>
          <div className="kpi-card">
            <strong>{t('实盘双腿幂等执行平面 (arb-worker)', 'Idempotent Execution Plane')}</strong>
            <span className="muted" style={{ fontSize: 'var(--text-footnote)' }}>
              {t('AmbiguousTimeout 先查单后回滚 + 非对称部分成交残余配平。', 'AmbiguousTimeout order query + asymmetric partial-fill delta neutralizer.')}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
