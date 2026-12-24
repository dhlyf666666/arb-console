/**
 * 全部策略明细 7 维专用只读表格组件（Admin 与 Desk 共享）：
 * 为「当前持仓 / 成交与回滚 / 仓位历史 / 委托订单 / 交易所成交 / 候选差价 / 现货余额」
 * 提供各自语义完整的表头与数值对齐，并通过 `<table key={tab}>` 彻底杜绝切页 DOM 错位。
 */

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { ExecutionLegResult } from '../types/shared';
import {
  fmtDateTime,
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  trimQuantityZeros,
} from '../utils/format';
import {
  recordRowKey,
  type AttributedBalanceRow,
  type AttributedCandidateRow,
  type AttributedExecutionRow,
  type AttributedOrderRow,
  type AttributedPositionRow,
  type AttributedTradeRow,
  type ClosedPositionRow,
  type StrategyRecordTabKey,
} from '../utils/recordsEngine';
import { PnlAmount } from './PnlAmount';
import { RecordStatus } from './RecordStatus';

const SUB_STYLE: React.CSSProperties = { fontSize: 'var(--text-caption-1)' };
const RIGHT_ALIGN: React.CSSProperties = { textAlign: 'right' };

export interface StrategyRecordsTableProps {
  tab: StrategyRecordTabKey;
  rows: ReadonlyArray<Record<string, unknown>>;
  strategyNameMap: ReadonlyMap<string, string>;
  showStrategyColumn?: boolean;
  onSelectStrategy?: (instanceId: string) => void;
}

/** 格式化方向标签（多/空、买/卖），同时保留语义色与文字。 */
function DirectionBadge({ value }: { value: unknown }): React.ReactElement {
  const { t } = useI18n();
  const norm = String(value ?? '').toUpperCase();
  if (norm === 'LONG' || norm === 'BUY') {
    const label = norm === 'LONG' ? t('做多 LONG', 'LONG') : t('买入 BUY', 'BUY');
    return <span className="tag tag-positive">{label}</span>;
  }
  if (norm === 'SHORT' || norm === 'SELL') {
    const label = norm === 'SHORT' ? t('做空 SHORT', 'SHORT') : t('卖出 SELL', 'SELL');
    return <span className="tag tag-negative">{label}</span>;
  }
  return <span className="tag">{norm || '—'}</span>;
}

/** 格式化价格，保留有效精度而非截断为 2 位小数。 */
function fmtPrice(value: unknown): string {
  const n = parseStrictFiniteNumber(value);
  if (n === null || n === 0) return '—';
  if (Math.abs(n) >= 1000) return `$${fmtNum(n, 2)}`;
  if (Math.abs(n) >= 1) return `$${fmtNum(n, 4)}`;
  return `$${trimQuantityZeros(value)}`;
}

