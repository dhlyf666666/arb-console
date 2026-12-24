/**
 * 无锁分片引擎、P99 故障隔离沙盒、故障注入演练与吞吐压测单页（`adm-cluster`）：
 * 对齐 `PUT /api/admin/cluster/shards`、`POST /api/admin/cluster/sandbox/:id/reset`、`POST /api/admin/cluster/fault-drill` 与 `POST /api/admin/cluster/benchmark`。
 * 绑定 `usePageTab` 支持从全局搜索/侧栏直达 `controls`（分片与压测）、`sandboxes`（策略沙箱）、`shards`（分片队列）子标签。
 */

import React, { useState } from 'react';
import { fmtNum, parseStrictFiniteNumber, useI18n, usePageTab } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload, StressBenchmarkReport } from '../../types/domain';

export default function ClusterShardsPage({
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
  const cluster = state?.cluster;
  const shards = cluster?.shards ?? [];
  const sandboxes = cluster?.sandboxes ?? [];
  const [shardCount, setShardCount] = useState(String(cluster?.worker_shards_count ?? 4));
  const [benchResult, setBenchResult] = useState<StressBenchmarkReport | null>(null);
  const [busy, setBusy] = useState(false);

  const tabs = [
    ['controls', t('分片与压测', 'Settings & Tests')],
    ['sandboxes', `${t('策略沙箱', 'Sandboxes')} (${sandboxes.length})`],
    ['shards', `${t('分片队列', 'Shard Queues')} (${shards.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  const resizeShards = async () => {
    if (busy) return;
    const count = parseStrictFiniteNumber(shardCount);
    if (count === null || count < 1 || count > 32) {
      onToast(t('工作分片数须在 1~32 之间', 'Worker shards must be between 1 and 32'), true);
      return;
    }
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/cluster/shards', {
        method: 'PUT',
        body: JSON.stringify({ worker_shards: Math.round(count) }),
      });
      onToast(t('无锁行情评估分片数已动态调整', 'Lock-free evaluation shards resized'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const resetSandbox = async (strategyId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/cluster/sandbox/${encodeURIComponent(strategyId)}/reset`,
        { method: 'POST', body: '{}' }
      );
      onToast(t(`已解除沙盒 ${strategyId} 隔离并清零异常计数`, `Sandbox ${strategyId} reset`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const triggerFaultDrill = async (strategyId: string) => {
    if (busy) return;
    const ok = await onRequestConfirm({
      title: t('确认注入策略沙盒故障隔离演练', 'Confirm Sandbox Fault-Isolation Drill'),
      subject: {
        label: t('目标策略沙盒', 'Target Sandbox'),
        value: strategyId,
      },
      message: t(
        `将向策略沙盒 ${strategyId} 注入模拟超时 / 异常故障，使其立即进入熔断隔离态。确定执行演练吗？`,
        `Inject a simulated fault into sandbox ${strategyId}, immediately tripping its circuit isolation?`
      ),
      consequence: t(
        '沙盒被隔离后，该策略原型将暂停信号评估，直至操作员点击「重置沙盒」解除隔离。',
        'While isolated, this strategy plugin stops signal evaluation until manually reset.'
      ),
      confirmLabel: t('确认注入故障演练', 'Inject Fault Drill'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/cluster/fault-drill', {
        method: 'POST',
        body: JSON.stringify({ strategy_id: strategyId }),
      });
      onToast(t(`已对沙盒 ${strategyId} 注入故障隔离演练`, `Fault drill injected on ${strategyId}`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const runBenchmark = async () => {
    if (busy) return;
    const shardsNum = Math.max(1, Math.round(parseStrictFiniteNumber(shardCount) ?? 4));
    setBusy(true);
    try {
      const res = await adminApiFetch<{ report?: StressBenchmarkReport } & StressBenchmarkReport>(
        apiConfig,
        '/api/admin/cluster/benchmark',
        {
          method: 'POST',
          body: JSON.stringify({
            num_pairs: 120,
            num_strategies: 18,
            num_shards: shardsNum,
            burst_ticks: 50_000,
          }),
        }
      );
      setBenchResult(res.report ?? res);
      onToast(t('50,000 Tick 并发分片吞吐压测完成', '50,000-tick shard stress benchmark finished'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const activeBench = benchResult ?? cluster?.last_benchmark ?? null;

  return (
    <section id="view-adm-cluster" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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

      {tab === 'controls' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('无锁分片并发度与峰值吞吐基准压测', 'Lock-Free Shard Concurrency & Stress Benchmark')}
            </h3>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                className="nav-search-input mono"
                style={{ width: 80, minHeight: 32 }}
                type="number"
                min={1}
                max={32}
                disabled={busy}
                value={shardCount}
                onChange={(e) => setShardCount(e.target.value)}
              />
              <button type="button" className="btn btn-xs" disabled={busy} onClick={resizeShards}>
                {t('调整分片数', 'Set Shards')}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                disabled={busy}
                onClick={runBenchmark}
              >
                {busy ? t('压测中...', 'Running...') : t('运行 5 万 Tick 压测', 'Run 50k-Tick Benchmark')}
              </button>
            </div>
          </div>
          {activeBench ? (
            <div className="panel-body">
              <div className="kpi-grid">
                <div>
                  <span className="kpi-label">{t('实测吞吐速率 (Ticks/sec)', 'Throughput')}</span>
                  <div className="kpi-value pos">
                    {fmtNum(activeBench.throughput_ticks_per_sec, 0)} /s
                  </div>
                </div>
                <div>
                  <span className="kpi-label">{t('单次评估 P99 尾延迟', 'P99 Eval Latency')}</span>
                  <div className="kpi-value mono">{activeBench.p99_shard_eval_us} µs</div>
                </div>
                <div>
                  <span className="kpi-label">{t('总耗时 / 合并裁剪率', 'Elapsed / Conflated')}</span>
                  <div className="kpi-value mono">
                    {activeBench.elapsed_ms} ms ·{' '}
                    {activeBench.conflation_ratio_pct != null
                      ? `${fmtNum(activeBench.conflation_ratio_pct, 1)}%`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'shards' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('无锁评估分片实时队列状态', 'Lock-Free Shard Worker Queues')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('分片', 'Shard')}</th>
                  <th>{t('绑定币对数', 'Symbols')}</th>
                  <th>{t('累计评估次数', 'Evaluations')}</th>
                  <th>{t('脏队列 / 最近耗时 / P99', 'Dirty Queue / Last / P99')}</th>
                </tr>
              </thead>
              <tbody>
                {shards.length > 0 ? (
                  shards.map((sh) => (
                    <tr key={sh.shard_id}>
                      <td className="mono">Shard #{sh.shard_id}</td>
                      <td className="mono">{sh.assigned_symbols_count}</td>
                      <td className="mono">{sh.evaluations_run_total}</td>
                      <td className="mono">
                        q={sh.pending_dirty_symbols} · {sh.last_eval_us} µs /{' '}
                        {sh.p99_eval_us != null ? `${sh.p99_eval_us} µs` : '—'}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('等待运行时分片队列遥测同步...', 'Waiting for shard worker queue telemetry...')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'sandboxes' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('策略插件 Panic / P99 超时故障隔离沙盒', 'Strategy Fault-Isolation Sandboxes')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('策略沙盒', 'Sandbox')}</th>
                  <th>{t('状态', 'Status')}</th>
                  <th>{t('调用次数 / 捕获异常', 'Evaluations / Panics')}</th>
                  <th>{t('Last / P99 耗时 (µs)', 'Last / P99 Eval (µs)')}</th>
                  <th>{t('操作', 'Action')}</th>
                </tr>
              </thead>
              <tbody>
                {sandboxes.length > 0 ? (
                  sandboxes.map((sb) => (
                    <tr key={sb.strategy_id}>
                      <td>
                        <strong>{sb.label}</strong>
                        <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                          {sb.strategy_id}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`tag ${
                            sb.status === 'healthy' ? 'tag-positive' : 'tag-negative'
                          }`}
                        >
                          {sb.status}
                        </span>
                      </td>
                      <td className="mono">
                        {sb.evaluations_total} / {sb.panics_caught_total}
                      </td>
                      <td className="mono">
                        {sb.last_eval_us} µs / {sb.p99_eval_us} µs
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busy}
                            onClick={() => triggerFaultDrill(sb.strategy_id)}
                          >
                            {t('故障演练', 'Fault Drill')}
                          </button>
                          {sb.status !== 'healthy' ? (
                            <button
                              type="button"
                              className="btn btn-xs btn-tinted"
                              disabled={busy}
                              onClick={() => resetSandbox(sb.strategy_id)}
                            >
                              {t('重置沙盒', 'Reset')}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('等待策略沙箱遥测同步...', 'Waiting for strategy sandbox telemetry...')}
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
