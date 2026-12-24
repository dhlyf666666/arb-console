/**
 * 单策略详情页分标签账本与执行明细子视图集合：
 * 按单一职责拆分永续实仓表、非稳定币现货库存表、已平仓历史表、策略成交回报表、候选信号表与委托/成交双栏表；
 * 所有未水合/缺失价格与手续费字段统一诚实显示 `'—'`，绝不用 `?? 0` 伪装为 `$0.0000`。
 */

import React from 'react';
import {
  PnlAmount,
  RecordStatus,
  bpsToPctText,
  classifyExecutionKind,
  fmtDateTime,
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  trimQuantityZeros,
  useI18n,
} from '@arb/web-core';
import { sameLedgerPosition } from './LedgerPositions';
import type {
  ArbitrageOpportunity,
  DeskPublicOrder,
  DeskPublicPosition,
  DeskPublicTrade,
  ExchangeId,
  ExecutionReport,
  HedgedPosition,
} from '../../types/domain';

export interface StrategyScopedSpotBalance {
  exchange: ExchangeId;
  asset: string;
  amount?: string | number;
  quantity?: string | number;
  estimated_usd?: string | number;
  usd_value?: string | number;
  is_quote_currency?: boolean;
}

export interface StrategyPositionHistoryRow {
  kind?: string;
  exchange: ExchangeId;
  symbol: string;
  direction?: string;
  closed_qty?: string | number;
  notional_usd?: string | number;
  entry_price?: string | number;
  exit_price?: string | number;
  realized_pnl_usd?: string | number;
  funding_usd?: string | number;
  close_reason?: string;
  opened_at_ms?: number;
  closed_at_ms: number;
}

export interface StrategyLedgerView {
  uses_spot?: boolean;
  uses_perp?: boolean;
  open_hedged_positions?: HedgedPosition[];
  open_perp_positions?: DeskPublicPosition[];
  position_history?: StrategyPositionHistoryRow[];
  spot_balances?: StrategyScopedSpotBalance[];
  order_history?: DeskPublicOrder[];
  trade_history?: DeskPublicTrade[];
  executions?: ExecutionReport[];
}

function fmtOptionalPrice(value: string | number | null | undefined, digits = 4): string {
  const num = parseStrictFiniteNumber(value);
  return num === null ? '—' : `$${fmtNum(num, digits)}`;
}

