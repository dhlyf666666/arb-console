import { useEffect, useRef, useState } from 'react';
import { fmtDateTime, fmtNum, normPairKey, PnlAmount, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type {
  AdminExchangeLedgerView,
  DashboardStatePayload,
  DeskPublicPosition,
  DeskPublicVenueLedgerStatus,
  ExchangeId,
  HedgedPosition,
  StrategyInstance,
  StrategyRecordsPayload,
} from '../../types/domain';

interface LedgerPositionsProps {
  positions: DeskPublicPosition[];
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onOpenStrategyDetail: (instanceId: string, position: DeskPublicPosition) => void;
}

/** 仅管理端使用组合实际开仓时的账户映射。 */
type AccountHedge = HedgedPosition & { scoped_accounts?: Partial<Record<ExchangeId, string>> };
type LedgerRecords = Omit<StrategyRecordsPayload, 'hedges'> & { hedges?: AccountHedge[] };

interface StrategyChoice {
  id: string;
  name: string;
  enabled?: boolean;
  opening: boolean;
  fillTime?: number;
  configured: boolean;
}

/** 在账本与详情两个快照之间定位同一账户的同向合约，价格和数量可以变化。 */
export function sameLedgerPosition(a: DeskPublicPosition, b: DeskPublicPosition): boolean {
  if (!a.account_id || a.account_id !== b.account_id || a.exchange !== b.exchange) return false;
  if (a.uid && b.uid && a.uid !== b.uid) return false;
  const sameContract = a.instrument === b.instrument && a.symbol === b.symbol;
  return sameContract && a.direction === b.direction;
}

/** 同一交易所的账户可分别同步失败，按当前账户显示核对时间。 */
function accountSync(ledger: AdminExchangeLedgerView | undefined, position: DeskPublicPosition) {
  if (!position.account_id) return undefined;
  return ledger?.account_statuses?.find(
    (entry) => entry.exchange === position.exchange && entry.account_id === position.account_id
  );
}

/** 只采用未归档组合的真实开仓记录，区分跨所空腿和同所现货腿。 */
function matchesOpenLeg(position: DeskPublicPosition, hedge: AccountHedge): boolean {
  if (!position.account_id || position.instrument !== 'perp') return false;
  if (!['open', 'closing', 'manual_intervention_required'].includes(hedge.status)) return false;
  if (hedge.scoped_accounts?.[position.exchange] !== position.account_id) return false;
  if (hedge.symbol !== position.symbol) return false;
  if (position.direction === 'SHORT') return (hedge.short_exchange ?? hedge.exchange) === position.exchange;
  const longPerp = hedge.long_instrument === 'perp' && hedge.exchange === position.exchange;
  return position.direction === 'LONG' && longPerp;
}

/** 按成交号、委托号关联已归因的成交。历史成交仅供核对，不据此推断当前仓位归属。 */
function recentFills(position: DeskPublicPosition, ledger: AdminExchangeLedgerView, records?: LedgerRecords) {
  const times = new Map<string, number>();
  if (!position.account_id || records?.attribution !== 'execution') return times;
  const sameMarket = (trade: Pick<DeskPublicPosition, 'exchange' | 'instrument' | 'symbol'>) =>
    trade.exchange === position.exchange && trade.instrument === position.instrument && trade.symbol === position.symbol;
  const trades = new Map(
    (ledger.trades ?? [])
      .filter((trade) => trade.account_id === position.account_id && sameMarket(trade))
      .map((trade) => [trade.trade_id, trade])
  );
  for (const record of records.trades ?? []) {
    if (!record.trade_id || !record.order_id || !sameMarket(record)) continue;
    const trade = trades.get(record.trade_id);
    if (trade?.order_id !== record.order_id || trade.timestamp_ms !== record.timestamp_ms) continue;
    for (const id of record.strategy_ids ?? []) {
      const previous = times.get(id);
      if (!previous || trade.timestamp_ms > previous) times.set(id, trade.timestamp_ms);
    }
  }
  return times;
}

/** 同账户、同币对的实盘配置只能作为候选。保留已停用实例，便于回查。 */
function matchesConfiguration(position: DeskPublicPosition, instance?: StrategyInstance): boolean {
  if (!position.account_id || !instance?.account_ids?.includes(position.account_id)) return false;
  if (!instance.symbols) return false;
  if (instance.stage !== 'production_live' && instance.stage !== 'canary_live') return false;
  return instance.symbols.length === 0 || instance.symbols.some((symbol) => normPairKey(symbol) === normPairKey(position.symbol));
}

/** 组合证据优先，其次展示近期有成交的策略，其余策略可手动选择。 */
function strategyChoices(
  position: DeskPublicPosition,
  state: DashboardStatePayload | null,
  ledger: AdminExchangeLedgerView,
  records?: LedgerRecords
) {
  const instances = new Map(state?.instances?.map((instance) => [instance.instance_id, instance]));
  const strategies = records?.strategies ?? state?.instances ?? state?.live_strategies ?? [];
  const openLegs = (records?.hedges ?? []).filter((hedge) => matchesOpenLeg(position, hedge));
  const owners = new Set(openLegs.flatMap((hedge) => hedge.opening_strategy_ids ?? []));
  const fills = recentFills(position, ledger, records);
  const choices: StrategyChoice[] = strategies.map((strategy) => {
    const id = strategy.instance_id;
    const instance = instances.get(id);
    return {
      id,
      name: strategy.name || id,
      enabled: instance?.enabled ?? strategy.enabled,
      opening: owners.has(id),
      fillTime: fills.get(id),
      configured: matchesConfiguration(position, instance),
    };
  });
  choices.sort((a, b) => Number(b.opening) - Number(a.opening)
    || (b.fillTime ?? 0) - (a.fillTime ?? 0)
    || Number(b.configured) - Number(a.configured));
  const singleOwner = owners.size === 1 && openLegs.every((leg) => leg.opening_strategy_ids?.length);
  const current = ledger.positions?.some((row) => sameLedgerPosition(row, position))
    && accountSync(ledger, position)?.sync_ok !== false;
  const direct = singleOwner && current ? choices.find((choice) => choice.opening) : undefined;
  return { choices, direct };
}

interface Selection {
  position: DeskPublicPosition;
  choices: StrategyChoice[];
  incomplete: boolean;
}

/** 在原表区域核对候选策略，不明确时由用户选择跳转目标。 */
function StrategyPicker({ selection, onBack, onOpen }: {
  selection: Selection;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const { position, choices, incomplete } = selection;
  const related = choices.filter((choice) => choice.opening || choice.fillTime || choice.configured);
  const [showAll, setShowAll] = useState(related.length === 0);
  const [query, setQuery] = useState('');
  const visible = (showAll ? choices : related).filter(({ name, id }) =>
    (name + ' ' + id).toLowerCase().includes(query.trim().toLowerCase())
  );
  const reason = (choice: StrategyChoice) => {
    if (choice.opening) return t('组合开仓记录', 'Opening hedge');
    if (choice.fillTime) return t('近期成交', 'Recent fill') + ' · ' + fmtDateTime(choice.fillTime);
    if (choice.configured) return t('账户与币对匹配', 'Account and pair match');
    return '—';
  };
  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">{position.account_id} · {position.symbol} · {position.direction} {position.quantity}</h3>
          <div className="muted">
            {incomplete && t('部分记录加载失败。', 'Some records could not be loaded. ')}
            {t('无法确认唯一开仓策略，成交和配置仅供核对。', 'No unique opening strategy confirmed. Check fills and settings.')}
          </div>
        </div>
        <div className="row-actions">
          <input type="search" className="nav-search-input" value={query} onChange={(e) => setQuery(e.target.value)}
            aria-label={t('搜索策略', 'Search strategies')} placeholder={t('策略名称或 ID', 'Name or ID')} />
          {related.length > 0 && related.length < choices.length && (
            <button className="btn btn-xs" type="button" onClick={() => setShowAll(!showAll)}>
              {showAll ? t('仅相关策略', 'Related only') : t('全部策略', 'All strategies')}
            </button>
          )}
          <button className="btn btn-xs" type="button" onClick={onBack}>{t('返回仓位', 'Back to positions')}</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr>
            <th>{t('策略名称', 'Strategy')}</th><th>{t('关联依据', 'Evidence')}</th><th>{t('操作', 'Action')}</th>
          </tr></thead>
          <tbody>
            {visible.map((choice) => (
              <tr key={choice.id}>
                <td>
                  <strong>{choice.name}</strong>{' '}
                  {choice.enabled === false && <span className="tag">{t('已停用', 'Stopped')}</span>}
                  <div className="mono muted">{choice.id}</div>
                </td>
                <td>{reason(choice)}</td>
                <td><button type="button" className="btn btn-xs btn-tinted" onClick={() => onOpen(choice.id)}>
                  {t('策略详情', 'Strategy details')}
                </button></td>
              </tr>
            ))}
            {!visible.length && <tr><td className="muted" colSpan={3}>{t('没有可查看的策略', 'No strategies found')}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 只读查询账本和策略记录。切页或切换交易所后取消查询，避免旧请求导致错误跳转。 */
export function LedgerPositions({ positions, state, apiConfig, onOpenStrategyDetail }: LedgerPositionsProps) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [pending, setPending] = useState<DeskPublicPosition | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const openDetails = async (position: DeskPublicPosition) => {
    const controller = new AbortController();
    request.current = controller;
    setPending(position);
    // 读取比 WebSocket 最近 60 笔更完整的成交快照，不触发交易所同步。
    const options = { signal: controller.signal };
    const [recordsResult, ledgerResult] = await Promise.allSettled([
      adminApiFetch<LedgerRecords>(apiConfig, '/api/admin/strategy-records', options),
      adminApiFetch<{ exchange_ledger: AdminExchangeLedgerView }>(apiConfig, '/api/admin/exchange-ledger', options),
    ]);
    if (controller.signal.aborted) return;
    setPending(null);
    const records = recordsResult.status === 'fulfilled' ? recordsResult.value : undefined;
    const ledger = ledgerResult.status === 'fulfilled' ? ledgerResult.value?.exchange_ledger : undefined;
    const { choices, direct } = strategyChoices(position, state, ledger ?? state?.exchange_ledger ?? {}, records);
    if (direct && ledger) {
      onOpenStrategyDetail(direct.id, position);
      return;
    }
    setSelection({ position, choices, incomplete: !ledger || !records });
  };

  if (selection) {
    return (
      <StrategyPicker
        selection={selection}
        onBack={() => setSelection(null)}
        onOpen={(id) => {
          setSelection(null);
          onOpenStrategyDetail(id, selection.position);
        }}
      />
    );
  }

  return (
    <div className="panel">
      <div className="table-wrap">
        <table className="ledger-positions">
          <thead>
            <tr>
              <th>{t('账户 / 交易所', 'Account / Exchange')}</th>
              <th>{t('币对 / 方向', 'Symbol / Side')}</th>
              <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
              <th>{t('开仓价 → 标记价', 'Entry → Mark')}</th>
              <th>{t('杠杆 / 强平价', 'Leverage / Liq')}</th>
              <th>{t('浮动盈亏', 'Unrealized PnL')}</th>
              <th>{t('操作', 'Action')}</th>
            </tr>
          </thead>
          <tbody id="adm-exl-positions-tbody">
            {positions.map((position) => (
              <PositionRow
                key={position.uid || [position.exchange, position.account_id, position.symbol, position.direction].join('-')}
                position={position}
                pending={pending}
                sync={accountSync(state?.exchange_ledger, position)}
                onOpen={openDetails}
              />
            ))}
            {!positions.length && (
              <tr><td colSpan={7} className="muted">{t('当前无交易所同步实仓', 'No live exchange positions')}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 逐行保留账户和仓位身份，策略详情入口只读，不触发交易操作。 */
function PositionRow({ position, pending, sync, onOpen }: {
  sync?: DeskPublicVenueLedgerStatus;
  position: DeskPublicPosition;
  pending: DeskPublicPosition | null;
  onOpen: (position: DeskPublicPosition) => void;
}) {
  const { t } = useI18n();
  const loading = pending && (pending === position || sameLedgerPosition(pending, position));
  return (
    <tr className="ledger-position">
      <td className="mono">
        <strong>{position.exchange.toUpperCase()}</strong>
        <div className="muted">{position.account_id || '—'}</div>
        {sync?.sync_ok === false && <span className="tag tag-warning">{t('同步失败，待核对', 'Sync failed')}</span>}
      </td>
      <td>
        <strong>{position.symbol}</strong>{' '}
        <span className={`tag ${position.direction === 'LONG' ? 'tag-positive' : 'tag-cyan'}`}>{position.direction}</span>
      </td>
      <td className="mono" data-label={t('数量 / 名义价值', 'Qty / Notional')}>
        {position.quantity} (${fmtNum(position.notional_usd, 2)})
      </td>
      <td className="mono" data-label={t('开仓价 → 标记价', 'Entry → Mark')}>
        ${fmtNum(position.entry_price, 4)} → ${fmtNum(position.mark_price, 4)}
      </td>
      <td className="mono" data-label={t('杠杆 / 强平价', 'Leverage / Liq')}>
        {position.leverage ?? '—'}× · {position.liquidation_price ? `$${fmtNum(position.liquidation_price, 4)}` : '—'}
      </td>
      <td data-label={t('浮动盈亏', 'Unrealized PnL')}><PnlAmount value={position.unrealized_pnl_usd} /></td>
      <td>
        <button type="button" className="btn btn-xs btn-tinted" disabled={!!pending} onClick={() => onOpen(position)}>
          {loading ? t('查询中…', 'Loading…') : t('策略详情', 'Strategy details')}
        </button>
      </td>
    </tr>
  );
}
