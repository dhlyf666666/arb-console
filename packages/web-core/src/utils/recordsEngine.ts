/**
 * 全部策略明细归属引擎：仅采信真实执行回报关联的账本归属（`attribution === 'execution'`），
 * 按执行编号去重并提供组合级筛选与分页。
 */

import type {
  ArbitrageOpportunity,
  DeskPublicClosedPosition,
  DeskPublicOrder,
  DeskPublicPosition,
  DeskPublicTrade,
  ExchangeWalletView,
  ExecutionReport,
  HedgedPosition,
  SharedTelemetryStateView,
  StrategyRecordsPayload,
} from '../types/shared';
import { reconcileLivePositions, type ReconciledLeg } from './reconciliationMath';

export type StrategyRecordTabKey =
  | 'positions'
  | 'executions'
  | 'history'
  | 'orders'
  | 'trades'
  | 'candidates'
  | 'balances';

export const RECORD_PAGE_SIZE = 20;

export type PositionReconciliationStatus =
  | 'pending_sync'
  | 'verified'
  | 'drift'
  | 'orphaned';

/** 当前持仓包含对冲组合与未关联的交易所实仓；账本未完成首次同步时诚实标记为 `pending_sync`。 */
export interface AttributedPositionRow extends Partial<HedgedPosition & DeskPublicPosition> {
  strategy_ids: string[];
  status: 'hedged' | 'pending_sync' | 'venue' | 'paper_sim' | string;
  reconciliation_status?: PositionReconciliationStatus;
  groupCheck?: ['positive' | 'warning' | 'negative' | 'cyan', string];
  details?: [ReconciledLeg, ReconciledLeg];
}

export interface AttributedExecutionRow extends ExecutionReport {
  strategy_ids: string[];
}

export interface AttributedOrderRow extends DeskPublicOrder {
  strategy_ids: string[];
}

export interface AttributedTradeRow extends DeskPublicTrade {
  strategy_ids: string[];
}

export interface AttributedCandidateRow extends ArbitrageOpportunity {
  strategy_ids: string[];
  threshold: number;
  status: 'qualified' | 'below';
}

export interface AttributedBalanceRow {
  exchange: string;
  asset: string;
  amount: string | number;
  usd_price?: string | number;
  usd_value?: string | number;
  is_quote_currency?: boolean;
  strategy_ids: string[];
}

export interface GroupedStrategyRecords {
  positions: AttributedPositionRow[];
  executions: AttributedExecutionRow[];
  history: ClosedPositionRow[];
  orders: AttributedOrderRow[];
  trades: AttributedTradeRow[];
  candidates: AttributedCandidateRow[];
  balances: AttributedBalanceRow[];
}

/**
 * 统一币对与币种检索词格式，支持 `BTC/USDT`、`BTC-USDT` 与 `btcusdt` 互搜。
 */
export function normalizeRecordPair(value: unknown): string {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[\s/_-]/g, '');
}

function buildWalletsFromBalances(
  balances: StrategyRecordsPayload['balances']
): ExchangeWalletView[] {
  const map = new Map<string, ExchangeWalletView>();
  for (const row of balances ?? []) {
    const venue = row.exchange;
    const accKey = row.account_id ? `${row.account_id}:${venue}` : venue;
    if (!map.has(accKey)) {
      map.set(accKey, {
        ...(row.account_id ? { account_id: row.account_id } : {}),
        exchange: venue,
        spot_balances: {},
      });
    }
    map.get(accKey)!.spot_balances[row.asset] = row.amount;
  }
  return [...map.values()];
}

/** 组合和交易所单腿分开保留，按平仓时间倒序排列，缺少时间的记录放在末尾。 */
export function collectPositionHistory(
  hedges: readonly HedgedPosition[] | undefined,
  archived: readonly DeskPublicClosedPosition[] | undefined,
  verified = false
) {
  const venueRows = (archived ?? []).map(row => ({
    ...row,
    strategy_ids: verified ? (row.strategy_ids ?? []) : ([] as string[]),
    status: 'venue' as const,
  }));
  const hedgeRows = (hedges ?? [])
    .filter(row => row.status === 'closed')
    .map(row => ({
      ...row,
      strategy_ids: row.opening_strategy_ids ?? [],
      status: 'hedged' as const,
    }));
  return [...venueRows, ...hedgeRows].sort((a, b) => (b.closed_at_ms ?? 0) - (a.closed_at_ms ?? 0));
}