/** 账本跳转后将同一账户、合约和方向的实仓置顶，明确实际平仓指令的范围。 */
export function StrategyPerps({
  positions,
  source,
  loaded,
  busy,
  isPaperMode,
  onClose,
}: {
  positions: DeskPublicPosition[];
  source?: DeskPublicPosition;
  loaded: boolean;
  busy: boolean;
  isPaperMode?: boolean;
  onClose: (scope: Pick<DeskPublicPosition, 'exchange' | 'symbol'>) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const match = source && positions.find((row) => sameLedgerPosition(row, source));
  const rows = match ? [match, ...positions.filter((row) => row !== match)] : positions;
  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">
          {isPaperMode
            ? t('当前策略虚拟模拟持仓（非交易所实仓）', 'Strategy Virtual Paper Positions (Not Real Venue Positions)')
            : t('当前策略永续实仓', 'Strategy Perpetual Positions')}
        </h3>
        {source && loaded && !match && (
          <span className="tag tag-warning">
            {t('当前策略范围内未找到原仓位', 'Original position not found in scope')} ·{' '}
            {source.account_id} · {source.symbol} {source.direction}
          </span>
        )}
        {source && match && (
          <span className="muted">
            {t(
              '高亮仅用于定位。平仓按策略和市场执行，无法限定账户或方向。',
              'Highlight locates the row. Close applies to the strategy and market across accounts and sides.'
            )}
          </span>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('交易所 / 币对', 'Exchange / Pair')}</th>
              <th>{t('方向 / 数量', 'Side / Qty')}</th>
              <th>{t('未实现盈亏 / 操作', 'uPnL / Action')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((p) => (
                <tr
                  key={p.uid || [p.account_id, p.exchange, p.symbol, p.direction].join('-')}
                  data-ledger-match={p === match || undefined}
                >
                  <td className="mono">
                    {p.exchange.toUpperCase()} · {p.symbol}
                    <div className="muted">{p.account_id}</div>
                  </td>
                  <td className="mono">
                    {p.direction} · {p.quantity}
                  </td>
                  <td className="mono">
                    <PnlAmount value={p.unrealized_pnl_usd} />{' '}
                    <button
                      type="button"
                      className="btn btn-xs btn-danger"
                      disabled={busy}
                      onClick={() => onClose({ exchange: p.exchange, symbol: p.symbol })}
                    >
                      {isPaperMode ? t('虚拟平仓', 'Close Virtual') : t('平仓', 'Close')}
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="muted">
                  {isPaperMode
                    ? t('当前无虚拟模拟持仓', 'No open virtual paper positions')
                    : t('当前无关联永续实仓', 'No open perpetual positions')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染策略范围内的非零非稳定币现货库存并提供单币种变现入口。 */
export function StrategySpotInventory({
  balances,
  busy,
  onSell,
}: {
  balances: StrategyScopedSpotBalance[];
  busy: boolean;
  onSell: (scope: { exchange: ExchangeId; asset: string }) => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{t('当前策略现货库存', 'Strategy Base Spot Inventory')}</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('交易所 / 币种', 'Exchange / Asset')}</th>
              <th>{t('持仓数量', 'Balance')}</th>
              <th>{t('估值 / 操作', 'Est. USD / Action')}</th>
            </tr>
          </thead>
          <tbody>
            {balances.length > 0 ? (
              balances.map((b) => (
                <tr key={`${b.exchange}-${b.asset}`}>
                  <td className="mono">
                    {b.exchange.toUpperCase()} · {b.asset}
                  </td>
                  <td className="mono">{trimQuantityZeros(b.amount ?? b.quantity)}</td>
                  <td className="mono">
                    {fmtUsd(b.estimated_usd ?? b.usd_value, 2)}{' '}
                    <button
                      type="button"
                      className="btn btn-xs"
                      disabled={busy}
                      onClick={() => onSell({ exchange: b.exchange, asset: b.asset })}
                    >
                      {t('卖出', 'Sell')}
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="muted">
                  {t('无非稳定币现货尾仓', 'No base-asset spot inventory')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染策略关联永续/对冲已平仓历史记录表。 */
export function StrategyClosedHistoryTable({
  rows,
}: {
  rows: StrategyPositionHistoryRow[];
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('币对 / 类型', 'Pair / Kind')}</th>
              <th>{t('交易所 / 方向', 'Venue / Side')}</th>
              <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
              <th>{t('开 / 平均价', 'Entry → Exit')}</th>
              <th>{t('平仓原因 / 时间', 'Reason / Closed')}</th>
              <th className="amount">{t('资金费 / 盈亏', 'Funding / PnL')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((row, idx) => (
                <tr key={`${row.exchange}-${row.symbol}-${row.closed_at_ms}-${idx}`}>
                  <td>
                    <strong>{row.symbol}</strong>
                    <div className="muted">
                      {row.kind === 'hedged_spot_perp'
                        ? t('对冲组合', 'Hedge')
                        : t('永续合约', 'Perp')}
                    </div>
                  </td>
                  <td className="mono">
                    {row.exchange.toUpperCase()} · {row.direction || '—'}
                  </td>
                  <td className="mono">
                    {trimQuantityZeros(row.closed_qty)}
                    <div className="muted">{fmtUsd(row.notional_usd)}</div>
                  </td>
                  <td className="mono">
                    {fmtOptionalPrice(row.entry_price)} → {fmtOptionalPrice(row.exit_price)}
                  </td>
                  <td>
                    <div>{row.close_reason || '—'}</div>
                    <div className="mono muted">{fmtDateTime(row.closed_at_ms)}</div>
                  </td>
                  <td className="amount mono">
                    <strong>
                      <PnlAmount value={row.realized_pnl_usd} />
                    </strong>
                    {row.funding_usd != null && parseStrictFiniteNumber(row.funding_usd) !== 0 ? (
                      <div className="muted">
                        {t('资金费', 'Fund')} <PnlAmount value={row.funding_usd} />
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="muted">
                  {t('该策略暂无已平仓历史记录', 'No closed position history for this instance')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染单策略成交与回滚执行回报表。 */
export function StrategyExecutionsTable({
  executions,
}: {
  executions: ExecutionReport[];
}): React.ReactElement {
  const { isEn, t } = useI18n();
  return (
    <div className="panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('时间', 'Time')}</th>
              <th>{t('类型 / 状态', 'Type / Status')}</th>
              <th>{t('执行摘要', 'Summary')}</th>
              <th className="amount">{t('名义金额', 'Notional')}</th>
              <th className="amount">{t('手续费', 'Fee PnL')}</th>
              <th className="amount">{t('净盈亏', 'Realized PnL')}</th>
            </tr>
          </thead>
          <tbody>
            {executions.length > 0 ? (
              executions.map((ex) => {
                const kindBadge = classifyExecutionKind(ex, isEn);
                const legsList = ex.leg_results ?? ex.legs ?? [];
                const legsSummary =
                  legsList.length > 0
                    ? legsList
                        .map(
                          (l) =>
                            `${l.exchange.toUpperCase()} ${l.side.toUpperCase()} @ ${fmtNum(
                              l.avg_fill_price,
                              4
                            )}${l.latency_us ? ` (${l.latency_us}µs)` : ''}`
                        )
                        .join(' · ')
                    : null;
                const feeNum = parseStrictFiniteNumber(ex.total_fees_usd);
                const signedFee = feeNum === null ? null : -feeNum;
                return (
                  <tr key={ex.execution_id}>
                    <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                    <td>
                      <span className={kindBadge.tagClass}>{kindBadge.label}</span>{' '}
                      <RecordStatus value={ex.status} />
                    </td>
                    <td>
                      <div>{ex.summary || legsSummary || ex.strategy}</div>
                      {ex.summary && legsSummary ? (
                        <div className="mono muted">{legsSummary}</div>
                      ) : null}
                    </td>
                    <td className="amount mono">{fmtUsd(ex.notional_usd)}</td>
                    <td className="amount mono">
                      <PnlAmount value={signedFee} />
                    </td>
                    <td className="amount mono">
                      <PnlAmount value={ex.realized_pnl_usd} />
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="muted">
                  {t('该策略暂无近期成交记录', 'No executions recorded for this instance')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染单策略实时候选差价信号表。 */
export function StrategyCandidatesTable({
  candidates,
}: {
  candidates: ArbitrageOpportunity[];
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('时间', 'Time')}</th>
              <th>{t('路径与摘要', 'Route / Summary')}</th>
              <th className="amount">{t('毛差价 / 预估费率', 'Gross / Est. Fee')}</th>
              <th className="amount">{t('扣费净差价', 'Net Edge')}</th>
            </tr>
          </thead>
          <tbody>
            {candidates.length > 0 ? (
              candidates.map((cand) => (
                <tr key={cand.id || `${cand.route_key}-${cand.detected_at_ms}`}>
                  <td className="mono muted">{fmtDateTime(cand.detected_at_ms)}</td>
                  <td>
                    <div>{cand.summary || cand.route_key}</div>
                    {cand.summary ? <div className="mono muted">{cand.route_key}</div> : null}
                  </td>
                  <td className="amount mono">
                    {cand.raw_spread_bps != null ? `${fmtNum(cand.raw_spread_bps, 2)} bps` : '—'}{' '}
                    /{' '}
                    {cand.estimated_cost_bps != null
                      ? `${fmtNum(cand.estimated_cost_bps, 2)} bps`
                      : '—'}
                  </td>
                  <td className="amount mono">
                    {bpsToPctText(cand.edge_estimate?.mean_net_bps ?? cand.factor_score_bps)}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="muted">
                  {t('等待实时差价候选信号...', 'Waiting for live candidate spreads...')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 渲染交易所（或模拟试跑虚拟）成交明细与委托订单双栏网格。 */
export function StrategyOrdersAndTradesGrid({
  trades,
  orders,
  isPaperMode,
}: {
  trades: DeskPublicTrade[];
  orders: DeskPublicOrder[];
  isPaperMode: boolean;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="grid-2">
      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            {isPaperMode
              ? t('模拟虚拟成交明细', 'Paper Virtual Fills')
              : t('交易所真实成交明细', 'Venue Trade Fills')}{' '}
            ({trades.length})
          </h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Time')}</th>
                <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                <th>{t('方向 / 角色', 'Side / Role')}</th>
                <th className="amount">{t('均价 / 数量', 'Price / Qty')}</th>
                <th className="amount">{t('手续费 / 盈亏', 'Fee / PnL')}</th>
              </tr>
            </thead>
            <tbody>
              {trades.length > 0 ? (
                trades.slice(0, 40).map((tr) => (
                  <tr key={`${tr.exchange}-${tr.trade_id}`}>
                    <td className="mono muted">{fmtDateTime(tr.timestamp_ms)}</td>
                    <td className="mono">
                      {tr.exchange.toUpperCase()} · {tr.symbol}
                    </td>
                    <td className="mono">
                      {tr.side.toUpperCase()}
                      {tr.role ? (
                        <span className="tag" style={{ marginLeft: 6 }}>
                          {tr.role}
                        </span>
                      ) : null}
                    </td>
                    <td className="amount mono">
                      {fmtOptionalPrice(tr.price)} · {trimQuantityZeros(tr.qty)}
                    </td>
                    <td className="amount mono">
                      <div>
                        {tr.fee != null ? `${fmtNum(tr.fee, 5)} ${tr.fee_asset || 'USD'}` : '—'}
                      </div>
                      {tr.realized_pnl_usd != null ? (
                        <div>
                          <PnlAmount value={tr.realized_pnl_usd} />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="muted">
                    {t('暂无近期交易所成交明细', 'No recent venue trade fills')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            {isPaperMode
              ? t('模拟虚拟委托订单', 'Paper Virtual Orders')
              : t('交易所委托订单', 'Venue Orders')}{' '}
            ({orders.length})
          </h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Updated')}</th>
                <th>{t('交易所 / 币对', 'Venue / Pair')}</th>
                <th>{t('方向 / 状态', 'Side / Status')}</th>
                <th className="amount">{t('均价 / 数量', 'Price / Qty')}</th>
              </tr>
            </thead>
            <tbody>
              {orders.length > 0 ? (
                orders.slice(0, 40).map((o) => (
                  <tr key={`${o.exchange}-${o.order_id || `${o.symbol}-${o.updated_at_ms}`}`}>
                    <td className="mono muted">{fmtDateTime(o.updated_at_ms)}</td>
                    <td className="mono">
                      {o.exchange.toUpperCase()} · {o.symbol}
                    </td>
                    <td className="mono">
                      {o.side.toUpperCase()} · <span className="tag">{o.status}</span>
                    </td>
                    <td className="amount mono">
                      {fmtOptionalPrice(o.avg_fill_price ?? o.price)} · {o.executed_qty}/
                      {o.orig_qty}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('暂无近期交易所委托记录', 'No recent venue orders')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
