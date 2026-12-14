/**
 * 现货底仓全局 Beta 对冲单页（`adm-macro-hedge`）：
 * 对齐 `MacroHedgeSnapshot`（`auto_sync_enabled`, `overall_coverage_pct`, `rows`）、`POST /api/admin/treasury/macro-hedge/sync` 与 `DELETE /api/admin/treasury/macro-hedge`。
 */

import React, { useState } from 'react';
import { fmtNum, fmtUsd, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
} from '../../types/domain';

export default function MacroHedgePage({
  state,
  apiConfig,
  onToast,
  onRefresh,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const mh = state?.treasury?.macro_hedge;
  const [hedgeExchange, setHedgeExchange] = useState<ExchangeId>(mh?.hedge_exchange || 'binance');
  const [busy, setBusy] = useState(false);

  const syncMacroHedge = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/macro-hedge/sync', {
        method: 'POST',
        body: JSON.stringify({ hedge_exchange: hedgeExchange }),
      });
      onToast(t('已按全所现货库存自动同步 1x Delta 中性合约空头保护', '1x Delta-neutral macro hedge synced'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const unwindMacroHedge = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/macro-hedge', {
        method: 'DELETE',
      });
      onToast(t('已解除宏观现货底仓对冲空单', 'Macro spot inventory hedge unwound'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-macro-hedge" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('宏观底仓对冲状态', 'Macro Hedge Status')}</span>
          <div className="kpi-value">
            {mh?.auto_sync_enabled ? t('已对冲保护', 'Active') : t('未开启', 'Inactive')}
          </div>
          <div className="kpi-sub">
            {t('覆盖率: ', 'Coverage: ')}
            {fmtNum(mh?.overall_coverage_pct ?? 0, 1)}%
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('全所现货库存 Beta 估值', 'Total Spot Beta')}</span>
          <div className="kpi-value">{fmtUsd(mh?.total_spot_beta_usd ?? 0, 2)}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('已开立 1x 永续空单名义价值', '1x Short Hedge Notional')}</span>
          <div className="kpi-value pos">{fmtUsd(mh?.total_hedged_usd ?? 0, 2)}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('未对冲残余净 Beta 敞口', 'Net Unhedged Beta')}</span>
          <div className="kpi-value">{fmtUsd(mh?.net_unhedged_beta_usd ?? 0, 2)}</div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">{t('跨所现货搬砖底仓 1x 永续空单同步保护', '1x Perpetual Short Overlay for Cross-Venue Spot Inventory')}</h3>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t(
                '消除为跨所现货吃单套利预置 50% 币种底仓时的单边下跌风险，同时顺带收取正资金费率。',
                'Eliminates directional drawdown on pre-funded spot inventory while harvesting positive perp funding.'
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              className="nav-search-input"
              style={{ width: 'auto' }}
              value={hedgeExchange}
              onChange={(e) => setHedgeExchange(e.target.value as ExchangeId)}
            >
              {ALL_EXCHANGES.map((ex) => (
                <option key={ex} value={ex}>
                  {ex.toUpperCase()}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={syncMacroHedge}>
              {t('同步 1x 宏观空单对冲', 'Sync 1x Macro Hedge')}
            </button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={unwindMacroHedge}>
              {t('一键解除宏观对冲', 'Unwind Macro Hedge')}
            </button>
          </div>
        </div>

        {(mh?.rows ?? []).length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('币种', 'Asset')}</th>
                  <th>{t('总现货库存', 'Spot Inventory')}</th>
                  <th>{t('宏观对冲空单量', 'Short Hedge Qty')}</th>
                  <th>{t('未对冲净敞口 / 覆盖率', 'Unhedged USD / Coverage')}</th>
                </tr>
              </thead>
              <tbody>
                {(mh?.rows ?? []).map((r) => (
                  <tr key={r.asset}>
                    <td>
                      <strong>{r.asset}</strong>
                    </td>
                    <td className="mono">{r.total_spot_inventory}</td>
                    <td className="mono">{r.macro_perp_short_qty}</td>
                    <td className="mono">
                      {fmtUsd(r.unhedged_beta_usd, 2)} ({fmtNum(r.coverage_pct, 1)}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
