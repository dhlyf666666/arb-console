/**
 * 观测台策略归因记录 7 维分页检索只读单页（`desk-strategy-records`）。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { deskApiFetch, type DeskApiClientConfig } from '../../api/deskHttpClient';
import { recordRowKey, RecordStatus, useI18n } from '@arb/web-core';
import { ALL_EXCHANGES, type StrategyRecordsPayload } from '../../types/deskDomain';
import { groupStrategyRecords, matchesRecord, paginateStrategyRows, type FilterableRecordRow, type StrategyRecordTabKey } from '@arb/web-core';

export default function StrategyRecordsPage({
  initialTab,
  apiConfig,
}: {
  initialTab?: string;
  apiConfig: DeskApiClientConfig;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [tab, setTab] = useState<StrategyRecordTabKey>(
    (initialTab as StrategyRecordTabKey) || 'positions'
  );
  const [snapshot, setSnapshot] = useState<StrategyRecordsPayload | null>(null);
  const [venue, setVenue] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab as StrategyRecordTabKey);
      setPage(1);
    }
  }, [initialTab]);

  const loadRecords = useCallback(async () => {
    try {
      const res = await deskApiFetch<StrategyRecordsPayload>(
        apiConfig,
        '/api/desk/strategy-records'
      );
      setSnapshot(res);
    } catch {
      // 保留上次只读快照
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const groups = useMemo(
    () => (snapshot ? groupStrategyRecords(snapshot, isEn) : null),
    [snapshot, isEn]
  );

  const filtered = useMemo(() => {
    if (!groups) return [];
    const list = groups[tab] || [];
    return list.filter((row) => matchesRecord(row, { tab, venue, query }));
  }, [groups, tab, venue, query]);

  const paged = useMemo(
    () => paginateStrategyRows(filtered, page, 20, isEn),
    [filtered, page, isEn]
  );

  return (
    <section id="view-desk-strategy-records" className="panel">
      <div className="panel-header">
        <div className="segmented" role="tablist">
          {(
            [
              ['positions', t('当前持仓', 'Positions')],
              ['executions', t('成交与回滚', 'Executions')],
              ['history', t('仓位历史', 'History')],
              ['orders', t('委托订单', 'Orders')],
              ['trades', t('交易所成交', 'Fills')],
              ['candidates', t('候选差价', 'Candidates')],
              ['balances', t('现货余额', 'Balances')],
            ] as const
          ).map(([k, labelTxt]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`seg-btn ${tab === k ? 'is-active' : ''}`}
              onClick={() => {
                setTab(k);
                setPage(1);
              }}
            >
              {labelTxt}
            </button>
          ))}
        </div>
      </div>
      <div className="list-toolbar">
        <div className="record-filters">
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
        <table>
          <thead>
            <tr>
              <th>{t('市场 / 币对', 'Market / Pair')}</th>
              <th>{t('状态 / 方向', 'Status')}</th>
              <th>{t('详情摘要', 'Summary')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.length > 0 ? (
              paged.rows.map((rawRow) => {
                const r = rawRow as FilterableRecordRow &
                  Record<string, unknown> & {
                    summary?: string;
                    amount?: string | number;
                    quantity?: string | number;
                  };
                return (
                  <tr key={recordRowKey(r)}>
                    <td className="mono">
                      {String(r.exchange || '').toUpperCase()} · {r.symbol || r.asset || '—'}
                    </td>
                    <td>
                      <RecordStatus value={r.status || r.side || ''} />
                    </td>
                    <td className="mono">
                      {r.summary || r.amount || r.quantity || '—'}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={3} className="muted">
                  {t('暂无匹配的策略明细记录', 'No matching strategy records')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