/** 来源决定可用的数量和盈亏字段。 */
export type ClosedPositionRow = ReturnType<typeof collectPositionHistory>[number];

/**
 * 将策略明细快照分组归并为 7 个标准明细表。
 */
export function groupStrategyRecords(
  snapshot: StrategyRecordsPayload,
  isEn = false
): GroupedStrategyRecords {
  const verified = snapshot.attribution === 'execution';
  const rawExecs =
    snapshot.executions ??
    (snapshot.strategies ?? []).flatMap((s) => s.recent_executions ?? []);
  const uniqueExecs = new Map<string, AttributedExecutionRow>();
  for (const report of rawExecs) {
    const owner = report.execution_instance_id;
    uniqueExecs.set(report.execution_id, {
      ...report,
      strategy_ids: owner ? [owner] : [],
    });
  }
  const executions = [...uniqueExecs.values()].sort(
    (a, b) => b.timestamp_ms - a.timestamp_ms
  );

  const candidates: AttributedCandidateRow[] = [];
  for (const strat of snapshot.strategies ?? []) {
    const threshold = Number(strat.min_net_spread_bps ?? 0);
    for (const cand of strat.recent_candidates ?? []) {
      const rankingBps = Number(cand.edge_estimate?.mean_net_bps ?? cand.factor_score_bps);
      const status = rankingBps >= threshold ? 'qualified' : 'below';
      candidates.push({
        ...cand,
        strategy_ids: [strat.instance_id],
        threshold,
        status,
      });
    }
  }
  candidates.sort((a, b) => b.detected_at_ms - a.detected_at_ms);

  const wallets = buildWalletsFromBalances(snapshot.balances);
  const rawSyncMs = snapshot.last_synced_at_ms ?? snapshot.updated_at_ms;
  const ledgerSyncedAtMs =
    typeof rawSyncMs === 'number' && Number.isFinite(rawSyncMs) && rawSyncMs > 0
      ? rawSyncMs
      : 0;
  const { ledgerSynced, groups, unmatched } = reconcileLivePositions(
    snapshot.hedges,
    wallets,
    { positions: snapshot.positions, last_synced_at_ms: ledgerSyncedAtMs },
    isEn
  );

  const positions: AttributedPositionRow[] = [
    ...groups.map(({ position, legs, groupCheck }) => {
      const reconciliationStatus: PositionReconciliationStatus = !ledgerSynced
        ? 'pending_sync'
        : groupCheck[0] === 'negative'
          ? 'orphaned'
          : groupCheck[0] === 'warning'
            ? 'drift'
            : 'verified';
      return {
        ...position,
        strategy_ids: position.opening_strategy_ids ?? [],
        status: !ledgerSynced ? ('pending_sync' as const) : ('hedged' as const),
        reconciliation_status: reconciliationStatus,
        groupCheck,
        details: legs,
      };
    }),
    ...unmatched.map((row) => ({
      ...row,
      strategy_ids: verified ? (row.strategy_ids ?? []) : ([] as string[]),
      status: row.margin_mode === 'paper' ? ('paper_sim' as const) : ('venue' as const),
    })),
  ].sort((a, b) => Number(b.notional_usd ?? 0) - Number(a.notional_usd ?? 0));

  const orders: AttributedOrderRow[] = (snapshot.orders ?? [])
    .map((o) => ({
      ...o,
      strategy_ids: verified ? (o.strategy_ids ?? []) : [],
    }))
    .sort((a, b) => Number(b.updated_at_ms ?? 0) - Number(a.updated_at_ms ?? 0));

  const trades: AttributedTradeRow[] = (snapshot.trades ?? []).map((t) => ({
    ...t,
    strategy_ids: verified ? (t.strategy_ids ?? []) : [],
  }));

  const balances: AttributedBalanceRow[] = (snapshot.balances ?? []).map((b) => ({
    ...b,
    strategy_ids: b.strategy_ids ?? [],
  }));

  return {
    positions,
    executions,
    history: collectPositionHistory(snapshot.hedges, snapshot.history, verified),
    orders,
    trades,
    candidates,
    balances,
  };
}

