/**
 * 观测台实时跨所套利机会信号流虚拟化只读单页（`desk-opportunities`）。
 */

import React, { useMemo, useState } from 'react';
import {
  bpsToPctText,
  classifyOpportunityAlgoKey,
  fmtNum,
  fmtSignedUsd,
  fmtTime,
  fmtUsd,
  STRATEGY_ALGO_META,
  useI18n,
} from '@arb/web-core';
import { DeskVirtualTable } from '../../components/DeskVirtualTableBody';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function OpportunitiesPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [algoFilter, setAlgoFilter] = useState('all');
  const [symQuery, setSymQuery] = useState('');
  const opps = state?.recent_opportunities ?? [];

  const filtered = useMemo(() => {
    const q = symQuery.trim().toUpperCase();
    return opps.filter((o) => {
      const key = classifyOpportunityAlgoKey(o);
      const cat = STRATEGY_ALGO_META[key]?.category;
      const okAlgo = algoFilter === 'all' || algoFilter === key || algoFilter === cat;
      if (!okAlgo) return false;
      if (!q) return true;
      return (
        String(o.summary || '').toUpperCase().includes(q) ||
        String(o.route_key || '').toUpperCase().includes(q)
      );
    });
  }, [opps, algoFilter, symQuery]);

  return (
    <section id="view-desk-opportunities" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div id="seg-opp-cat" className="segmented">
          {[
            ['all', t('全部 17 大算法', 'All 17 Algos')],
            ['cat_spread', t('跨所价差', 'Spread')],
            ['cat_funding', t('资金费率', 'Funding')],
            ['cat_cycle', t('环路与插针', 'Cycle & Sniper')],
            ['cat_quant', t('量化与 AI', 'Quant & AI')],
          ].map(([k, labelTxt]) => (
            <button
              key={k}
              type="button"
              className={`seg-btn ${algoFilter === k ? 'is-active' : ''}`}
              onClick={() => setAlgoFilter(k)}
            >
              {labelTxt}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="nav-search-input mono"
          style={{ maxWidth: 220 }}
          value={symQuery}
          onChange={(e) => setSymQuery(e.target.value)}
          placeholder={t('筛选币种...', 'Filter symbol...')}
        />
      </div>

      <div id="seg-opp-filter" className="segmented" style={{ overflowX: 'auto' }}>
        {Object.entries(STRATEGY_ALGO_META).map(([key, meta]) => (
          <button
            key={key}
            type="button"
            className={`seg-btn ${algoFilter === key ? 'is-active' : ''}`}
            onClick={() => setAlgoFilter(key)}
          >
            {isEn ? meta.en : meta.zh}
          </button>
        ))}
      </div>

      <div className="panel">
        <DeskVirtualTable
          items={filtered}
          colSpan={5}
          emptyMessage={t('等待实时套利信号...', 'Waiting for live arbitrage signals...')}
          renderHeader={() => (
            <tr>
              <th>{t('时间', 'Time')}</th>
              <th>{t('细分算法', 'Algorithm')}</th>
              <th>{t('套利路径', 'Route')}</th>
              <th>{t('因子分 / 校准均值', 'Factor / Calibrated Edge')}</th>
              <th>{t('名义金额 / 校准期望', 'Notional / Calibrated EV')}</th>
            </tr>
          )}
          getRowKey={(opp) => opp.id || `${opp.route_key}-${opp.detected_at_ms}`}
          renderRowCells={(opp) => {
            const key = classifyOpportunityAlgoKey(opp);
            const meta = STRATEGY_ALGO_META[key];
            const notional = opp.notional_usd;
            const est = opp.edge_estimate;
            return (
              <>
                <td className="mono muted">{fmtTime(opp.detected_at_ms)}</td>
                <td>
                  <span className={`tag ${meta?.tag || 'tag-cyan'}`}>
                    {meta ? (isEn ? meta.en : meta.zh) : key}
                  </span>
                </td>
                <td>{opp.summary || opp.route_key}</td>
                <td className="mono pos">
                  {bpsToPctText(est?.mean_net_bps ?? opp.factor_score_bps)}
                  {est ? (
                    <div className="muted" style={{ fontSize: 11 }}>
                      LB {fmtNum(est.lower_net_bps, 2)} bps · {est.model_id}
                    </div>
                  ) : null}
                </td>
                <td className="mono">
                  {notional != null ? `${fmtUsd(notional, 0)} · ` : ''}
                  {est && opp.calibrated_ev_usd != null ? (
                    <span className="pos">{fmtSignedUsd(opp.calibrated_ev_usd, 4)}</span>
                  ) : (
                    <span className="tag tag-warning">{t('未校准因子', 'Uncalibrated')}</span>
                  )}
                </td>
              </>
            );
          }}
        />
      </div>
    </section>
  );
}
