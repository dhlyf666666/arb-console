/**
 * WebSocket 行情分片订阅与带宽裁剪治理单页（`adm-subscriptions`）：
 * 对齐 `SubscriptionPlanSnapshot`（`config`, `active_topics_count`, `active_topics`）与 `PUT /api/admin/subscriptions/config`。
 */

import React, { useEffect, useState } from 'react';
import { getDepthLabel, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type {
  DashboardStatePayload,
  DepthTier,
  PushSpeed,
} from '../../types/domain';

export default function SubscriptionsPage({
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
  const { isEn, t } = useI18n();
  const sub = state?.subscriptions;
  const cfg = sub?.config;
  const cfgHydrated = Boolean(cfg);

  const [depth, setDepth] = useState<DepthTier>(cfg?.default_depth_tier || 'l2_top5');
  const [pushSpeed, setPushSpeed] = useState<PushSpeed>(cfg?.default_push_speed || 'ms100');
  const [maxPerShard, setMaxPerShard] = useState(String(cfg?.max_streams_per_ws_shard ?? 80));
  const [batchSize, setBatchSize] = useState(String(cfg?.subscribe_batch_size ?? 20));
  const [batchIntervalMs, setBatchIntervalMs] = useState(
    String(cfg?.subscribe_batch_interval_ms ?? 300)
  );
  const [autoPrune, setAutoPrune] = useState<boolean>(cfg?.auto_prune_unused_topics ?? true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cfg) return;
    setDepth(cfg.default_depth_tier);
    setPushSpeed(cfg.default_push_speed);
    setMaxPerShard(String(cfg.max_streams_per_ws_shard));
    setBatchSize(String(cfg.subscribe_batch_size));
    setBatchIntervalMs(String(cfg.subscribe_batch_interval_ms));
    setAutoPrune(cfg.auto_prune_unused_topics);
  }, [
    cfg?.default_depth_tier,
    cfg?.default_push_speed,
    cfg?.max_streams_per_ws_shard,
    cfg?.subscribe_batch_size,
    cfg?.subscribe_batch_interval_ms,
    cfg?.auto_prune_unused_topics,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgHydrated) {
      onToast(
        t('订阅治理配置尚未水合，禁止覆写保存', 'Subscription config is not hydrated yet'),
        true
      );
      return;
    }
    const maxStreams = parseStrictFiniteNumber(maxPerShard);
    const bSize = parseStrictFiniteNumber(batchSize);
    const bInterval = parseStrictFiniteNumber(batchIntervalMs);
    if (
      maxStreams === null ||
      maxStreams < 5 ||
      bSize === null ||
      bSize < 1 ||
      bInterval === null ||
      bInterval < 50
    ) {
      onToast(t('请填写有效的分片连接上限与订阅批次参数', 'Invalid subscription governor parameters'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/subscriptions/config', {
        method: 'PUT',
        body: JSON.stringify({
          default_depth_tier: depth,
          default_push_speed: pushSpeed,
          max_streams_per_ws_shard: Math.round(maxStreams),
          subscribe_batch_size: Math.round(bSize),
          subscribe_batch_interval_ms: Math.round(bInterval),
          auto_prune_unused_topics: autoPrune,
        }),
      });
      onToast(t('WebSocket 分片订阅治理策略已更新', 'Subscription governor updated'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-subscriptions" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('当前活跃订阅频道数', 'Active Subscribed Topics')}</span>
          <div className="kpi-value">{sub?.active_topics_count ?? '—'}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('并发 WS 分片连接数', 'Active WS Shards')}</span>
          <div className="kpi-value">{sub?.total_ws_shards ?? '—'}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('按需裁剪节省带宽比', 'Bandwidth Saved')}</span>
          <div className="kpi-value cyan-text">
            {sub?.bandwidth_saved_pct != null ? `${sub.bandwidth_saved_pct}%` : '—'}
          </div>
        </div>
      </div>

      {!cfgHydrated ? (
        <div className="alert-banner tone-warn" role="status">
          <span>
            {t(
              '正在等待服务端行情订阅治理配置水合，水合完成前已锁定保存按钮。',
              'Waiting for server subscription governor config hydration; saving is locked.'
            )}
          </span>
        </div>
      ) : null}

      <form className="panel" onSubmit={handleSave}>
        <div className="panel-header">
          <h3 className="panel-title">{t('行情订阅分片容量与推送速率治理', 'WS Shard Capacity & Push Rate Governor')}</h3>
          <button type="submit" className="btn btn-xs btn-primary" disabled={busy || !cfgHydrated}>
            {busy ? t('应用中...', 'Applying...') : t('应用治理参数', 'Apply Config')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('默认订单簿深度档位', 'Default Book Depth')}</label>
            <select value={depth} onChange={(e) => setDepth(e.target.value as DepthTier)}>
              {(['bbo', 'l2_top5', 'l2_top20', 'l2_incremental50'] as const).map((d) => (
                <option key={d} value={d}>
                  {getDepthLabel(d, isEn)}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>{t('推送频率档位', 'Push Speed')}</label>
            <select value={pushSpeed} onChange={(e) => setPushSpeed(e.target.value as PushSpeed)}>
              <option value="realtime">Real-Time (BBO / Tick)</option>
              <option value="ms100">100ms High-Frequency</option>
              <option value="ms1000">1000ms Low-Bandwidth</option>
            </select>
          </div>

          <div className="field">
            <label>{t('单条 WS 连接最大频道数', 'Max Streams per WS Shard')}</label>
            <input
              className="mono"
              type="number"
              min={10}
              max={200}
              value={maxPerShard}
              onChange={(e) => setMaxPerShard(e.target.value)}
            />
          </div>

          <div className="field">
            <label>{t('单批订阅条数 / 间隔 (ms)', 'Batch Size / Interval (ms)')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mono"
                type="number"
                min={1}
                value={batchSize}
                onChange={(e) => setBatchSize(e.target.value)}
              />
              <input
                className="mono"
                type="number"
                min={50}
                value={batchIntervalMs}
                onChange={(e) => setBatchIntervalMs(e.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="panel-body" style={{ paddingTop: 0 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-footnote)' }}>
            <input
              type="checkbox"
              checked={autoPrune}
              onChange={(e) => setAutoPrune(e.target.checked)}
            />
            {t('自动裁剪无活跃策略引用的闲置行情频道', 'Auto-prune idle topics unreferenced by active strategies')}
          </label>
        </div>
      </form>

      {(sub?.active_topics ?? []).length > 0 ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('活跃订阅主题清单', 'Active Subscription Topics')}</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('交易所', 'Venue')}</th>
                  <th>{t('币对 / 市场', 'Pair / Market')}</th>
                  <th>{t('深度', 'Depth')}</th>
                  <th>{t('原生频道', 'Native Channel')}</th>
                </tr>
              </thead>
              <tbody>
                {(sub?.active_topics ?? []).slice(0, 50).map((tp) => (
                  <tr key={`${tp.exchange}-${tp.symbol}-${tp.instrument}-${tp.native_channel}`}>
                    <td className="mono">{tp.exchange.toUpperCase()}</td>
                    <td className="mono">
                      {tp.symbol} · {tp.instrument.toUpperCase()}
                    </td>
                    <td>{getDepthLabel(tp.depth_tier, isEn)}</td>
                    <td className="mono muted">{tp.native_channel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