/** 渲染关联策略名称列，支持点击跳转到策略详情。 */
function StrategyCell({
  ids,
  strategyNameMap,
  onSelectStrategy,
}: {
  ids?: string[];
  strategyNameMap: ReadonlyMap<string, string>;
  onSelectStrategy?: (instanceId: string) => void;
}): React.ReactElement {
  const { t } = useI18n();
  if (!ids || ids.length === 0) {
    return <span className="muted">{t('未归属', 'Unassigned')}</span>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {ids.map((id) => {
        const label = strategyNameMap.get(id) || id;
        if (!onSelectStrategy) {
          return (
            <span key={id} title={id}>
              {label}
            </span>
          );
        }
        return (
          <button
            key={id}
            type="button"
            className="live-name"
            title={id}
            style={{ justifyContent: 'flex-start', padding: 0 }}
            onClick={() => onSelectStrategy(id)}
          >
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 空表占位行。 */
function EmptyRow({ colSpan }: { colSpan: number }): React.ReactElement {
  const { t } = useI18n();
  return (
    <tr>
      <td colSpan={colSpan} className="muted" style={{ textAlign: 'center', padding: '24px 12px' }}>
        {t('暂无匹配明细记录', 'No matching records')}
      </td>
    </tr>
  );
}

/** 渲染「当前持仓」明细表。 */
function PositionsTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedPositionRow[];
  const colSpan = showStrategyColumn ? 7 : 6;
  return (
    <table key="positions">
      <thead>
        <tr>
          <th>{t('币对 / 类型', 'Pair / Type')}</th>
          <th>{t('交易所 / 方向', 'Venue / Side')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th style={RIGHT_ALIGN}>{t('持仓数量 / 名义价值', 'Qty / Notional')}</th>
          <th style={RIGHT_ALIGN}>{t('开仓均价 → 标记价', 'Entry → Mark')}</th>
          <th>{t('强平价 / 状态', 'Liq / Status')}</th>
          <th style={RIGHT_ALIGN}>{t('浮动盈亏 (USD)', 'Unrealized PnL')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => {
            const isHedged =
              row.status === 'hedged' ||
              row.status === 'pending_sync' ||
              Boolean(row.details);
            const qty = isHedged ? row.base_qty : row.quantity;
            const entry = isHedged ? row.entry_perp_price ?? row.entry_spot_price : row.entry_price;
            const mark = isHedged ? row.current_perp_price ?? row.current_spot_price : row.mark_price;
            const liq = isHedged ? row.perp_liquidation_price : row.liquidation_price;
            const pnl = isHedged ? row.net_pnl_usd : row.unrealized_pnl_usd;
            const venueText = isHedged && row.short_exchange
              ? `${String(row.exchange ?? '').toUpperCase()} / ${String(row.short_exchange).toUpperCase()}`
              : String(row.exchange ?? '').toUpperCase();
            const statusKey =
              row.reconciliation_status && row.reconciliation_status !== 'verified'
                ? row.reconciliation_status
                : row.status;
            return (
              <tr key={`positions-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
                <td>
                  <strong>{row.symbol || '—'}</strong>
                  <div className="muted mono" style={SUB_STYLE}>
                    {isHedged
                      ? t('对冲组合', 'Hedged')
                      : `${String(row.instrument ?? 'perp').toUpperCase()}${row.leverage ? ` · ${row.leverage}x` : ''}`}
                  </div>
                </td>
                <td>
                  <div className="mono">{venueText || '—'}</div>
                  <div style={{ marginTop: 2 }}>
                    {isHedged ? <RecordStatus value="hedged" /> : <DirectionBadge value={row.direction} />}
                  </div>
                </td>
                {showStrategyColumn ? (
                  <td>
                    <StrategyCell
                      ids={row.strategy_ids}
                      strategyNameMap={strategyNameMap}
                      onSelectStrategy={onSelectStrategy}
                    />
                  </td>
                ) : null}
                <td className="mono" style={RIGHT_ALIGN}>
                  <div>{trimQuantityZeros(qty)}</div>
                  <div className="muted" style={SUB_STYLE}>{fmtUsd(row.notional_usd)}</div>
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <div>{fmtPrice(entry)}</div>
                  <div className="muted" style={SUB_STYLE}>→ {fmtPrice(mark)}</div>
                </td>
                <td>
                  <div className="mono">{fmtPrice(liq)}</div>
                  <div style={{ marginTop: 2 }}>
                    <RecordStatus value={statusKey} />
                  </div>
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <PnlAmount value={pnl} />
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

/** 格式化单条执行腿摘要。 */
function formatExecutionLeg(leg: ExecutionLegResult): string {
  const venue = String(leg.exchange ?? '').toUpperCase();
  const side = String(leg.side ?? '').toUpperCase();
  const qty = trimQuantityZeros(leg.filled_qty);
  const price = fmtPrice(leg.avg_fill_price);
  const prefix = leg.is_rollback ? '[回滚] ' : '';
  return `${prefix}${venue} ${side} ${qty} @ ${price}`;
}

/** 渲染「成交与回滚」明细表。 */
function ExecutionsTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedExecutionRow[];
  const colSpan = showStrategyColumn ? 7 : 6;
  return (
    <table key="executions">
      <thead>
        <tr>
          <th>{t('执行时间', 'Time')}</th>
          <th>{t('币对 / 交易所', 'Pair / Venue')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th>{t('各腿成交明细', 'Leg Fills')}</th>
          <th style={RIGHT_ALIGN}>{t('名义金额 / 耗时', 'Notional / Latency')}</th>
          <th style={RIGHT_ALIGN}>{t('手续费', 'Fees')}</th>
          <th style={RIGHT_ALIGN}>{t('状态 / 实现盈亏', 'Status / PnL')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => {
            const legs = [...(row.legs ?? row.leg_results ?? []), ...(row.rollback_results ?? [])];
            const symbol = row.symbol || legs[0]?.symbol || '—';
            const venues = [...new Set(legs.map((l) => String(l.exchange ?? '').toUpperCase()).filter(Boolean))];
            return (
              <tr key={`executions-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
                <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                  <div>{fmtDateTime(row.timestamp_ms)}</div>
                  <div className="muted" style={SUB_STYLE}>{row.strategy || '—'}</div>
                </td>
                <td>
                  <strong>{symbol}</strong>
                  <div className="muted mono" style={SUB_STYLE}>{venues.join(' × ') || '—'}</div>
                </td>
                {showStrategyColumn ? (
                  <td>
                    <StrategyCell
                      ids={row.strategy_ids}
                      strategyNameMap={strategyNameMap}
                      onSelectStrategy={onSelectStrategy}
                    />
                  </td>
                ) : null}
                <td className="mono">
                  {legs.length > 0 ? (
                    legs.map((leg, lIdx) => (
                      <div key={lIdx} style={lIdx > 0 ? SUB_STYLE : undefined}>
                        {formatExecutionLeg(leg)}
                      </div>
                    ))
                  ) : (
                    <span>{row.summary || row.notes || '—'}</span>
                  )}
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <div>{fmtUsd(row.notional_usd)}</div>
                  <div className="muted" style={SUB_STYLE}>
                    {row.total_latency_us ? `${fmtNum(row.total_latency_us / 1000, 1)} ms` : '—'}
                  </div>
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  {fmtUsd(row.total_fees_usd, 4)}
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <div><PnlAmount value={row.realized_pnl_usd} /></div>
                  <div style={{ marginTop: 2 }}><RecordStatus value={row.status} /></div>
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

/** 渲染「仓位历史」明细表。 */
function HistoryTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as ClosedPositionRow[];
  const colSpan = showStrategyColumn ? 8 : 7;
  return (
    <table key="history">
      <thead>
        <tr>
          <th>{t('平仓时间', 'Closed At')}</th>
          <th>{t('币对 / 来源', 'Pair / Source')}</th>
          <th>{t('交易所 / 方向', 'Venue / Side')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th style={RIGHT_ALIGN}>{t('平仓数量 / 名义价值', 'Qty / Notional')}</th>
          <th style={RIGHT_ALIGN}>{t('开仓价 → 平仓价', 'Entry → Exit')}</th>
          <th>{t('平仓原因', 'Close Reason')}</th>
          <th style={RIGHT_ALIGN}>{t('已实现盈亏 (USD)', 'Realized PnL')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => {
            const isHedged = row.status === 'hedged';
            const qty = isHedged ? row.base_qty : row.closed_qty;
            const entry = isHedged ? row.entry_perp_price ?? row.entry_spot_price : row.entry_price;
            const exit = isHedged ? row.current_perp_price ?? row.current_spot_price : row.exit_price;
            const pnl = isHedged ? row.net_pnl_usd : row.realized_pnl_usd;
            const venueText = isHedged && row.short_exchange
              ? `${String(row.exchange ?? '').toUpperCase()} / ${String(row.short_exchange).toUpperCase()}`
              : String(row.exchange ?? '').toUpperCase();
            return (
              <tr key={`history-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
                <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                  {fmtDateTime(row.closed_at_ms)}
                </td>
                <td>
                  <strong>{row.symbol || '—'}</strong>
                  <div style={{ marginTop: 2 }}><RecordStatus value={row.status} /></div>
                </td>
                <td>
                  <div className="mono">{venueText || '—'}</div>
                  <div style={{ marginTop: 2 }}>
                    {isHedged ? (
                      <span className="muted" style={SUB_STYLE}>{t('双腿对冲', 'Dual-Leg')}</span>
                    ) : (
                      <DirectionBadge value={row.direction} />
                    )}
                  </div>
                </td>
                {showStrategyColumn ? (
                  <td>
                    <StrategyCell
                      ids={row.strategy_ids}
                      strategyNameMap={strategyNameMap}
                      onSelectStrategy={onSelectStrategy}
                    />
                  </td>
                ) : null}
                <td className="mono" style={RIGHT_ALIGN}>
                  <div>{trimQuantityZeros(qty)}</div>
                  <div className="muted" style={SUB_STYLE}>{fmtUsd(row.notional_usd)}</div>
                </td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <div>{fmtPrice(entry)}</div>
                  <div className="muted" style={SUB_STYLE}>→ {fmtPrice(exit)}</div>
                </td>
                <td className="muted">{row.close_reason || '—'}</td>
                <td className="mono" style={RIGHT_ALIGN}>
                  <PnlAmount value={pnl} />
                </td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

/** 渲染「委托订单」明细表。 */
function OrdersTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedOrderRow[];
  const colSpan = showStrategyColumn ? 8 : 7;
  return (
    <table key="orders">
      <thead>
        <tr>
          <th>{t('更新时间', 'Updated')}</th>
          <th>{t('币对 / 市场', 'Pair / Market')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th>{t('方向 / 类型', 'Side / Type')}</th>
          <th style={RIGHT_ALIGN}>{t('委托价 / 成交均价', 'Limit / Avg Fill')}</th>
          <th style={RIGHT_ALIGN}>{t('已成 / 委托数量', 'Filled / Orig Qty')}</th>
          <th>{t('委托单号', 'Order ID')}</th>
          <th>{t('状态', 'Status')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => (
            <tr key={`orders-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
              <td className="mono" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(row.updated_at_ms)}</td>
              <td>
                <strong>{row.symbol || '—'}</strong>
                <div className="muted mono" style={SUB_STYLE}>
                  {String(row.exchange ?? '').toUpperCase()} · {String(row.instrument ?? '').toUpperCase()}
                </div>
              </td>
              {showStrategyColumn ? (
                <td>
                  <StrategyCell
                    ids={row.strategy_ids}
                    strategyNameMap={strategyNameMap}
                    onSelectStrategy={onSelectStrategy}
                  />
                </td>
              ) : null}
              <td>
                <DirectionBadge value={row.side} />
                <div className="muted mono" style={{ ...SUB_STYLE, marginTop: 2 }}>
                  {row.order_type || '—'}{row.reduce_only ? ' · RO' : ''}
                </div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div>{fmtPrice(row.price)}</div>
                <div className="muted" style={SUB_STYLE}>{fmtPrice(row.avg_fill_price)}</div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div>{trimQuantityZeros(row.executed_qty)} / {trimQuantityZeros(row.orig_qty)}</div>
                <div className="muted" style={SUB_STYLE}>{fmtUsd(row.notional_usd)}</div>
              </td>
              <td className="mono muted" style={SUB_STYLE} title={row.client_order_id || row.order_id}>
                {row.order_id || '—'}
              </td>
              <td><RecordStatus value={row.status} /></td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** 渲染「交易所成交」明细表。 */
function TradesTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedTradeRow[];
  const colSpan = showStrategyColumn ? 8 : 7;
  return (
    <table key="trades">
      <thead>
        <tr>
          <th>{t('成交时间', 'Time')}</th>
          <th>{t('币对 / 市场', 'Pair / Market')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th>{t('方向 / 角色', 'Side / Role')}</th>
          <th style={RIGHT_ALIGN}>{t('成交均价', 'Price')}</th>
          <th style={RIGHT_ALIGN}>{t('成交数量 / 成交额', 'Qty / Value')}</th>
          <th style={RIGHT_ALIGN}>{t('手续费', 'Fee')}</th>
          <th style={RIGHT_ALIGN}>{t('实现盈亏 (USD)', 'Realized PnL')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => (
            <tr key={`trades-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
              <td className="mono" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(row.timestamp_ms)}</td>
              <td>
                <strong>{row.symbol || '—'}</strong>
                <div className="muted mono" style={SUB_STYLE}>
                  {String(row.exchange ?? '').toUpperCase()} · {String(row.instrument ?? '').toUpperCase()}
                </div>
              </td>
              {showStrategyColumn ? (
                <td>
                  <StrategyCell
                    ids={row.strategy_ids}
                    strategyNameMap={strategyNameMap}
                    onSelectStrategy={onSelectStrategy}
                  />
                </td>
              ) : null}
              <td>
                <DirectionBadge value={row.side} />
                <div className="muted mono" style={{ ...SUB_STYLE, marginTop: 2 }}>
                  {row.role ? String(row.role).toUpperCase() : '—'}
                </div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>{fmtPrice(row.price)}</td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div>{trimQuantityZeros(row.qty)}</div>
                <div className="muted" style={SUB_STYLE}>{fmtUsd(row.quote_qty_usd)}</div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                {row.fee !== undefined && row.fee !== null
                  ? `${trimQuantityZeros(row.fee)} ${row.fee_asset || ''}`.trim()
                  : '—'}
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                <PnlAmount value={row.realized_pnl_usd} />
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** 渲染「候选差价」明细表。 */
function CandidatesTable({
  rows,
  strategyNameMap,
  showStrategyColumn,
  onSelectStrategy,
}: Omit<StrategyRecordsTableProps, 'tab'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedCandidateRow[];
  const colSpan = showStrategyColumn ? 7 : 6;
  return (
    <table key="candidates">
      <thead>
        <tr>
          <th>{t('检测时间', 'Detected')}</th>
          <th>{t('币对 / 路径', 'Pair / Route')}</th>
          {showStrategyColumn ? <th>{t('关联策略', 'Strategy')}</th> : null}
          <th>{t('信号摘要', 'Summary')}</th>
          <th style={RIGHT_ALIGN}>{t('毛差价 / 成本', 'Gross / Cost')}</th>
          <th style={RIGHT_ALIGN}>{t('净差价 / 门槛', 'Net / Threshold')}</th>
          <th style={RIGHT_ALIGN}>{t('状态 / 预期收益', 'Status / Est. Profit')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={colSpan} />
        ) : (
          list.map((row, idx) => (
            <tr key={`candidates-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
              <td className="mono" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(row.detected_at_ms)}</td>
              <td>
                <strong>{row.symbol || row.route_key || '—'}</strong>
                <div className="muted mono" style={SUB_STYLE}>{row.route_key || row.strategy || '—'}</div>
              </td>
              {showStrategyColumn ? (
                <td>
                  <StrategyCell
                    ids={row.strategy_ids}
                    strategyNameMap={strategyNameMap}
                    onSelectStrategy={onSelectStrategy}
                  />
                </td>
              ) : null}
              <td>{row.summary || '—'}</td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div>{fmtNum(row.raw_spread_bps, 2)} bps</div>
                <div className="muted" style={SUB_STYLE}>{fmtNum(row.estimated_cost_bps, 2)} bps</div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div>{fmtNum(row.edge_estimate?.mean_net_bps ?? row.factor_score_bps, 2)} bps</div>
                <div className="muted" style={SUB_STYLE}>≥ {fmtNum(row.threshold, 2)} bps</div>
              </td>
              <td className="mono" style={RIGHT_ALIGN}>
                <div><RecordStatus value={row.status} /></div>
                <div className="muted" style={{ ...SUB_STYLE, marginTop: 2 }}>
                  {row.edge_estimate
                    ? `${fmtUsd(row.calibrated_ev_usd ?? 0, 4)} (${row.edge_estimate.model_id})`
                    : t('未校准因子', 'Uncalibrated')}
                </div>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** 渲染「现货余额」明细表。 */
function BalancesTable({
  rows,
}: Pick<StrategyRecordsTableProps, 'rows'>): React.ReactElement {
  const { t } = useI18n();
  const list = rows as unknown as AttributedBalanceRow[];
  return (
    <table key="balances">
      <thead>
        <tr>
          <th>{t('币种', 'Asset')}</th>
          <th>{t('交易所', 'Venue')}</th>
          <th style={RIGHT_ALIGN}>{t('持仓数量', 'Balance')}</th>
          <th style={RIGHT_ALIGN}>{t('估算单价 (USD)', 'Est. Price')}</th>
          <th style={RIGHT_ALIGN}>{t('折合估值 (USD)', 'Est. Value')}</th>
          <th>{t('资产属性', 'Type')}</th>
        </tr>
      </thead>
      <tbody>
        {list.length === 0 ? (
          <EmptyRow colSpan={6} />
        ) : (
          list.map((row, idx) => (
            <tr key={`balances-${recordRowKey(row as unknown as Record<string, unknown>)}-${idx}`}>
              <td><strong>{row.asset || '—'}</strong></td>
              <td className="mono">{String(row.exchange ?? '').toUpperCase() || '—'}</td>
              <td className="mono" style={RIGHT_ALIGN}>{trimQuantityZeros(row.amount)}</td>
              <td className="mono" style={RIGHT_ALIGN}>{fmtPrice(row.usd_price)}</td>
              <td className="mono" style={RIGHT_ALIGN}>{fmtUsd(row.usd_value)}</td>
              <td>
                <span className={`tag ${row.is_quote_currency ? 'tag-cyan' : ''}`}>
                  {row.is_quote_currency ? t('计价稳定币', 'Quote') : t('基础资产', 'Base')}
                </span>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** 按当前页签分发渲染对应语义完整的只读明细表。 */
export function StrategyRecordsTable({
  tab,
  rows,
  strategyNameMap,
  showStrategyColumn = true,
  onSelectStrategy,
}: StrategyRecordsTableProps): React.ReactElement {
  const commonProps = { rows, strategyNameMap, showStrategyColumn, onSelectStrategy };
  switch (tab) {
    case 'positions':
      return <PositionsTable {...commonProps} />;
    case 'executions':
      return <ExecutionsTable {...commonProps} />;
    case 'history':
      return <HistoryTable {...commonProps} />;
    case 'orders':
      return <OrdersTable {...commonProps} />;
    case 'trades':
      return <TradesTable {...commonProps} />;
    case 'candidates':
      return <CandidatesTable {...commonProps} />;
    case 'balances':
      return <BalancesTable rows={rows} />;
  }
}
