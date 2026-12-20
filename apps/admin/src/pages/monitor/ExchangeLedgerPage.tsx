/**
 * 六所实仓现金账本与双腿对账单页（`adm-exchange-ledger`）：主网 30 天现金损益、BigInt 零精度损失净敞口核对。
 */

import React, { useMemo, useState } from 'react';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { computeRealizedCashLedger, fmtDateTime, fmtNum, useI18n, LedgerRecords } from '@arb/web-core';
import type { AdminExchangeLedgerView, DashboardStatePayload, DeskPublicPosition } from '../../types/domain';
import { LedgerPositions } from './LedgerPositions';

/** 展示实仓账本，手动同步始终覆盖全部启用账户。 */
export default function ExchangeLedgerPage({
  state,
  apiConfig,
  onRefreshGlobal,
  onOpenStrategyDetail,
  onToast,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onRefreshGlobal: () => Promise<void>;
  onOpenStrategyDetail: (instanceId: string, position: DeskPublicPosition) => void;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [syncing, setSyncing] = useState(false);

  const ledger = state?.exchange_ledger;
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

  return (
    <LedgerRecords id="view-adm-exchange-ledger" ledger={ledger}
      actions={
        <button type="button" className="btn btn-xs btn-tinted" disabled={syncing} onClick={triggerSync}>
          {syncing ? t('同步中…', 'Syncing…') : t('同步全部账户', 'Sync all accounts')}
        </button>
      }
      summary={<LedgerSummary ledger={ledger} />}
      positions={rows => (
        <LedgerPositions positions={rows} state={state} apiConfig={apiConfig} onOpenStrategyDetail={onOpenStrategyDetail} />
      )}
      orders={rows => <Orders orders={rows} />}
      trades={rows => <Trades trades={rows} />} />
  );
}

/** 账本总计覆盖全部账户，和下方筛选后的记录数分开显示。 */
function LedgerSummary({ ledger }: { ledger?: AdminExchangeLedgerView }) {
  const { t, isEn } = useI18n();
  const cash = useMemo(() => computeRealizedCashLedger(ledger, isEn), [ledger, isEn]);
  return (
    <details className="records-summary">
      <summary>
        <span>{t('全部账户汇总', 'All accounts')}</span>
        <span>{t('主网永续净盈亏', 'Mainnet perp net PnL')} <strong className={cash.netTone}>{cash.netText}</strong></span>
        <span>{t('最近同步', 'Last sync')} {fmtDateTime(ledger?.last_synced_at_ms)}</span>
      </summary>
      <div>
        <span>{t('合约持仓', 'Positions')} {ledger?.open_positions_count ?? ledger?.positions?.length ?? '—'}</span>
        <span>{t('当前挂单', 'Open orders')} {ledger?.open_orders_count ?? '—'}</span>
        <span>{t('历史委托', 'Total orders')} {ledger?.total_orders_count ?? ledger?.orders?.length ?? '—'}</span>
        <span>{t('逐笔成交', 'Fills')} {ledger?.total_trades_count ?? ledger?.trades?.length ?? '—'}</span>
        <span>{cash.breakdownText}</span>
      </div>
    </details>
  );
}

/** 展示当前页的交易所委托。 */
function Orders({ orders }: { orders: NonNullable<AdminExchangeLedgerView['orders']>[number][] }) {
  const { t } = useI18n();
  return (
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
            orders.map((o) => (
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
  );
}

/** 展示当前页的交易所逐笔成交。 */
function Trades({ trades }: { trades: NonNullable<AdminExchangeLedgerView['trades']>[number][] }) {
  const { t } = useI18n();
  return (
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
            trades.map((tr) => (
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
  );
}
