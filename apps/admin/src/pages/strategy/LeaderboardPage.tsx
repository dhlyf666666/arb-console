/**
 * 18 策略算法排行榜单页（`adm-leaderboard`）：严格读取 `state.algorithm_stats`（`AlgorithmOpportunityStat`）。
 */

import React from 'react';
import {
  bpsToPctText,
  fmtNum,
  fmtUsd,
  STRATEGY_ALGO_META,
  useI18n,
} from '@arb/web-core';
import type { DashboardStatePayload } from '../../types/domain';

export default function LeaderboardPage({
  state,
}: {
  state: DashboardStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const rows = state?.algorithm_stats ?? [];

  return (
    <section id="view-adm-leaderboard" className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{t('17 大机会算法信号捕获与净利预期排行榜', '17-Algorithm Alpha Capture Leaderboard')}</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{t('细分算法', 'Algorithm')}</th>
              <th>{t('捕获信号数 / 占比', 'Signals / Share')}</th>
              <th>{t('平均扣费净差价 / 峰值', 'Avg / Max Net Edge')}</th>
              <th>{t('累计理论期望净利 / 活跃币对', 'Cumulative Est. Profit / Top Pair')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((r, idx) => {
                const meta = STRATEGY_ALGO_META[r.algorithm_key];
                return (
                  <tr key={r.algorithm_key}>
                    <td className="mono muted">{idx + 1}</td>
                    <td>
                      <span className={`tag ${meta?.tag || 'tag-cyan'}`}>
                        {meta ? (isEn ? meta.en : meta.zh) : r.label_zh || r.algorithm_key}
                      </span>
                    </td>
                    <td className="mono">
                      {r.opportunities_count} ({fmtNum(r.share_pct ?? 0, 1)}%)
                    </td>
                    <td className="mono">
                      {bpsToPctText(r.avg_net_edge_bps)} / {fmtNum(r.max_net_edge_bps ?? 0, 2)} bps
                    </td>
                    <td className="mono pos">
                      {fmtUsd(r.cumulative_expected_profit_usd ?? 0, 4)}
                      {r.top_symbol ? ` · ${r.top_symbol}` : ''}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5} className="muted">
                  {t('等待实时行情积累各算法统计...', 'Accumulating live algorithm leaderboard metrics...')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
