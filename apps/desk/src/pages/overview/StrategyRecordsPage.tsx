/**
 * 观测台策略归因记录 7 维分页检索只读单页（`desk-strategy-records`）。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deskApiFetch, type DeskApiClientConfig } from '../../api/deskHttpClient';
import {
  StrategyRecordsTable,
  groupStrategyRecords,
  matchesRecord,
  mergeLiveStateIntoRecordsSnapshot,
  paginateStrategyRows,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import {
  ALL_EXCHANGES,
  type DeskStatePayload,
  type StrategyRecordsPayload,
} from '../../types/deskDomain';

export default function StrategyRecordsPage({
  apiConfig,
  state,
  onOpenStrategyDetail,
}: {
  apiConfig: DeskApiClientConfig;
  state?: DeskStatePayload | null;
  onOpenStrategyDetail?: (instanceId: string) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const tabs = [
    ['positions', t('当前持仓', 'Positions')],
    ['executions', t('成交与回滚', 'Executions')],
    ['history', t('仓位历史', 'History')],
    ['orders', t('委托订单', 'Orders')],
    ['trades', t('交易所成交', 'Fills')],
    ['candidates', t('候选差价', 'Candidates')],
    ['balances', t('现货余额', 'Balances')],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);
  const [snapshot, setSnapshot] = useState<StrategyRecordsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [strategyFilter, setStrategyFilter] = useState('');
  const [venue, setVenue] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => setPage(1), [tab]);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await deskApiFetch<StrategyRecordsPayload>(
        apiConfig,
        '/api/desk/strategy-records'
      );
      setSnapshot(res);
    } catch {
      // 保留上次只读快照
    } finally {
      setLoading(false);
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const liveRevision = `${state?.exchange_ledger?.last_synced_at_ms ?? 0}:${state?.stats?.trades_filled ?? 0}:${state?.stats?.trades_rolled_back ?? 0}:${state?.positions?.length ?? 0}`;
  const prevRevisionRef = useRef(liveRevision);
  useEffect(() => {
    if (!state || prevRevisionRef.current === liveRevision) return;
    prevRevisionRef.current = liveRevision;
    void loadRecords();
  }, [liveRevision, loadRecords, state]);

  const effectiveSnapshot = useMemo(
    () => mergeLiveStateIntoRecordsSnapshot(snapshot, state),
    [snapshot, state]
  );

  const groups = useMemo(
    () => (effectiveSnapshot ? groupStrategyRecords(effectiveSnapshot, isEn) : null),
    [effectiveSnapshot, isEn]
  );

  const strategyNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of effectiveSnapshot?.strategies ?? []) {
      m.set(s.instance_id, s.name);
    }
    return m;
  }, [effectiveSnapshot]);

  const filtered = useMemo(() => {
    if (!groups) return [];
    const list = groups[tab] as unknown as Array<
      { strategy_ids: string[] } & Record<string, unknown>
    >;
    return list.filter((row) =>
      matchesRecord(row, {
        tab,
        strategy: tab === 'balances' ? '' : strategyFilter,
        venue,
        query,
      })
    );
  }, [groups, tab, strategyFilter, venue, query]);

  const paged = useMemo(
    () => paginateStrategyRows(filtered, page, 20, isEn),
    [filtered, page, isEn]
  );

  return (
    <section id="view-desk-strategy-records" className="panel">
      <div className="panel-header">
        <div className="segmented" role="tablist">
          {tabs.map(([k, labelTxt]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`seg-btn ${tab === k ? 'is-active' : ''}`}
              onClick={() => setTab(k)}
            >
              <span>{labelTxt}</span>
              {groups ? (
                <span aria-hidden="true" className="muted mono" style={{ marginLeft: 4, fontSize: 'var(--text-caption-1)' }}>
                  {groups[k].length}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-xs btn-tinted"
          disabled={loading}
          onClick={loadRecords}
        >
          {loading ? t('加载中...', 'Loading...') : t('刷新明细', 'Refresh')}
        </button>
      </div>
      <div className="list-toolbar">
        <div className="record-filters">
          {tab !== 'balances' && (effectiveSnapshot?.strategies?.length ?? 0) > 0 ? (
            <select
              className="nav-search-input"
              aria-label={t('策略', 'Strategy')}
              value={strategyFilter}
              onChange={(e) => {
                setStrategyFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('全部策略', 'All Strategies')}</option>
              {(effectiveSnapshot?.strategies ?? []).map((s) => (
                <option key={s.instance_id} value={s.instance_id}>
                  {s.name}
                </option>
              ))}
              {tab !== 'candidates' ? (
                <option value="__unowned__">{t('未归属记录', 'Unassigned')}</option>
              ) : null}
            </select>
          ) : null}
          <select
            className="nav-search-input"
            aria-label={t('交易所', 'Exchange')}
            value={venue}
            onChange={(e) => {
              setVenue(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('全部交易所', 'All Venues')}</option>
            {ALL_EXCHANGES.map((ex) => (
              <option key={ex} value={ex}>
                {ex.toUpperCase()}
              </option>
            ))}
          </select>
          <input
            type="search"
            className="nav-search-input mono"
            aria-label={t('筛选币对', 'Filter pair')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t('筛选币对...', 'Filter pair...')}
          />
        </div>
        <div className="row-actions">
          <span className="muted mono">{paged.range}</span>
          {paged.pages > 1 ? (
            <div className="row-actions">
              <button
                id="btn-desk-records-prev"
                type="button"
                className="btn btn-xs"
                aria-label={t('上一页', 'Previous page')}
                disabled={paged.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ← {t('上一页', 'Prev')}
              </button>
              <span className="mono muted">
                {paged.page} / {paged.pages}
              </span>
              <button
                id="btn-desk-records-next"
                type="button"
                className="btn btn-xs"
                aria-label={t('下一页', 'Next page')}
                disabled={paged.page >= paged.pages}
                onClick={() => setPage((p) => Math.min(paged.pages, p + 1))}
              >
                {t('下一页', 'Next')} →
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className="table-wrap">
        <StrategyRecordsTable
          tab={tab}
          rows={paged.rows}
          strategyNameMap={strategyNameMap}
          showStrategyColumn={tab !== 'balances'}
          onSelectStrategy={onOpenStrategyDetail}
        />
      </div>
    </section>
  );
}
