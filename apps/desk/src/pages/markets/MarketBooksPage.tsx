/**
 * 观测台六所实时 BBO 最优买卖盘口与点差矩阵虚拟化只读单页（`desk-market`）：
 * 从 `OrderBookSnapshot`（`bids[0]`/`asks[0]`）精确提取买一、卖一与中间价点差。
 */

import React, { useMemo, useState } from 'react';
import {
  extractOrderBookTopMetrics,
  fmtNum,
  fmtTime,
  fmtUsd,
  useI18n,
} from '@arb/web-core';
import { DeskVirtualTable } from '../../components/DeskVirtualTableBody';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function MarketBooksPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const [instFilter, setInstFilter] = useState<'all' | 'spot' | 'perp'>('all');
  const books = useMemo(
    () =>
      (state?.books ?? []).filter(
        (b) => instFilter === 'all' || b.instrument.toLowerCase() === instFilter
      ),
    [state?.books, instFilter]
  );

  return (
    <section id="view-desk-market" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div id="seg-book-filter" className="segmented">
        {(
          [
            ['all', t('现货 + 永续盘口', 'All Books')],
            ['spot', t('仅现货', 'Spot')],
            ['perp', t('仅永续', 'Perp')],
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

      <div className="panel">
        <DeskVirtualTable
          items={books}
          colSpan={5}
          emptyMessage={t('等待六所实时盘口数据...', 'Waiting for live orderbooks...')}
          renderHeader={() => (
            <tr>
              <th>{t('交易所 / 类型', 'Exchange / Type')}</th>
              <th>{t('币对', 'Symbol')}</th>
              <th>{t('买一 (Bid)', 'Best Bid')}</th>
              <th>{t('卖一 (Ask)', 'Best Ask')}</th>
              <th>{t('点差 / 更新时间', 'Spread / Time')}</th>
            </tr>
          )}
          getRowKey={(b) => `${b.exchange}-${b.symbol}-${b.instrument}`}
          renderRowCells={(b) => {
            const top = extractOrderBookTopMetrics(b);
            return (
              <>
                <td className="mono">
                  <strong>{b.exchange.toUpperCase()}</strong> · {b.instrument.toUpperCase()}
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
