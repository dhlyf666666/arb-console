/**
 * 六所实仓现金账本与双腿对账单页（`adm-exchange-ledger`）：主网 30 天现金损益、BigInt 零精度损失净敞口核对。
 */

import React, { useEffect, useMemo, useState } from 'react';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { useI18n } from '@arb/web-core';
import type { DashboardStatePayload } from '../../types/domain';
import { fmtDateTime, fmtNum } from '@arb/web-core';
import { computeRealizedCashLedger } from '@arb/web-core';

export default function ExchangeLedgerPage({
  initialTab,
  state,
  apiConfig,
  onRefreshGlobal,
  onToast,
}: {
  initialTab?: string;
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onRefreshGlobal: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [section, setSection] = useState<'positions' | 'orders' | 'trades'>(
    (initialTab as 'positions' | 'orders' | 'trades') || 'positions'
  );
  const [venueFilter, setVenueFilter] = useState('all');
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (initialTab === 'positions' || initialTab === 'orders' || initialTab === 'trades') {
      setSection(initialTab);
    }
  }, [initialTab]);

  const ledger = state?.exchange_ledger;
  const cashSummary = useMemo(
    () => computeRealizedCashLedger(ledger, isEn),
    [ledger, isEn]
  );

  const triggerSync = async () => {
    setSyncing(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/exchange-ledger/sync', {
        method: 'POST',
      });
      onToast(t('已向全部启用账户下发实时账本同步', 'Triggered live exchange ledger sync'));
      await onRefreshGlobal();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncing(false);
    }
  };

  const positions = (ledger?.positions ?? []).filter(
    (p) => venueFilter === 'all' || String(p.exchange).toLowerCase() === venueFilter
  );
  const orders = (ledger?.orders ?? []).filter(
    (o) => venueFilter === 'all' || String(o.exchange).toLowerCase() === venueFilter
  );
  const trades = (ledger?.trades ?? []).filter(
    (tr) => venueFilter === 'all' || String(tr.exchange).toLowerCase() === venueFilter
  );

  return (
    <section id="view-adm-exchange-ledger" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('主网永续结算净盈亏', 'Mainnet Perp Realized Net')}</span>
          <div className={`kpi-value ${cashSummary.netTone}`}>{cashSummary.netText}</div>
          <div className="kpi-sub">{cashSummary.breakdownText}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('同步在途合约仓位', 'Synced Open Positions')}</span>
          <div className="kpi-value">{ledger?.open_positions_count ?? positions.length}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('当前挂单 / 历史委托', 'Open / Total Orders')}</span>
          <div className="kpi-value">
            {ledger?.open_orders_count ?? 0} / {ledger?.total_orders_count ?? orders.length}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('逐笔成交明细条数', 'Synced Fills')}</span>
          <div className="kpi-value">{ledger?.total_trades_count ?? trades.length}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="segmented">
          {(
            [
              ['positions', `${t('实时仓位', 'Positions')} (${positions.length})`],
              ['orders', `${t('委托订单', 'Orders')} (${orders.length})`],
              ['trades', `${t('成交记录', 'Trades')} (${trades.length})`],
            ] as const
          ).map(([k, labelTxt]) => (
            <button
              key={k}
              type="button"
              data-sec={k}
              className={`seg-btn ${section === k ? 'is-active' : ''}`}
              onClick={() => setSection(k)}
            >
              {labelTxt}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <select
            className="nav-search-input"
            value={venueFilter}
            onChange={(e) => setVenueFilter(e.target.value)}
          >
            <option value="all">{t('全部交易所', 'All Exchanges')}</option>
            {['binance', 'okx', 'bybit', 'hyperliquid', 'hotcoin', 'astralx'].map((ex) => (
              <option key={ex} value={ex}>
                {ex.toUpperCase()}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-xs btn-primary"
            disabled={syncing}
            onClick={triggerSync}
          >
            {syncing ? t('同步中...', 'Syncing...') : t('立即同步交易所账本', 'Sync Now')}
          </button>
        </div>
      </div>

      {section === 'positions' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('账户 / 交易所', 'Account / Exchange')}</th>
                  <th>{t('币对 / 方向', 'Symbol / Side')}</th>
                  <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
                  <th>{t('开仓价 → 标记价', 'Entry → Mark')}</th>
                  <th>{t('杠杆 / 强平价', 'Leverage / Liq')}</th>
                  <th>{t('浮动盈亏', 'Unrealized PnL')}</th>
                </tr>
              </thead>
              <tbody id="adm-exl-positions-tbody">
                {positions.length > 0 ? (
                  positions.map((p) => (
                    <tr key={p.uid || `${p.exchange}-${p.account_id || ''}-${p.symbol}-${p.direction}`}>
                      <td className="mono">
                        <strong>{String(p.exchange).toUpperCase()}</strong>
                        {p.account_id ? <div className="muted">{p.account_id}</div> : null}
                      </td>
                      <td>
                        <strong>{p.symbol}</strong>{' '}
                        <span className={`tag ${p.direction === 'LONG' ? 'tag-positive' : 'tag-cyan'}`}>
                          {p.direction}
                        </span>
                      </td>
                      <td className="mono">
                        {p.quantity} (${fmtNum(p.notional_usd ?? 0, 2)})
                      </td>
                      <td className="mono">
                        ${fmtNum(p.entry_price, 4)} → ${fmtNum(p.mark_price, 4)}
                      </td>
                      <td className="mono">
                        {p.leverage ?? 1}× · {p.liquidation_price ? `$${fmtNum(p.liquidation_price, 4)}` : '—'}
                      </td>
                      <td className={`mono ${Number(p.unrealized_pnl_usd ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                        ${fmtNum(p.unrealized_pnl_usd ?? 0, 4)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('当前无交易所同步实仓', 'No live exchange positions')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {section === 'orders' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('更新时间', 'Updated')}</th>
                  <th>{t('账户 / 交易所', 'Account / Venue')}</th>
                  <th>{t('币对 / 方向', 'Pair / Side')}</th>
                  <th>{t('委托价 / 成交均价', 'Price / Avg')}</th>
                  <th>{t('已成 / 委托量', 'Filled / Orig')}</th>
                  <th>{t('状态', 'Status')}</th>
                </tr>
              </thead>
              <tbody id="adm-exl-orders-tbody">
                {orders.length > 0 ? (
                  orders.slice(0, 100).map((o) => (
                    <tr key={o.uid || `${o.exchange}-${o.account_id || ''}-${o.order_id || `${o.symbol}-${o.updated_at_ms}`}`}>
                      <td className="mono muted">{fmtDateTime(o.updated_at_ms || o.created_at_ms)}</td>
                      <td className="mono">
                        {String(o.exchange).toUpperCase()} · {o.account_id || '—'}
                      </td>
                      <td>
                        <strong>{o.symbol}</strong> · {String(o.side).toUpperCase()}
                      </td>
                      <td className="mono">
                        ${fmtNum(o.price, 4)} / ${fmtNum(o.avg_fill_price, 4)}
                      </td>
                      <td className="mono">
                        {o.executed_qty} / {o.orig_qty}
                      </td>
                      <td>
                        <span className="tag">{o.status}</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('暂无委托订单', 'No synced orders')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {section === 'trades' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('成交时间', 'Time')}</th>
                  <th>{t('账户 / 交易所', 'Account / Venue')}</th>
                  <th>{t('币对 / 角色', 'Pair / Role')}</th>
                  <th>{t('成交价 × 数量', 'Price × Qty')}</th>
                  <th>{t('手续费', 'Fee')}</th>
                  <th>{t('平仓盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody id="adm-exl-trades-tbody">
                {trades.length > 0 ? (
                  trades.slice(0, 100).map((tr) => (
                    <tr key={tr.uid || `${tr.exchange}-${tr.account_id || ''}-${tr.trade_id || `${tr.symbol}-${tr.timestamp_ms}`}`}>
                      <td className="mono muted">{fmtDateTime(tr.timestamp_ms)}</td>
                      <td className="mono">
                        {String(tr.exchange).toUpperCase()} · {tr.account_id || '—'}
                      </td>
                      <td>
                        <strong>{tr.symbol}</strong> · {String(tr.side).toUpperCase()} ({tr.role || '—'})
                      </td>
                      <td className="mono">
                        ${fmtNum(tr.price, 4)} × {tr.qty}
                      </td>
                      <td className="mono">
                        {fmtNum(tr.fee, 5)} {tr.fee_asset}
                      </td>
                      <td className={`mono ${Number(tr.realized_pnl_usd) >= 0 ? 'pos' : 'neg'}`}>
                        ${fmtNum(tr.realized_pnl_usd, 4)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('暂无成交明细', 'No synced fills')}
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
