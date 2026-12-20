import React, { useMemo, useState } from 'react';
import { getArchetypeLabel, getStageLabel } from '../config/strategySpecs';
import { useI18n } from '../i18n/I18nContext';
import type { ExecutionReport, InstanceLiveMonitorView, SharedTelemetryStateView } from '../types/shared';
import { fmtDateTime, fmtNum, fmtUsd, trimQuantityZeros } from '../utils/format';
import { PnlAmount } from './PnlAmount';
import { usePageTab } from './ConsoleNavigation';
import { computeRealizedCashLedger, reconcileLivePositions, resolveStrategyStatusPresentation } from '../utils/reconciliationMath';
import {
  collectPositionHistory, matchesRecord, paginateStrategyRows, recordRowKey, RECORD_PAGE_SIZE, type ClosedPositionRow,
} from '../utils/recordsEngine';

type Positions = ReturnType<typeof reconcileLivePositions>;
type CashLedger = ReturnType<typeof computeRealizedCashLedger>;

interface LiveBoardProps {
  prefix: string;
  state: SharedTelemetryStateView | null;
  toolbar?: (result: Positions) => React.ReactNode;
  positions: (result: Positions) => React.ReactNode;
  executions: (reports: ExecutionReport[]) => React.ReactNode;
  onOpenStrategyDetail: (instanceId: string) => void;
  actions: (item: InstanceLiveMonitorView) => React.ReactNode;
}

const STRATEGIES_PER_PAGE = 8;
const SUMMARY_STRATEGY_LIMIT = 2;
const RECENT_EXECUTION_LIMIT = 40;
const statusStyles = { muted: '', pos: 'tag-positive', neg: 'tag-negative', warn: 'tag-warning' };

interface StrategySnapshot {
  item: InstanceLiveMonitorView;
  displayName: string;
  status: ReturnType<typeof resolveStrategyStatusPresentation>;
}

/** 优先展示正在执行的实例，同状态保留快照顺序。 */
function summaryRank({ status }: StrategySnapshot) {
  if (status.code === 'running') return 0;
  if (status.code === 'running_guarded') return 1;
  return 2;
}

/** 统一摘要和列表的名称与运行状态，筛选和排序只作用于派生数组。 */
function boardStrategies(state: LiveBoardProps['state'], isEn: boolean) {
  const strategies = (state?.live_strategies ?? []).map(item => ({
    item,
    displayName: item.name?.trim() || item.instance_id,
    status: resolveStrategyStatusPresentation(item, state ?? undefined, isEn),
  }));
  const enabled = strategies.filter(row => row.item.enabled);
  enabled.sort((a, b) => summaryRank(a) - summaryRank(b));
  return { strategies, enabled };
}

