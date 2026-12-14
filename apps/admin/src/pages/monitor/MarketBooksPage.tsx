/**
 * 六所实时订单簿深度与 BBO 最优报价矩阵虚拟化单页（`adm-market`）：从 `bids[0]`/`asks[0]` 精确提取买一卖一与中间价点差。
 */

import React, { useMemo, useState } from 'react';
import {
  extractOrderBookTopMetrics,
  fmtNum,
  fmtTime,
  fmtUsd,
  useI18n,
} from '@arb/web-core';
import { VirtualTable } from '../../components/VirtualTableBody';
import type { DashboardStatePayload } from '../../types/domain';

export default function MarketBooksPage({
  state,
}: {
  state: DashboardStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const [instFilter, setInstFilter] = useState<'all' | 'spot' | 'perp'>('all');
  const [query, setQuery] = useState('');

  const books = useMemo(() => {
    const q = query.trim().toUpperCase();
    return (state?.books ?? []).filter((b) => {
      if (instFilter !== 'all' && b.instrument !== instFilter) return false;
      if (q && !b.symbol.toUpperCase().includes(q) && !b.exchange.toUpperCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state?.books, instFilter, query]);

  return (
    <section id="view-adm-market" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="segmented">
          {(
            [
              ['all', t('现货 + 永续', 'Spot + Perp')],
              ['spot', t('仅现货 (Spot)', 'Spot Only')],
              ['perp', t('仅永续 (Perp)', 'Perp Only')],
            ] as const
          ).map(([k, labelTxt]) => (
            <button
              key={k}
              type="button"
              className={`seg-btn ${instFilter === k ? 'is-active' : ''}`}
              onClick={() => setInstFilter(k)}
            >
              {labelTxt}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="nav-search-input mono"
          style={{ maxWidth: 240 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('搜索币对 / 交易所...', 'Search pair / venue...')}
        />
      </div>

      <div className="panel">
        <VirtualTable
          items={books}
          colSpan={6}
          emptyMessage={t('等待实时订单簿推送...', 'Waiting for live orderbooks...')}
          renderHeader={() => (
            <tr>
              <th>{t('交易所', 'Exchange')}</th>
              <th>{t('市场类型', 'Market')}</th>
              <th>{t('币对', 'Symbol')}</th>
              <th>{t('最优买一 (Bid)', 'Best Bid')}</th>
              <th>{t('最优卖一 (Ask)', 'Best Ask')}</th>
              <th>{t('盘口点差 / 更新时间', 'Spread / Updated')}</th>
            </tr>
          )}
          getRowKey={(b) => `${b.exchange}-${b.instrument}-${b.symbol}`}
          renderRowCells={(b) => {
            const top = extractOrderBookTopMetrics(b);
            return (
              <>
                <td className="mono">
                  <strong>{b.exchange.toUpperCase()}</strong>
                </td>
                <td>
                  <span className="tag">{b.instrument.toUpperCase()}</span>
                </td>
                <td className="mono">{b.symbol}</td>
                <td className="mono pos">{fmtUsd(top.bestBid, 4)}</td>
                <td className="mono neg">{fmtUsd(top.bestAsk, 4)}</td>
                <td className="mono muted">
                  {top.spreadBps !== null ? `${fmtNum(top.spreadBps, 2)} bps` : '—'} ·{' '}
                  {fmtTime(b.timestamp_ms)}
                </td>
              </>
            );
          }}
        />
      </div>
    </section>
  );
}
