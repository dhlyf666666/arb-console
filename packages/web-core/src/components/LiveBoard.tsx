import React, { useMemo, useState } from 'react';
import { getArchetypeLabel, getStageLabel } from '../config/strategySpecs';
import { useI18n } from '../i18n/I18nContext';
import type { ExecutionReport, InstanceLiveMonitorView, SharedTelemetryStateView } from '../types/shared';
import { fmtNum } from '../utils/format';
import { PnlAmount } from './PnlAmount';
import { computeRealizedCashLedger, reconcileLivePositions, resolveStrategyStatusPresentation } from '../utils/reconciliationMath';
import { paginateStrategyRows } from '../utils/recordsEngine';

type LiveTab = 'positions' | 'executions' | 'strategies' | 'stats';
type Positions = ReturnType<typeof reconcileLivePositions>;
type CashLedger = ReturnType<typeof computeRealizedCashLedger>;

interface LiveBoardProps {
  prefix: string;
  state: SharedTelemetryStateView | null;
  toolbar?: (result: Positions) => React.ReactNode;
  positions: (result: Positions) => React.ReactNode;
  executions: (reports: ExecutionReport[]) => React.ReactNode;
  actions: (item: InstanceLiveMonitorView) => React.ReactNode;
}

const STRATEGIES_PER_PAGE = 8;
const RECENT_EXECUTION_LIMIT = 40;
const statusStyles = { muted: '', pos: 'tag-positive', neg: 'tag-negative', warn: 'tag-warning' };

/** 摘要区只展示四个总量，启用数量来自配置，行内运行状态由实时快照决定。 */
function LiveSummary({ prefix, state, cash, result }: Pick<LiveBoardProps, 'prefix' | 'state'> & {
  cash: CashLedger;
  result: Positions;
}) {
  const { t } = useI18n();
  const strategies = state?.live_strategies;
  const enabled = strategies?.filter(item => item.enabled).length;
  const stats = state?.stats;
  return (
    <div className="kpi-grid live-summary">
      <div className="kpi-card">
        <div className="kpi-label">{t('实盘策略', 'Live Strategies')}</div>
        <div id={`${prefix}-lm-count`} className="kpi-value">
          {strategies ? `${enabled} / ${strategies.length} ${t('已启用', 'enabled')}` : '—'}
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
    </div>
  );
}

/** 按当前快照展示单个策略的状态、阶段、节点和盈亏，操作由各端提供。 */
function StrategyRow({ item, state, actions }: Pick<LiveBoardProps, 'state' | 'actions'> & { item: InstanceLiveMonitorView }) {
  const { isEn, t } = useI18n();
  const status = resolveStrategyStatusPresentation(item, state ?? undefined, isEn);
  return (
    <tr data-strategy={item.instance_id}>
      <td>
        <strong>{item.name}</strong>
        <div className="muted">{getArchetypeLabel(item.archetype ?? '', isEn)}</div>
      </td>
      <td>
        <span className={`tag ${statusStyles[status.tone]}`} title={status.reason}>{status.label}</span>
        <div className="muted">{getStageLabel(item.stage ?? '', isEn)}</div>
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

/** 对快照内所有策略先筛选后分页，搜索条件变化时从第一页展示。 */
function StrategyList({ prefix, state, actions }: Pick<LiveBoardProps, 'prefix' | 'state' | 'actions'>) {
  const { isEn, t } = useI18n();
  const [query, setQuery] = useState('');
  const [requestedPage, setPage] = useState(1);
  const term = query.trim().toLowerCase();
  const matches = (state?.live_strategies ?? []).filter(item =>
    [item.name, item.instance_id, item.assigned_node_id].some(value => value?.toLowerCase().includes(term))
  );
  const { page, pages, range, rows } = paginateStrategyRows(matches, requestedPage, STRATEGIES_PER_PAGE, isEn);
  const search = t('搜索策略名称、ID 或节点', 'Search name, ID or node');
  return (
    <div id={`${prefix}-live-strategies`}>
      <div className="list-toolbar">
        <input type="search" value={query} aria-label={search} placeholder={search}
          onChange={event => { setQuery(event.target.value); setPage(1); }} />
        <span className="muted" aria-live="polite">{range}</span>
        {pages > 1 && (
          <div className="row-actions">
            <button className="btn btn-xs" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('上一页', 'Previous')}</button>
            <span>{page} / {pages}</span>
            <button className="btn btn-xs" disabled={page === pages} onClick={() => setPage(page + 1)}>{t('下一页', 'Next')}</button>
          </div>
        )}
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
            {rows.map(item => <StrategyRow key={item.instance_id} item={item} state={state} actions={actions} />)}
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
  const [tab, setTab] = useState<LiveTab>('positions');
  const cash = useMemo(() => computeRealizedCashLedger(state?.exchange_ledger, isEn), [state?.exchange_ledger, isEn]);
  const result = useMemo(
    () => reconcileLivePositions(state?.positions, state?.wallets, state?.exchange_ledger, isEn),
    [state?.positions, state?.wallets, state?.exchange_ledger, isEn]
  );
  const reports = state?.recent_executions?.slice(0, RECENT_EXECUTION_LIMIT);
  const tabs = [
    ['positions', t('对冲持仓', 'Open Hedges'), state?.positions && result.groups.length],
    ['executions', t('成交与回滚', 'Executions'), reports?.length],
    ['strategies', t('策略监控', 'Strategies'), state?.live_strategies?.length],
    ['stats', t('统计明细', 'Metrics'), null],
  ] as const;

  return (
    <section id={`view-${prefix}-live-monitor`} className="live-board">
      <LiveSummary prefix={prefix} state={state} cash={cash} result={result} />
      <div className="panel">
        <div className="panel-header">
          <div className="segmented" role="tablist" aria-label={t('实盘监控', 'Live Monitor')}>
            {tabs.map(([key, label, count]) => (
              <button type="button" key={key} role="tab" className={`seg-btn ${key === tab ? 'is-active' : ''}`}
                aria-selected={key === tab} aria-controls="live-content" onClick={() => setTab(key)}>
                {label}{count != null && <span>{count}</span>}
              </button>
            ))}
          </div>
          {props.toolbar?.(result)}
        </div>
        <div id="live-content" role="tabpanel" aria-label={tabs.find(([key]) => key === tab)?.[1]}>
          {tab === 'positions' && props.positions(result)}
          {tab === 'executions' && props.executions(reports ?? [])}
          {tab === 'strategies' && <StrategyList prefix={prefix} state={state} actions={props.actions} />}
          {tab === 'stats' && <LiveStats state={state} cash={cash} synced={result.ledgerSynced} />}
        </div>
      </div>
    </section>
  );
}