/** 直接打开对应实例，超出摘要容量时进入已启用策略列表。 */
function EnabledStrategies({ enabled, onOpenStrategyDetail, onShowEnabled }: Pick<LiveBoardProps, 'onOpenStrategyDetail'> & {
  enabled: StrategySnapshot[];
  onShowEnabled: () => void;
}) {
  const { t, isEn } = useI18n();
  const visible = enabled.slice(0, SUMMARY_STRATEGY_LIMIT);
  return (
    <div className="live-identities" role="group" aria-label={t('已启用的实盘策略', 'Enabled live strategies')}>
      {visible.map(({ item, displayName, status }) => {
        const stage = getStageLabel(item.stage ?? '', isEn);
        const context = [stage, item.assigned_node_id].filter(Boolean).join(' · ');
        return (
          <div className="live-identity" key={item.instance_id}>
            <span className={`tag ${statusStyles[status.tone]}`} title={status.reason}>{status.label}</span>
            <button type="button" className="live-name" title={item.instance_id}
              onClick={() => onOpenStrategyDetail(item.instance_id)}>
              <span>{displayName}</span>
              <span aria-hidden="true">›</span>
            </button>
            {enabled.length === 1 && context && <span className="live-context">{context}</span>}
          </div>
        );
      })}
      {enabled.length > 1 && (
        <button type="button" className="live-show-enabled" onClick={onShowEnabled}>
          {t(`查看已启用 (${enabled.length})`, `View enabled (${enabled.length})`)} <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  );
}

/** 启用数保留配置口径，策略名称和执行状态取自同一份实盘快照，与当前持仓无关。 */
function LiveSummary({ prefix, state, cash, result, enabledCount, children }: Pick<LiveBoardProps, 'prefix' | 'state'> & {
  cash: CashLedger;
  result: Positions;
  enabledCount: number;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const strategies = state?.live_strategies;
  const stats = state?.stats;
  return (
    <div className="kpi-grid live-summary">
      <div className="kpi-card">
        <div className="kpi-label">{t('实盘策略', 'Live Strategies')}</div>
        <div id={`${prefix}-lm-count`} className="kpi-value">
          {strategies ? `${enabledCount} / ${strategies.length} ${t('已启用', 'enabled')}` : '—'}
        </div>
      </div>
      <div className="kpi-card">
        <div className="kpi-label">{t('在途对冲 / 未关联实仓', 'Hedges / Unmatched Legs')}</div>
        <div className="kpi-value">
          {state?.positions ? result.groups.length : '—'} / {result.ledgerSynced ? result.unmatched.length : '—'}
        </div>
      </div>
      <div className="kpi-card">
        <div className="kpi-label">{t('成交 / 回滚', 'Fills / Rollbacks')}</div>
        <div className="kpi-value">{stats?.trades_filled ?? '—'} / {stats?.trades_rolled_back ?? '—'}</div>
      </div>
      <div className="kpi-card">
        <div className="kpi-label">{t('永续账本净盈亏', 'Perp Cash-Ledger PnL')}</div>
        <div className={`kpi-value ${cash.netTone}`}>{cash.netText}</div>
        {!cash.ready && <div className="kpi-sub">{cash.breakdownText}</div>}
      </div>
      {children}
    </div>
  );
}

/** 根据筛选后的有效页码显示记录范围和翻页操作。 */
function LivePagination({ page, pages, range, setPage }: {
  page: number;
  pages: number;
  range: string;
  setPage: (page: number) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <span className="muted" aria-live="polite">{range}</span>
      {pages > 1 && (
        <div className="row-actions">
          <button type="button" className="btn btn-xs" disabled={page === 1} onClick={() => setPage(page - 1)}>
            {t('上一页', 'Previous')}
          </button>
          <span>{page} / {pages}</span>
          <button type="button" className="btn btn-xs" disabled={page === pages} onClick={() => setPage(page + 1)}>
            {t('下一页', 'Next')}
          </button>
        </div>
      )}
    </>
  );
}

/** 分别展示组合净盈亏和单腿归档值，交易所归档可能使用最近一次持仓快照。 */
function HistoryRow({ row }: { row: ClosedPositionRow }) {
  const { t } = useI18n();
  const hedged = row.status === 'hedged';
  const exchange = row.exchange.toUpperCase();
  const sides: Record<string, string> = { LONG: t('多', 'Long'), SHORT: t('空', 'Short') };
  const [date, time] = fmtDateTime(row.closed_at_ms).split(' ');
  return (
    <tr>
      <td>
        <strong>{row.symbol}</strong>
        <span className={hedged ? 'tag tag-cyan' : 'tag'}>
          {hedged ? t('对冲组合', 'Hedge') : t('交易所归档', 'Venue archive')}
        </span>
      </td>
      <td data-label={t('交易所 / 方向', 'Venue / Side')}>
        {hedged ? (
          <>
            <div>{exchange} · {sides.LONG}</div>
            <div>{(row.short_exchange || row.exchange).toUpperCase()} · {sides.SHORT}</div>
          </>
        ) : <div>{exchange} · {sides[row.direction] ?? row.direction}</div>}
      </td>
      <td className="mono" data-label={t('数量 / 名义价值', 'Qty / Notional')}>
        {trimQuantityZeros(hedged ? row.base_qty : row.closed_qty)}
        <div className="muted">{fmtUsd(row.notional_usd)}</div>
      </td>
      <td data-label={t('平仓原因', 'Close reason')}>{row.close_reason || '—'}</td>
      <td className="mono" data-label={t('平仓 / 归档时间', 'Closed / Archived')}>
        {date}
        <div className="muted">{time}</div>
      </td>
      <td className="amount">
        <strong className="mono"><PnlAmount value={hedged ? row.net_pnl_usd : row.realized_pnl_usd} /></strong>
        <div className="muted">{hedged ? t('组合净盈亏', 'Hedge net PnL') : t('归档盈亏', 'Archived PnL')}</div>
      </td>
    </tr>
  );
}

/** 在已同步的历史记录中按来源和币对检索，先筛选再分页。 */
function PositionHistory({ history }: { history?: ClosedPositionRow[] }) {
  const { isEn, t } = useI18n();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [requestedPage, setPage] = useState(1);
  if (!history) {
    return <div className="panel-body muted" role="status">{t('等待仓位历史同步', 'Waiting for position history')}</div>;
  }
  const filters = { query, status: source };
  const matches = history.filter(row => matchesRecord(row, filters));
  const { page, pages, range, rows } = paginateStrategyRows(matches, requestedPage, RECORD_PAGE_SIZE, isEn);
  const search = t('搜索币对', 'Search pair');
  const empty = history.length ? t('没有匹配的历史仓位', 'No matching positions') : t('暂无历史仓位', 'No closed positions');
  return (
    <>
      <div className="list-toolbar history-filters">
        <select value={source} aria-label={t('记录来源', 'Record source')} onChange={event => {
          setSource(event.target.value);
          setPage(1);
        }}>
          <option value="">{t('全部来源', 'All sources')}</option>
          <option value="hedged">{t('对冲组合', 'Hedges')}</option>
          <option value="venue">{t('交易所归档', 'Venue archive')}</option>
        </select>
        <input type="search" value={query} aria-label={search} placeholder={search} onChange={event => {
          setQuery(event.target.value);
          setPage(1);
        }} />
        <LivePagination page={page} pages={pages} range={range} setPage={setPage} />
      </div>
      <div className="table-wrap">
        <table className="position-list position-history">
          <thead>
            <tr>
              <th>{t('币对 / 来源', 'Pair / Source')}</th>
              <th>{t('交易所 / 方向', 'Venue / Side')}</th>
              <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
              <th>{t('平仓原因', 'Close reason')}</th>
              <th>{t('平仓 / 归档时间', 'Closed / Archived')}</th>
              <th className="amount">{t('盈亏 (USD)', 'PnL (USD)')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => <HistoryRow key={`${row.status}-${recordRowKey(row)}`} row={row} />)}
            {!rows.length && <tr><td colSpan={6} className="muted">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** 按当前快照展示单个策略的状态、阶段、节点和盈亏，操作由各端提供。 */
function StrategyRow({ item, displayName, status, actions }: StrategySnapshot & Pick<LiveBoardProps, 'actions'>) {
  const { isEn, t } = useI18n();
  return (
    <tr data-strategy={item.instance_id}>
      <td>
        <strong title={item.instance_id}>{displayName}</strong>
        <div className="muted">{getArchetypeLabel(item.archetype ?? '', isEn)}</div>
      </td>
      <td>
        <span className={`tag ${statusStyles[status.tone]}`} title={status.reason}>{status.label}</span>
        <div className="muted">{getStageLabel(item.stage ?? '', isEn)}</div>
        {status.code !== 'running' && status.code !== 'paper_mode' && status.code !== 'paused' ? (
          <div className="strategy-status-hint">
            <div>
              <strong>{t('原因：', 'Cause: ')}</strong>
              {status.reason}
            </div>
            {status.resolution ? (
              <div>
                <strong>{t('解决：', 'Fix: ')}</strong>
                {status.resolution}
              </div>
            ) : null}
          </div>
        ) : null}
      </td>
      <td className="mono" data-label={t('执行节点', 'Worker')}>{item.assigned_node_id || '—'}</td>
      <td className="amount mono" data-label={t('成交 / 持仓', 'Fills / Open')}>{item.trades_count ?? '—'} / {item.open_positions_count ?? '—'}</td>
      <td className="amount mono" data-label={t('累计净盈亏', 'Realized PnL')}>
        <strong><PnlAmount value={item.realized_pnl_usd} /></strong>
      </td>
      <td><div className="row-actions">{actions(item)}</div></td>
    </tr>
  );
}

/** 在所选范围内先搜索再分页，切换范围或修改搜索条件时回到首页。 */
function StrategyList({ prefix, strategies, actions, enabledOnly, setEnabledOnly }: Pick<LiveBoardProps, 'prefix' | 'actions'> & {
  strategies: StrategySnapshot[];
  enabledOnly: boolean;
  setEnabledOnly: (value: boolean) => void;
}) {
  const { isEn, t } = useI18n();
  const [query, setQuery] = useState('');
  const [requestedPage, setPage] = useState(1);
  const term = query.trim().toLowerCase();
  const matches = strategies.filter(({ item }) =>
    [item.name, item.instance_id, item.assigned_node_id].some(value => value?.toLowerCase().includes(term))
  );
  const { page, pages, range, rows } = paginateStrategyRows(matches, requestedPage, STRATEGIES_PER_PAGE, isEn);
  const search = t('搜索策略名称、ID 或节点', 'Search name, ID or node');
  return (
    <div id={`${prefix}-live-strategies`}>
      <div className="list-toolbar">
        <input type="search" value={query} aria-label={search} placeholder={search}
          onChange={event => {
            setQuery(event.target.value);
            setPage(1);
          }} />
        <label className="live-enabled-filter">
          <input type="checkbox" checked={enabledOnly} onChange={event => {
            setEnabledOnly(event.target.checked);
            setPage(1);
          }} />
          {t('只看已启用', 'Enabled only')}
        </label>
        <LivePagination page={page} pages={pages} range={range} setPage={setPage} />
      </div>
      <div className="table-wrap">
        <table className="strategy-list">
          <thead>
            <tr>
              <th>{t('策略名称', 'Strategy')}</th>
              <th>{t('运行状态', 'Status')}</th>
              <th>{t('执行节点', 'Worker')}</th>
              <th className="amount">{t('成交 / 持仓', 'Fills / Open')}</th>
              <th className="amount">{t('累计净盈亏', 'Realized PnL')}</th>
              <th className="amount">{t('操作', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => <StrategyRow key={row.item.instance_id} {...row} actions={actions} />)}
            {!rows.length && (
              <tr><td colSpan={6} className="muted">{t('暂无匹配的实盘策略', 'No matching live strategies')}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 统计页保留总量的计算窗口、现金账本拆分和持仓核对结果。 */
function LiveStats({ state, cash, synced }: Pick<LiveBoardProps, 'state'> & { cash: CashLedger; synced: boolean }) {
  const { t } = useI18n();
  const stats = state?.stats;
  return (
    <>
      <div className="panel-body grid-3">
        <div>
          <div className="kpi-label">{t('累计机会信号', 'Opportunities')}</div>
          <div className="kpi-value">{stats?.opportunities_detected ?? '—'}</div>
        </div>
        <div>
          <div className="kpi-label">{t('双腿成交 / 胜率', 'Fills / Win Rate')}</div>
          <div className="kpi-value">
            {stats?.trades_filled ?? '—'} / {stats?.win_rate_pct != null ? `${fmtNum(stats.win_rate_pct, 1)}%` : '—'}
          </div>
        </div>
        <div>
          <div className="kpi-label">{t('保护回滚次数', 'Protective Rollbacks')}</div>
          <div className="kpi-value">{stats?.trades_rolled_back ?? '—'}</div>
        </div>
      </div>
      <div className="panel-body ledger-summary">
        <strong>{t('主网永续现金账本', 'Perp Cash Ledger')}</strong>
        <div>{cash.breakdownText}</div>
        {cash.ready && <div className="muted">{cash.windowText}</div>}
        <div>{synced ? t('持仓已对账', 'Positions reconciled') : t('等待持仓账本同步', 'Waiting for position sync')}</div>
      </div>
    </>
  );
}

/** 两端共用看板布局和统计口径，按选中的标签渲染单个列表。 */
export function LiveBoard(props: LiveBoardProps) {
  const { t, isEn } = useI18n();
  const { state, prefix } = props;
  const [enabledOnly, setEnabledOnly] = useState(false);
  const { strategies, enabled } = useMemo(() => boardStrategies(state, isEn), [state, isEn]);
  const cash = useMemo(() => computeRealizedCashLedger(state?.exchange_ledger, isEn), [state?.exchange_ledger, isEn]);
  const result = useMemo(
    () => reconcileLivePositions(state?.positions, state?.wallets, state?.exchange_ledger, isEn),
    [state?.positions, state?.wallets, state?.exchange_ledger, isEn]
  );
  const archived = state?.exchange_ledger?.closed_positions;
  const history = useMemo(() => {
    if (!state?.positions && !archived) return undefined;
    return collectPositionHistory(state?.positions, archived);
  }, [state?.positions, archived]);
  const reports = state?.recent_executions?.slice(0, RECENT_EXECUTION_LIMIT);
  const tabs = [
    ['positions', t('对冲持仓', 'Open Hedges'), state?.positions && result.groups.length],
    ['history', t('历史仓位', 'Position History'), history?.length],
    ['executions', t('成交与回滚', 'Executions'), reports?.length],
    ['strategies', t('策略监控', 'Strategies'), state?.live_strategies?.length],
    ['stats', t('统计明细', 'Metrics'), null],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  /** 从摘要进入时只看启用实例，常规标签入口保留完整列表。 */
  function showEnabled() {
    setEnabledOnly(true);
    setTab('strategies');
  }

  return (
    <section id={`view-${prefix}-live-monitor`} className="live-board">
      <LiveSummary prefix={prefix} state={state} cash={cash} result={result} enabledCount={enabled.length}>
        {tab !== 'strategies' && enabled.length > 0 && (
          <EnabledStrategies enabled={enabled} onOpenStrategyDetail={props.onOpenStrategyDetail} onShowEnabled={showEnabled} />
        )}
      </LiveSummary>
      <div className="panel">
        <div className="panel-header">
          <div className="segmented" role="tablist" aria-label={t('实盘监控', 'Live Monitor')}>
            {tabs.map(([key, label, count]) => (
              <button type="button" key={key} role="tab" className={`seg-btn ${key === tab ? 'is-active' : ''}`}
                aria-selected={key === tab} aria-controls="live-content" onClick={() => {
                  if (key !== tab) setEnabledOnly(false);
                  setTab(key);
                }}>
                {label}{count != null && <span>{count}</span>}
              </button>
            ))}
          </div>
          {tab !== 'history' && props.toolbar?.(result)}
        </div>
        <div id="live-content" role="tabpanel" aria-label={tabs.find(([key]) => key === tab)?.[1]}>
          {tab === 'positions' && props.positions(result)}
          {tab === 'history' && <PositionHistory history={history} />}
          {tab === 'executions' && props.executions(reports ?? [])}
          {tab === 'strategies' && (
            <StrategyList prefix={prefix} strategies={enabledOnly ? enabled : strategies} actions={props.actions}
              enabledOnly={enabledOnly} setEnabledOnly={setEnabledOnly} />
          )}
          {tab === 'stats' && <LiveStats state={state} cash={cash} synced={result.ledgerSynced} />}
        </div>
      </div>
    </section>
  );
}
