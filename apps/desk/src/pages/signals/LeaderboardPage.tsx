/**
 * 观测台 17 算法表现排行榜只读单页（`desk-leaderboard`）：严格读取 `state.algorithm_stats`。
 */

import React from 'react';
import {
  bpsToPctText,
  fmtNum,
  fmtUsd,
  STRATEGY_ALGO_META,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function LeaderboardPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const rows = state?.algorithm_stats ?? [];

  return (
    <section id="view-desk-leaderboard" className="panel">
      <div className="panel-header">
        <span className="panel-title">{t('17 大算法信号捕获与净利排行榜', '17-Algorithm Opportunity Leaderboard')}</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{t('细分算法', 'Algorithm')}</th>
              <th>{t('信号次数 / 占比', 'Signals / Share')}</th>
              <th>{t('平均因子分', 'Avg Factor Score')}</th>
              <th>{t('累计校准期望', 'Cum. Calibrated EV')}</th>
            </tr>
          </thead>
          <tbody id="algo-leaderboard-tbody">
            {rows.map((r, i) => {
              const meta = STRATEGY_ALGO_META[r.algorithm_key];
              return (
                <tr key={r.algorithm_key}>
                  <td className="mono muted">{i + 1}</td>
                  <td>
                    <span className={`tag ${meta?.tag || 'tag-cyan'}`}>
                      {meta ? (isEn ? meta.en : meta.zh) : r.label_zh || r.algorithm_key}
                    </span>
                  </td>
                  <td className="mono">
                    {r.opportunities_count} ({fmtNum(r.share_pct ?? 0, 1)}%)
                  </td>
                  <td className="mono">{bpsToPctText(r.avg_factor_score_bps)}</td>
                  <td className="mono pos">{fmtUsd(r.cumulative_calibrated_ev_usd ?? 0, 4)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
