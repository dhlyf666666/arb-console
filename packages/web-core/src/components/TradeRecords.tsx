import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ALL_EXCHANGES, type DeskPublicOrder, type DeskPublicPosition, type DeskPublicTrade } from '../types/shared';
import { ledgerRecordTabs, type RecordViews } from '../config/tradeRecords';
import { usePageTab } from './ConsoleNavigation';
import { matchesRecordMarket, paginateStrategyRows, RECORD_PAGE_SIZE } from '../utils/recordsEngine';
import { useI18n } from '../i18n/I18nContext';

/** 切换数据来源时对齐相同的业务标签，策略专属标签转到账本时从实仓开始。 */
export function RecordSourceSwitch<V extends string>({ views, active, tab, hint, navigate }: {
  views: RecordViews<V>;
  active: V;
  tab?: string;
  hint: string;
  navigate: (view: V, tab: string) => void;
}) {
  const { t } = useI18n();
  const sources = [
    [views.strategy, t('策略记录', 'Strategy Records')],
    [views.ledger, t('交易所账本', 'Exchange Ledger')],
  ] as const;
  const targetTab = tab && Object.hasOwn(ledgerRecordTabs, tab) ? tab : 'positions';
  return (
    <>
      <div className="segmented records-source" role="group" aria-label={t('记录来源', 'Record source')}>
        {sources.map(([view, label]) => (
          <button key={view} type="button" className={active === view ? 'seg-btn is-active' : 'seg-btn'}
            aria-pressed={active === view} onClick={() => active !== view && navigate(view, targetTab)}>
            {label}
          </button>
        ))}
      </div>
      <span className="records-hint">{hint}</span>
    </>
  );
}

/** 按已注册的标签恢复页面，切换类别时从第一页开始。 */
export function useRecordTab<K extends string>(tabs: Record<K, unknown>) {
  const keys = Object.keys(tabs) as K[];
  const [active, select] = usePageTab(keys.map(key => [key] as const));
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [active]);
  return { active, select, page, setPage };
}

