/**
 * 观测台 50ms / 150ms Alpha 信号存活率与延迟衰减只读单页（`desk-decay`）：
 * 严格读取 `state.alpha_decay`（`AlphaDecaySummary`）与 `live_strategies` 实测存活率，零样本时闭合返回 `'—'`（绝不伪造 `90%`/`72%` 假默认值）。
 */

import React from 'react';
import {
  fmtNum,
  fmtTime,
  getArchetypeLabel,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function DecayPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const decay = state?.alpha_decay;
  const hasSamples = (decay?.total_samples ?? 0) > 0;
  const samples = decay?.recent_samples ?? [];
  const strategies = state?.live_strategies ?? [];

  return (
    <section id="view-desk-decay" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('已追踪信号样本数', 'Tracked Samples')}</span>
          <div className="kpi-value">{decay?.total_samples ?? 0}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('50ms 可交易价差存活率', '50ms Survival Rate')}</span>
          <div className="kpi-value pos">
            {hasSamples ? `${fmtNum(decay?.survival_rate_50ms_pct, 1)}%` : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('平均初始扣费净差价', 'Avg Initial Net Edge')}</span>
          <div className="kpi-value">
            {hasSamples ? `${fmtNum(decay?.avg_initial_edge_bps, 2)} bps` : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('50ms 平均差价衰减量', 'Avg 50ms Edge Decay')}</span>
          <div className="kpi-value warn-text">
            {hasSamples ? `${fmtNum(decay?.avg_decay_50ms_bps, 2)} bps` : '—'}
          </div>
        </div>
      </div>

      {samples.length > 0 ? (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">
              {t('最近信号 T+0 / T+50ms / T+150ms 价差衰减轨迹', 'Recent T+0 / T+50ms / T+150ms Edge Decay Samples')}
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('币对 / 路径', 'Pair / Route')}</th>
                  <th>{t('初始净差价', 'Initial Edge')}</th>
                  <th>{t('50ms / 150ms 残余差价', '50ms / 150ms Edge')}</th>
                </tr>
              </thead>
              <tbody>
                {samples.slice(0, 30).map((sp) => (
                  <tr key={sp.opportunity_id}>
                    <td className="mono muted">{fmtTime(sp.timestamp_ms)}</td>
                    <td className="mono">
                      <strong>{sp.symbol}</strong> · {sp.route_key}
                    </td>
                    <td className="mono">{fmtNum(sp.initial_factor_score_bps, 2)} bps</td>
                    <td className="mono">
                      <span className={sp.survived_50ms ? 'pos' : 'warn-text'}>
                        {fmtNum(sp.edge_after_50ms_bps, 2)} bps
                      </span>{' '}
                      / {fmtNum(sp.edge_after_150ms_bps, 2)} bps
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">{t('各策略实例 50ms 实测存活率', 'Per-Strategy 50ms Survival Telemetry')}</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('策略实例', 'Strategy')}</th>
                <th>{t('算法模型', 'Archetype')}</th>
                <th>{t('50ms 价差存活率', '50ms Survival')}</th>
              </tr>
            </thead>
            <tbody>
              {strategies.length > 0 ? (
                strategies.map((s) => {
                  const pct = parseStrictFiniteNumber(s.alpha_decay_50ms_survival_pct);
                  return (
                    <tr key={s.instance_id}>
                      <td>
                        <strong>{s.name}</strong>
                      </td>
                      <td>{getArchetypeLabel(String(s.archetype || ''), isEn)}</td>
                      <td className="mono pos">
                        {pct !== null ? `${fmtNum(pct, 1)}%` : '—'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={3} className="muted">
                    {t('暂无运行中策略衰减样本', 'No strategy survival samples yet')}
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
