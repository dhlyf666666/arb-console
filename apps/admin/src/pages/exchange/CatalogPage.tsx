/**
 * 六所全量交易对目录同步单页（`adm-catalog`）：对齐 `venue_sync_statuses`、`deposit_enabled`/`withdraw_enabled` 与 `POST /api/admin/catalog/sync`。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDateTime, fmtUsd, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { VirtualTable } from '../../components/VirtualTableBody';
import type { InstrumentSpec, VenueCatalogSyncStatus } from '../../types/domain';

export default function CatalogPage({
  apiConfig,
  onToast,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [specs, setSpecs] = useState<InstrumentSpec[]>([]);
  const [statuses, setStatuses] = useState<VenueCatalogSyncStatus[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await adminApiFetch<{
        specs?: InstrumentSpec[];
        venue_sync_statuses?: VenueCatalogSyncStatus[];
        sync_statuses?: VenueCatalogSyncStatus[];
      }>(apiConfig, '/api/admin/catalog');
      setSpecs(res.specs || []);
      setStatuses(res.venue_sync_statuses || res.sync_statuses || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleSync = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/catalog/sync', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('六所合约乘数与步长规格已从各交易所公开 API 同步更新', '6-venue instrument specs synced'));
      await loadCatalog();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return specs;
    return specs.filter(
      (s) =>
        s.symbol.toUpperCase().includes(q) || s.exchange.toUpperCase().includes(q)
    );
  }, [specs, query]);

  return (
    <section id="view-adm-catalog" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        {statuses.map((s) => {
          const totalInstruments = (s.spot_pairs_count ?? 0) + (s.perp_pairs_count ?? 0);
          return (
            <div key={s.exchange} className="kpi-card">
              <span className="kpi-label">{s.exchange.toUpperCase()}</span>
              <div className="kpi-value">{totalInstruments}</div>
              <div className="kpi-sub">
                {t('现货', 'Spot')} {s.spot_pairs_count ?? 0} · {t('永续', 'Perp')} {s.perp_pairs_count ?? 0}
                <div className={s.last_error ? 'neg' : 'muted'}>{s.last_error || fmtDateTime(s.last_sync_ms)}</div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="panel">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h3 className="panel-title">
              {t('全市场标准化交易对目录', 'Normalized Instrument Catalog')} ({filtered.length})
            </h3>
            <input
              type="search"
              className="nav-search-input mono"
              style={{ width: 220 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('筛选币对...', 'Filter symbol...')}
            />
          </div>
          <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={handleSync}>
            {busy ? t('同步中...', 'Syncing...') : t('从六所实时同步规格', 'Sync Live Exchange Specs')}
          </button>
        </div>

        <VirtualTable
          items={filtered}
          colSpan={5}
          emptyMessage={t('暂无交易对规格数据', 'No instrument specs loaded')}
          renderHeader={() => (
            <tr>
              <th>{t('交易所 / 类型', 'Exchange / Type')}</th>
              <th>{t('标准符号', 'Symbol')}</th>
              <th>{t('价格 Tick / 数量步长', 'Price Tick / Qty Step')}</th>
              <th>{t('最小名义金额', 'Min Notional')}</th>
              <th>{t('交易与充提状态', 'Trading & Wallet')}</th>
            </tr>
          )}
          getRowKey={(sp) => `${sp.exchange}-${sp.instrument}-${sp.symbol}`}
          renderRowCells={(sp) => {
            const isActive = sp.trading_active !== false;
            return (
              <>
                <td className="mono">
                  <strong>{sp.exchange.toUpperCase()}</strong> · {sp.instrument.toUpperCase()}
                </td>
                <td className="mono">{sp.symbol}</td>
                <td className="mono">
                  {sp.price_tick} / {sp.qty_step}
                </td>
                <td className="mono">{fmtUsd(sp.min_notional_usd, 2)}</td>
                <td>
                  <span className={`tag ${isActive ? 'tag-positive' : 'tag-negative'}`}>
                    {isActive ? t('交易正常', 'Active') : t('暂停交易', 'Halted')}
                  </span>{' '}
                  <span className={`tag ${sp.deposit_enabled && sp.withdraw_enabled ? 'tag-cyan' : 'tag-warning'}`}>
                    {sp.deposit_enabled && sp.withdraw_enabled
                      ? t('充提正常', 'D/W Open')
                      : t('充提受限', 'D/W Restricted')}
                  </span>
                </td>
              </>
            );
          }}
        />
      </div>
    </section>
  );
}