function positionIdentityKey(pos: DeskPublicPosition): string {
  if (pos.uid) return pos.uid;
  return `${pos.account_id ?? ''}|${pos.exchange}|${pos.symbol}|${pos.instrument}|${pos.direction}`;
}

/**
 * 将实时 WebSocket 遥测中的最新持仓与对冲组合并入策略明细快照，
 * 避免接口尚未刷新或冷启动窗口内「当前持仓」显示为空，同时保留快照中已核验的策略归属。
 */
export function mergeLiveStateIntoRecordsSnapshot(
  snapshot: StrategyRecordsPayload | null,
  state?: SharedTelemetryStateView | null
): StrategyRecordsPayload | null {
  if (!snapshot && !state) return null;
  if (!snapshot) {
    const authoritativeSyncMs = state?.exchange_ledger?.last_synced_at_ms ?? 0;
    return {
      last_synced_at_ms: authoritativeSyncMs,
      updated_at_ms: authoritativeSyncMs,
      strategies: state?.live_strategies ?? [],
      positions: state?.exchange_ledger?.positions ?? [],
      hedges: state?.positions ?? [],
      executions: state?.recent_executions ?? [],
      history: state?.exchange_ledger?.closed_positions ?? [],
      orders: state?.exchange_ledger?.orders ?? [],
      trades: state?.exchange_ledger?.trades ?? [],
    };
  }
  if (!state) return snapshot;

  const livePositions = state.exchange_ledger?.positions ?? [];
  const snapPositions = snapshot.positions ?? [];
  const liveSyncMs = state.exchange_ledger?.last_synced_at_ms ?? 0;
  const snapSyncMs = snapshot.last_synced_at_ms ?? snapshot.updated_at_ms ?? 0;
  const shouldAdoptLivePositions =
    livePositions.length > 0 && (snapPositions.length === 0 || liveSyncMs > snapSyncMs);

  let nextPositions = snapshot.positions;
  if (shouldAdoptLivePositions) {
    const ownerByKey = new Map<string, string[]>();
    for (const row of snapPositions) {
      if (row.strategy_ids?.length) {
        ownerByKey.set(positionIdentityKey(row), row.strategy_ids);
      }
    }
    nextPositions = livePositions.map((row) => {
      const preserved = row.strategy_ids?.length ? row.strategy_ids : ownerByKey.get(positionIdentityKey(row));
      return preserved?.length ? { ...row, strategy_ids: preserved } : row;
    });
  }

  const nextHedges =
    (snapshot.hedges?.length ?? 0) === 0 && (state.positions?.length ?? 0) > 0
      ? state.positions
      : snapshot.hedges;
  const nextStrategies =
    (snapshot.strategies?.length ?? 0) === 0 && (state.live_strategies?.length ?? 0) > 0
      ? state.live_strategies
      : snapshot.strategies;
  const mergedSyncMs = Math.max(snapSyncMs, liveSyncMs);

  if (
    nextPositions === snapshot.positions &&
    nextHedges === snapshot.hedges &&
    nextStrategies === snapshot.strategies &&
    mergedSyncMs === snapSyncMs
  ) {
    return snapshot;
  }

  return {
    ...snapshot,
    last_synced_at_ms: mergedSyncMs,
    updated_at_ms: mergedSyncMs,
    positions: nextPositions,
    hedges: nextHedges,
    strategies: nextStrategies,
  };
}

export interface RecordFilterSpec {
  tab?: StrategyRecordTabKey;
  strategy?: string;
  venue?: string;
  query?: string;
  status?: string;
}

export interface FilterableRecordRow {
  strategy_ids: string[];
  exchange?: string;
  short_exchange?: string;
  symbol?: string;
  asset?: string;
  side?: string;
  status?: string;
  is_quote_currency?: boolean;
  legs?: Array<{ exchange?: string; symbol?: string }>;
  leg_results?: Array<{ exchange?: string; symbol?: string }>;
  rollback_results?: Array<{ exchange?: string; symbol?: string }>;
}

