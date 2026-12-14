/**
 * 实时套利信号瀑布流单页（`adm-opportunities`）：按算法分类与净边际基点虚拟化（`@tanstack/react-virtual`）实时观测跨所机会。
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
import { VirtualTable } from '../../components/VirtualTableBody';
import type { DashboardStatePayload } from '../../types/domain';

export default function OpportunitiesPage({
  state,
}: {
  state: DashboardStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [algoFilter, setAlgoFilter] = useState('all');
  const [symbolFilter, setSymbolFilter] = useState('');

  const opps = state?.recent_opportunities ?? [];
  const filtered = useMemo(() => {
    const q = symbolFilter.trim().toUpperCase();
    return opps.filter((opp) => {
      const algoKey = classifyOpportunityAlgoKey(opp);
      const cat = STRATEGY_ALGO_META[algoKey]?.category;
      const algoOk = algoFilter === 'all' || algoFilter === algoKey || algoFilter === cat;
      if (!algoOk) return false;
      if (!q) return true;
      return (
        String(opp.summary || '').toUpperCase().includes(q) ||
        String(opp.route_key || '').toUpperCase().includes(q)
      );
    });
  }, [opps, algoFilter, symbolFilter]);

  return (
    <section id="view-adm-opportunities" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="segmented">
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
          style={{ maxWidth: 240 }}
          value={symbolFilter}
          onChange={(e) => setSymbolFilter(e.target.value)}
          placeholder={t('按币种检索 (如 BTC / SOL)', 'Filter by symbol...')}
        />
      </div>

      <div className="segmented" style={{ overflowX: 'auto' }}>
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
        <div className="panel-header">
          <span className="panel-title">
            {filtered.length} / {opps.length} {t('条最新信号', 'recent signals')} ·{' '}
            {t('累计捕获: ', 'Total detected: ')}
            {state?.stats?.opportunities_detected ?? '—'}
          </span>
        </div>
        <VirtualTable
          items={filtered}
          colSpan={6}
          emptyMessage={
            opps.length === 0
              ? t('等待实时套利信号...', 'Waiting for live arbitrage signals...')
              : t('没有匹配当前筛选条件的信号', 'No signals match current filters')
          }
          renderHeader={() => (
            <tr>
              <th>{t('时间', 'Time')}</th>
              <th>{t('细分算法', 'Algorithm')}</th>
              <th>{t('套利路径与币对', 'Route Summary')}</th>
              <th>{t('毛差价 / 费用', 'Gross / Fees')}</th>
              <th>{t('扣费净差价', 'Net Edge')}</th>
              <th>{t('名义金额 / 预计净利', 'Notional / Est. Profit')}</th>
            </tr>
          )}
          getRowKey={(opp) => opp.id || `${opp.route_key}-${opp.detected_at_ms}`}
          renderRowCells={(opp) => {
            const algoKey = classifyOpportunityAlgoKey(opp);
            const meta = STRATEGY_ALGO_META[algoKey];
            const notional = opp.notional_usd;
            return (
              <>
                <td className="mono muted">{fmtTime(opp.detected_at_ms)}</td>
                <td>
                  <span className={`tag ${meta?.tag || 'tag-cyan'}`}>
                    {meta ? (isEn ? meta.en : meta.zh) : algoKey}
                  </span>
                </td>
                <td>{opp.summary || opp.route_key}</td>
                <td className="mono muted">
                  {fmtNum(opp.gross_edge_bps, 2)} / -{fmtNum(opp.estimated_fees_bps, 2)} bps
                </td>
                <td className="mono pos">{bpsToPctText(opp.net_edge_bps)}</td>
                <td className="mono pos">
                  {notional != null ? `${fmtUsd(notional, 0)} · ` : ''}
                  {fmtSignedUsd(opp.expected_profit_usd, 4)}
                </td>
              </>
            );
          }}
        />
      </div>
    </section>
  );
}
