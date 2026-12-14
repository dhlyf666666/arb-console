/**
 * 策略全量归因明细单页（`adm-strategy-records`）：按策略与 7 大维度分页检索成交、对冲、持仓与订单流水。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { recordRowKey, RecordStatus, PnlAmount, useI18n } from '@arb/web-core';
import type { StrategyRecordsPayload } from '../../types/domain';
import { groupStrategyRecords, matchesRecord, paginateStrategyRows, type StrategyRecordTabKey } from '@arb/web-core';

export default function StrategyRecordsPage({
  initialTab,
  apiConfig,
}: {
  initialTab?: string;
  apiConfig: ApiClientConfig;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [tab, setTab] = useState<StrategyRecordTabKey>(
    (initialTab as StrategyRecordTabKey) || 'positions'
  );
  const [snapshot, setSnapshot] = useState<StrategyRecordsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [strategyFilter, setStrategyFilter] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [queryFilter, setQueryFilter] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab as StrategyRecordTabKey);
      setPage(1);
    }
  }, [initialTab]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<StrategyRecordsPayload>(
        apiConfig,
        '/api/admin/strategy-records'
      );
      setSnapshot(res);
    } catch {
      // 保留上次成功快照
    } finally {
      setLoading(false);
    }
  }, [apiConfig]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const groups = useMemo(
    () => (snapshot ? groupStrategyRecords(snapshot, isEn) : null),
    [snapshot, isEn]
  );

  const strategyNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of snapshot?.strategies ?? []) {
      m.set(s.instance_id, s.name);
    }
    return m;
  }, [snapshot]);

  const activeRows = useMemo(() => {
    if (!groups) return [];
    const list = groups[tab] as unknown as Array<
      { strategy_ids: string[] } & Record<string, unknown>
    >;
    return list.filter((row) =>
      matchesRecord(row, {
        tab,
        strategy: tab === 'balances' ? '' : strategyFilter,
        venue: venueFilter,
        query: queryFilter,
      })
    );
  }, [groups, tab, strategyFilter, venueFilter, queryFilter]);

  const paged = useMemo(
    () => paginateStrategyRows(activeRows, page, 20, isEn),
    [activeRows, page, isEn]
  );

  return (
    <section id="view-adm-strategy-records" className="panel">
      <div className="panel-header">
        <div className="segmented" role="tablist">
          {(
            [
              ['positions', t('当前持仓', 'Positions')],
              ['executions', t('成交与回滚', 'Executions')],
              ['history', t('仓位历史', 'History')],
              ['orders', t('委托订单', 'Orders')],
              ['trades', t('交易所成交', 'Trades')],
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

        <button
          type="button"
          className="btn btn-xs btn-tinted"
          disabled={loading}
          onClick={refresh}
        >
          {loading ? t('加载中...', 'Loading...') : t('刷新全部明细', 'Refresh')}
        </button>
      </div>

      <div className="list-toolbar">
        <div className="record-filters">
          {tab !== 'balances' ? (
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
              {(snapshot?.strategies ?? []).map((s) => (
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
            value={venueFilter}
            onChange={(e) => {
              setVenueFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{t('全部交易所', 'All Exchanges')}</option>
            {['binance', 'okx', 'bybit', 'hyperliquid', 'hotcoin', 'astralx'].map((ex) => (
              <option key={ex} value={ex}>
                {ex.toUpperCase()}
              </option>
            ))}
          </select>

          <input
            type="search"
            className="nav-search-input mono"
            aria-label={t('币对或币种', 'Pair or asset')}
            value={queryFilter}
            onChange={(e) => {
              setQueryFilter(e.target.value);
              setPage(1);
            }}
            placeholder={t('检索币对或币种 (BTC/USDT)...', 'Search pair or asset...')}
          />
        </div>
        <div className="row-actions">
          <span className="muted">{paged.range}</span>
          {paged.pages > 1 ? (
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-xs"
                aria-label={t('上一页', 'Previous page')}
                disabled={paged.page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ←
              </button>
              <span className="mono muted">
                {paged.page} / {paged.pages}
              </span>
              <button
                type="button"
                className="btn btn-xs"
                aria-label={t('下一页', 'Next page')}
                disabled={paged.page >= paged.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                →
              </button>
            </div>
          ) : null}
        </div>

      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('币对 / 交易所', 'Market / Venue')}</th>
              {tab !== 'balances' ? <th>{t('关联策略', 'Strategy')}</th> : null}
              <th>{t('核心数量 / 价格', 'Details')}</th>
              <th>{t('状态 / 盈亏', 'Status / PnL')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.length > 0 ? (
              paged.rows.map((row) => {
                const stratNames =
                  row.strategy_ids.length > 0
                    ? row.strategy_ids.map((id) => strategyNameMap.get(id) || id).join(', ')
                    : t('未归属', 'Unassigned');
                return (
                  <tr key={recordRowKey(row)}>
                    <td>
                      <strong>{String(row.symbol || row.asset || row.route_key || '—')}</strong>
                      <div className="muted mono" style={{ fontSize: 'var(--text-caption-1)' }}>
                        {String(row.exchange || '').toUpperCase()}
                      </div>
                    </td>
                    {tab !== 'balances' ? <td>{stratNames}</td> : null}
                    <td className="mono">
                      {String(
                        row.summary ||
                          row.amount ||
                          row.quantity ||
                          row.executed_qty ||
                          row.qty ||
                          row.base_qty ||
                          '—'
                      )}
                    </td>
                    <td>
                      {row.realized_pnl_usd !== undefined ? (
                        <span className="mono"><PnlAmount value={row.realized_pnl_usd} /></span>
                      ) : (
                        <RecordStatus value={String(row.status || '')} />
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={4} className="muted">
                  {t('暂无匹配明细记录', 'No matching records')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
