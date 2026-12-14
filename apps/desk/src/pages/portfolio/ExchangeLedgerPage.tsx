/**
 * 观测台脱敏实仓账本与双腿对冲净敞口对账只读单页（`desk-exchange-ledger`）：
 * 100% 对齐 `DeskPublicPosition`、`DeskPublicOrder` 与 `DeskPublicTrade` 编译期白名单 DTO 字段。
 */

import React, { useEffect, useState } from 'react';
import {
  fmtDateTime,
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  liquidationDistance,
  trimQuantityZeros,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function ExchangeLedgerPage({
  initialTab,
  state,
}: {
  initialTab?: string;
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const [sec, setSec] = useState<'positions' | 'orders' | 'trades'>(
    (initialTab as 'positions' | 'orders' | 'trades') || 'positions'
  );
  const ledger = state?.exchange_ledger;

  useEffect(() => {
    if (initialTab === 'positions' || initialTab === 'orders' || initialTab === 'trades') {
      setSec(initialTab);
    }
  }, [initialTab]);

  return (
    <section id="view-desk-exchange-ledger" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="segmented" role="tablist">
        {(
          [
            ['positions', `${t('实时仓位', 'Positions')} (${ledger?.positions?.length ?? 0})`],
            ['orders', `${t('委托订单', 'Orders')} (${ledger?.orders?.length ?? 0})`],
            ['trades', `${t('成交记录', 'Fills')} (${ledger?.trades?.length ?? 0})`],
          ] as const
        ).map(([k, labelTxt]) => (
          <button
            key={k}
            type="button"
            data-sec={k}
            role="tab"
            aria-selected={sec === k}
            className={`seg-btn ${sec === k ? 'is-active' : ''}`}
            onClick={() => setSec(k)}
          >
            {labelTxt}
          </button>
        ))}
      </div>

      {sec === 'positions' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('交易所 / 币对 / 模式', 'Exchange / Pair / Mode')}</th>
                  <th>{t('方向 / 数量 / 名义价值', 'Direction / Qty / Notional')}</th>
                  <th>{t('开仓价 → 标记价', 'Entry → Mark')}</th>
                  <th>{t('强平价 / 距离 / 保证金', 'Liq Price / Dist / Margin')}</th>
                  <th>{t('未实现盈亏 / 累计资金费', 'uPnL / Funding')}</th>
                </tr>
              </thead>
              <tbody id="desk-exl-positions-tbody">
                {(ledger?.positions ?? []).length > 0 ? (
                  (ledger?.positions ?? []).map((p) => {
                    const dist = liquidationDistance(p);
                    return (
                      <tr key={p.uid || `${p.exchange}-${p.account_id || ''}-${p.symbol}-${p.direction}`}>
                        <td className="mono">
                          <strong>{p.exchange.toUpperCase()}</strong> · {p.symbol}{' '}
                          <span className="tag">
                            {p.margin_mode || 'cross'} {p.leverage ? `${trimQuantityZeros(p.leverage)}x` : ''}
                          </span>
                        </td>
                        <td className="mono">
                          {p.direction} · {trimQuantityZeros(p.quantity)} ({fmtUsd(p.notional_usd, 2)})
                        </td>
                        <td className="mono">
                          {fmtUsd(p.entry_price, 4)} → {fmtUsd(p.mark_price, 4)}
                        </td>
                        <td className="mono">
                          {p.liquidation_price != null ? fmtUsd(p.liquidation_price, 4) : '—'}
                          {dist !== null ? ` (${fmtNum(dist, 2)}%)` : ''} ·{' '}
                          {fmtUsd(p.margin_used_usd, 2)}
                        </td>
                        <td className={`mono ${Number(p.unrealized_pnl_usd ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                          {fmtSignedUsd(p.unrealized_pnl_usd, 4)}
                          {p.cumulative_funding_usd != null
                            ? ` / ${fmtSignedUsd(p.cumulative_funding_usd, 4)}`
                            : ''}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('暂无实时合约仓位', 'No live perpetual positions')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {sec === 'orders' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Updated')}</th>
                  <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                  <th>{t('方向 / 类型 / 状态', 'Side / Type / Status')}</th>
                  <th>{t('价格 / 成交量 / 名义金额', 'Price / Filled / Notional')}</th>
                </tr>
              </thead>
              <tbody id="desk-exl-orders-tbody">
                {(ledger?.orders ?? []).length > 0 ? (
                  (ledger?.orders ?? []).map((o) => (
                    <tr key={o.uid || `${o.exchange}-${o.order_id || `${o.symbol}-${o.updated_at_ms}`}`}>
                      <td className="mono muted">{fmtDateTime(o.updated_at_ms)}</td>
                      <td className="mono">
                        <strong>{o.exchange.toUpperCase()}</strong> · {o.symbol}
                      </td>
                      <td className="mono">
                        {o.side.toUpperCase()} {o.order_type ? `(${o.order_type})` : ''} ·{' '}
                        <span className="tag">{o.status}</span>
                      </td>
                      <td className="mono">
                        {fmtUsd(o.avg_fill_price ?? o.price, 4)} · {trimQuantityZeros(o.executed_qty)}/
                        {trimQuantityZeros(o.orig_qty)} ({fmtUsd(o.notional_usd, 2)})
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无交易所委托记录', 'No venue orders synced')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {sec === 'trades' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                  <th>{t('方向 / 价格 / 数量 / 成交额', 'Side / Price / Qty / Quote USD')}</th>
                  <th>{t('手续费 / 已实现盈亏', 'Fee / Realized PnL')}</th>
                </tr>
              </thead>
              <tbody id="desk-exl-trades-tbody">
                {(ledger?.trades ?? []).length > 0 ? (
                  (ledger?.trades ?? []).map((tr) => (
                    <tr key={tr.uid || `${tr.exchange}-${tr.trade_id || `${tr.symbol}-${tr.timestamp_ms}`}`}>
                      <td className="mono muted">{fmtDateTime(tr.timestamp_ms)}</td>
                      <td className="mono">
                        <strong>{tr.exchange.toUpperCase()}</strong> · {tr.symbol}
                      </td>
                      <td className="mono">
                        {tr.side.toUpperCase()} · {fmtUsd(tr.price, 4)} × {trimQuantityZeros(tr.qty)}{' '}
                        ({fmtUsd(tr.quote_qty_usd, 2)})
                      </td>
                      <td className="mono">
                        {trimQuantityZeros(tr.fee)} {tr.fee_asset || ''} ·{' '}
                        <span className={Number(tr.realized_pnl_usd ?? 0) >= 0 ? 'pos' : 'neg'}>
                          {fmtSignedUsd(tr.realized_pnl_usd, 4)}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无交易所成交记录', 'No venue fills synced')}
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