function extractRecordMarkets(
  row: Omit<FilterableRecordRow, 'strategy_ids'>
): Array<{ exchange?: string; symbol?: string; asset?: string }> {
  if (Array.isArray(row.leg_results) && row.leg_results.length) {
    const rb = Array.isArray(row.rollback_results) ? row.rollback_results : [];
    return [...row.leg_results, ...rb];
  }
  if (Array.isArray(row.legs) && row.legs.length) {
    return row.legs;
  }
  if (row.short_exchange) {
    return [
      { exchange: String(row.exchange ?? ''), symbol: String(row.symbol ?? '') },
      { exchange: String(row.short_exchange), symbol: String(row.symbol ?? '') },
    ];
  }
  return [
    {
      exchange: String(row.exchange ?? ''),
      symbol: String(row.symbol ?? ''),
      asset: String(row.asset ?? ''),
    },
  ];
}

/** 返回列表行标识。缺少原始编号时使用市场、标的、归属与记录时点区分同一币对的多条记录。 */
export function recordRowKey(row: Record<string, unknown>): string {
  const id = row.execution_id || row.uid || row.order_id || row.trade_id || row.id;
  if (id) return String(id);
  const legs = (row.legs ?? row.leg_results) as Array<{ exchange?: string; symbol?: string }> | undefined;
  const firstLeg = Array.isArray(legs) && legs.length > 0 ? legs[0] : undefined;
  const venue = row.exchange || firstLeg?.exchange || 'ex';
  const asset = row.symbol || row.asset || row.route_key || firstLeg?.symbol || 'sym';
  const timestamp = row.timestamp_ms ?? row.updated_at_ms ?? row.detected_at_ms ?? row.closed_at_ms;
  const owner = Array.isArray(row.strategy_ids) ? row.strategy_ids.join(',') : '';
  const side = row.direction || row.side || row.status || '';
  return `${venue}-${row.account_id || ''}-${asset}-${side}-${owner}-${timestamp ?? row.amount ?? row.quantity ?? ''}`;
}

export function resolveRecordStatusKey(
  tab: StrategyRecordTabKey | undefined,
  row: FilterableRecordRow
): string {
  if (tab === 'trades') return String(row.side ?? '').toLowerCase();
  if (tab === 'balances') return row.is_quote_currency ? 'quote' : 'base';
  return String(row.status ?? '');
}

/**
 * 校验单行明细记录是否命中当前组合筛选条件（要求交易所与币对在同一条腿同时命中，避免跨腿误匹配）。
 */
export function matchesRecord(
  row: FilterableRecordRow,
  filters: RecordFilterSpec
): boolean {
  if (filters.strategy === '__unowned__') {
    if (row.strategy_ids.length > 0) return false;
  } else if (filters.strategy && !row.strategy_ids.includes(filters.strategy)) {
    return false;
  }

  if (filters.status && resolveRecordStatusKey(filters.tab, row) !== filters.status) {
    return false;
  }

  return matchesRecordMarket(row, filters);
}

/** 根据交易所与币对匹配同一条腿，原始账本单行与策略组合共用币对归一化规则。 */
export function matchesRecordMarket(row: Omit<FilterableRecordRow, 'strategy_ids'>, filters: Pick<RecordFilterSpec, 'venue' | 'query'>) {
  const normQuery = normalizeRecordPair(filters.query);
  if (!filters.venue && !normQuery) return true;

  return extractRecordMarkets(row).some((m) => {
    if (filters.venue && String(m.exchange ?? '').toLowerCase() !== filters.venue.toLowerCase()) {
      return false;
    }
    return normalizeRecordPair(m.symbol || m.asset).includes(normQuery);
  });
}

/**
 * 对筛选后的记录执行边界安全分页。
 */
export function paginateStrategyRows<T>(
  matches: readonly T[],
  requestedPage: number,
  pageSize = RECORD_PAGE_SIZE,
  isEn = false
): { page: number; pages: number; range: string; rows: T[] } {
  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, requestedPage));
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, total);
  const count = isEn ? `${total} records` : `共 ${total} 条`;
  const range = pages > 1 ? `${start + 1}–${end} / ${total}` : count;
  return {
    page,
    pages,
    range,
    rows: matches.slice(start, end),
  };
}