/** 搜索索引与可见标签共用中英文名称。数量表示当前快照内的记录数。 */
export function RecordTabs<K extends string>({ tabs, active, select, rows, children }: {
  tabs: Readonly<Record<K, { zh: string; en: string }>>;
  active: K;
  select: (key: K) => void;
  rows?: Record<K, readonly unknown[]> | null;
  children?: React.ReactNode;
}) {
  const { lang, t } = useI18n();
  const selected = useRef<HTMLButtonElement>(null);
  const hasCounts = Boolean(rows);
  // 搜索直达或刷新时标签可能在横向可视范围外，只滚动标签栏。
  useLayoutEffect(() => {
    const button = selected.current!;
    const strip = button.parentElement!;
    const reveal = () => {
      const offset = button.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      if (offset < 0 || offset + button.offsetWidth > strip.clientWidth) {
        strip.scrollLeft += offset - (strip.clientWidth - button.offsetWidth) / 2;
      }
    };
    reveal();
    // 侧栏开合和刷新按钮文案变化都会改变标签栏的可用宽度。
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [active, lang, hasCounts]);
  return (
    <div className="panel-header records-header">
      <div className="records-tabs" role="tablist" aria-label={t('明细类别', 'Record type')}>
        {(Object.keys(tabs) as K[]).map(key => (
          <button key={key} ref={active === key ? selected : undefined} type="button" role="tab" data-sec={key}
            aria-selected={key === active} onClick={() => select(key)}>
            {tabs[key][lang]}
            {rows && <span aria-hidden="true">{rows[key].length}</span>}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

const initialFilters = { strategy: '', venue: '', query: '' };
type Filters = typeof initialFilters;
const RecordFiltersContext = createContext<[Filters, (filters: Filters) => void] | null>(null);

/** 筛选仅在本次交易明细浏览期间共享，离开入口时随页面释放。 */
export function RecordFiltersProvider({ children }: { children: React.ReactNode }) {
  const filters = useState(initialFilters);
  return <RecordFiltersContext value={filters}>{children}</RecordFiltersContext>;
}

/** 独立挂载的列表使用本地筛选，组合视图沿用同一组查询条件。 */
export function useRecordFilters() {
  const shared = useContext(RecordFiltersContext);
  const local = useState(initialFilters);
  return shared ?? local;
}

/** 按来源展示可用的筛选项和分页。账本仅使用市场筛选，覆盖没有策略归属的实仓。 */
export function RecordToolbar({ filters, change, strategies, showUnassigned, paging, setPage }: {
  filters: Filters;
  change: (filters: Filters) => void;
  strategies?: readonly { instance_id: string; name: string }[];
  showUnassigned?: boolean;
  paging: { page: number; pages: number; range: string };
  setPage: (page: number) => void;
}) {
  const { t } = useI18n();
  const { page, pages, range } = paging;
  const update = (patch: Partial<Filters>) => {
    change({ ...filters, ...patch });
    setPage(1);
  };
  const hasMarketFilter = filters.venue || filters.query;
  const filtered = hasMarketFilter || (strategies && filters.strategy);
  return (
    <div className="list-toolbar records-toolbar">
      <div className="record-filters">
        {strategies && (
          <select className="nav-search-input" aria-label={t('策略', 'Strategy')} value={filters.strategy}
            onChange={event => update({ strategy: event.target.value })}>
            <option value="">{t('全部策略', 'All Strategies')}</option>
            {strategies.map(s => <option key={s.instance_id} value={s.instance_id}>{s.name}</option>)}
            {showUnassigned && <option value="__unowned__">{t('未归属记录', 'Unassigned')}</option>}
          </select>
        )}
        <select className="nav-search-input" aria-label={t('交易所', 'Exchange')} value={filters.venue}
          onChange={event => update({ venue: event.target.value })}>
          <option value="">{t('全部交易所', 'All Exchanges')}</option>
          {ALL_EXCHANGES.map(venue => <option key={venue} value={venue}>{venue.toUpperCase()}</option>)}
        </select>
        <input type="search" className="nav-search-input" aria-label={t('币对或币种', 'Pair or asset')}
          value={filters.query} onChange={event => update({ query: event.target.value })}
          placeholder={t('搜索币对或币种', 'Search pair or asset')} />
      </div>
      <div className="row-actions">
        {filtered && (
          <button type="button" className="btn btn-xs btn-tinted"
            onClick={() => update(strategies ? initialFilters : { venue: '', query: '' })}>
            {t('重置', 'Reset')}
          </button>
        )}
        <span className="muted">{filtered && t('筛选后 ', 'Filtered · ')}{range}</span>
        {pages > 1 && (
          <>
            <button type="button" className="btn btn-xs" aria-label={t('上一页', 'Previous page')}
              disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button>
            <span className="mono muted">{page} / {pages}</span>
            <button type="button" className="btn btn-xs" aria-label={t('下一页', 'Next page')}
              disabled={page >= pages} onClick={() => setPage(page + 1)}>→</button>
          </>
        )}
      </div>
    </div>
  );
}

/** 两端账本按交易所原始行筛选和分页，表格仅接收当前端可见的字段。 */
export function LedgerRecords<O extends DeskPublicOrder, T extends DeskPublicTrade>(props: {
  id: string;
  ledger?: { positions?: DeskPublicPosition[]; orders?: O[]; trades?: T[] };
  actions?: React.ReactNode;
  summary?: React.ReactNode;
  positions: (rows: DeskPublicPosition[]) => React.ReactNode;
  orders: (rows: O[]) => React.ReactNode;
  trades: (rows: T[]) => React.ReactNode;
}) {
  const { isEn, t } = useI18n();
  const [filters, change] = useRecordFilters();
  const { active, select, page, setPage } = useRecordTab(ledgerRecordTabs);
  const rows = {
    positions: props.ledger?.positions ?? [],
    orders: props.ledger?.orders ?? [],
    trades: props.ledger?.trades ?? [],
  };

  // 仅筛选当前标签，保留各类记录的字段类型。切页后重置仓位归属查询。
  const renderRows = <R extends { exchange: string; symbol: string }>(list: R[], render: (rows: R[]) => React.ReactNode) => {
    const filtered = Boolean(filters.venue || filters.query);
    const matches = filtered ? list.filter(row => matchesRecordMarket(row, filters)) : list;
    const paging = paginateStrategyRows(matches, page, RECORD_PAGE_SIZE, isEn);
    const key = JSON.stringify([filters.venue, filters.query, paging.page, active]);
    return (
      <>
        <RecordToolbar filters={filters} change={change} paging={paging} setPage={setPage} />
        {props.summary}
        <div key={key}>
          {filtered && !matches.length
            ? <p className="panel-body muted">{t('没有符合筛选条件的记录', 'No matching records')}</p>
            : render(paging.rows)}
        </div>
      </>
    );
  };

  const renderActiveTab = () => {
    if (!props.ledger) {
      return <div className="panel-body muted" role="status">{t('等待交易所账本同步…', 'Waiting for exchange records…')}</div>;
    }
    switch (active) {
      case 'positions': return renderRows(rows.positions, props.positions);
      case 'orders': return renderRows(rows.orders, props.orders);
      case 'trades': return renderRows(rows.trades, props.trades);
    }
  };

  return (
    <section className="panel records-panel" id={props.id}>
      <RecordTabs tabs={ledgerRecordTabs} active={active} select={select} rows={props.ledger && rows}>
        {props.actions}
      </RecordTabs>
      {renderActiveTab()}
    </section>
  );
}
