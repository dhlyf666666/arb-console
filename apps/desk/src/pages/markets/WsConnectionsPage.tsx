/**
 * 观测台 WebSocket 行情分片订阅主题与带宽治理只读单页（`desk-ws`）：对齐 `subscriptions.active_topics_count`。
 */

import React from 'react';
import { getDepthLabel, useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function WsConnectionsPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const sub = state?.subscriptions;

  return (
    <section id="view-desk-ws" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('活跃行情订阅频道', 'Active Topics')}</span>
          <div className="kpi-value">{sub?.active_topics_count ?? '—'}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('WebSocket 连接分片数', 'WS Shards')}</span>
          <div className="kpi-value">{sub?.total_ws_shards ?? '—'}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('按需裁剪带宽节省率', 'Bandwidth Pruned')}</span>
          <div className="kpi-value cyan-text">
            {sub?.bandwidth_saved_pct != null ? `${sub.bandwidth_saved_pct}%` : '—'}
          </div>
        </div>
      </div>

      {(sub?.active_topics ?? []).length > 0 ? (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">{t('活跃行情频道明细', 'Active Subscribed Channels')}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('交易所', 'Exchange')}</th>
                  <th>{t('币对 / 市场', 'Pair / Market')}</th>
                  <th>{t('深度档位', 'Depth Tier')}</th>
                  <th>{t('原生频道', 'Channel')}</th>
                </tr>
              </thead>
              <tbody>
                {(sub?.active_topics ?? []).slice(0, 40).map((tp) => (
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
