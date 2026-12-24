/**
 * 现货底仓全局 Beta 对冲单页（`adm-macro-hedge`）：
 * 对齐 `MacroHedgeSnapshot`、`POST /api/admin/treasury/macro-hedge/sync` `{ hedge_exchange }` 与 `DELETE /api/admin/treasury/macro-hedge`。
 * 全部建仓同步与解除空单高危实盘操作配备二次确认弹窗、`busy` 防连点互斥锁、未水合空值 `'—'` 诚实展示与真实执行回执横幅。
 */

import React, { useEffect, useState } from 'react';
import { fmtNum, fmtUsd, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
  type MacroHedgeSnapshot,
} from '../../types/domain';

interface MacroHedgeSyncResponse {
  ok?: boolean;
  hedge_exchange?: ExchangeId;
  orders_submitted?: number;
  hedged_assets_count?: number;
  total_hedged_usd?: string | number;
  macro_hedge?: MacroHedgeSnapshot;
  message?: string;
}

export default function MacroHedgePage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const mh = state?.treasury?.macro_hedge;
  const [hedgeExchange, setHedgeExchange] = useState<ExchangeId>(mh?.hedge_exchange || 'binance');
  const [busy, setBusy] = useState(false);
  const [lastOutcomeSummary, setLastOutcomeSummary] = useState<string | null>(null);
  const [lastErrorBanner, setLastErrorBanner] = useState<{
    status?: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (mh?.hedge_exchange) {
      setHedgeExchange(mh.hedge_exchange);
    }
  }, [mh?.hedge_exchange]);

  const recordMacroHedgeError = (err: unknown) => {
    const status =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : undefined;
    const message = err instanceof Error ? err.message : String(err);
    setLastOutcomeSummary(null);
    setLastErrorBanner({ status, message });
    onToast(message, true);
  };

  const syncMacroHedge = async () => {
    if (busy) return;
    if (onRequestConfirm) {
      const ok = await onRequestConfirm({
        title: t('确认同步建立 1x 永续空头宏观底仓对冲', 'Confirm Syncing 1x Perpetual Short Macro Hedge'),
        subject: {
          label: t('目标对冲交易所', 'Hedge Exchange'),
          value: `${hedgeExchange.toUpperCase()}${
            mh?.total_spot_beta_usd != null
              ? ` · ${t('现货 Beta 估值', 'Spot Beta')} ${fmtUsd(mh.total_spot_beta_usd, 2)}`
              : ''
          }`,
        },
        message: t(
          `将向 ${hedgeExchange.toUpperCase()} 提交 { hedge_exchange: "${hedgeExchange}" }，按全所非稳定币现货净库存自动校准 1x Delta 中性永续空头仓位。确定执行吗？`,
          `Submit { hedge_exchange: "${hedgeExchange}" } to synchronize 1x delta-neutral perpetual short positions against total spot inventory?`
        ),
        consequence: t(
          '实盘模式下将在所选合约场所发送真实永续空头/减仓调平委托并占用保证金。',
          'In LIVE mode, real perpetual hedge orders will be dispatched on the selected venue.'
        ),
        confirmLabel: t('确认同步 1x 宏观空单', 'Sync 1x Macro Hedge'),
        danger: state?.stats?.execution_mode === 'live',
      });
      if (!ok) return;
    }

    setBusy(true);
    setLastErrorBanner(null);
    try {
      const res = await adminApiFetch<MacroHedgeSyncResponse>(
        apiConfig,
        '/api/admin/treasury/macro-hedge/sync',
        {
          method: 'POST',
          body: JSON.stringify({ hedge_exchange: hedgeExchange }),
        }
      );
      const effectiveVenue = (
        res.hedge_exchange ||
        res.macro_hedge?.hedge_exchange ||
        hedgeExchange
      ).toUpperCase();
      const effectiveHedgedUsd =
        res.total_hedged_usd ?? res.macro_hedge?.total_hedged_usd;
      const details: string[] = [
        t(`对冲场所 ${effectiveVenue}`, `Venue ${effectiveVenue}`),
      ];
      if (res.hedged_assets_count !== undefined) {
        details.push(t(`覆盖 ${res.hedged_assets_count} 个币种`, `${res.hedged_assets_count} assets`));
      }
      if (res.orders_submitted !== undefined) {
        details.push(t(`执行 ${res.orders_submitted} 笔调仓单`, `${res.orders_submitted} orders`));
      }
      if (effectiveHedgedUsd !== undefined) {
        details.push(
          `${t('已对冲名义价值', 'Hedged Notional')} ${fmtUsd(effectiveHedgedUsd, 2)}`
        );
      }
      if (res.message) {
        details.push(res.message);
      }
      const summary = details.join(' · ');
      setLastOutcomeSummary(summary);
      onToast(
        res.message ||
          t(
            `已同步 1x 宏观空单保护 (${summary})`,
            `1x macro hedge synced (${summary})`
          )
      );
      onRefresh();
    } catch (err) {
      recordMacroHedgeError(err);
    } finally {
      setBusy(false);
    }
  };

  const unwindMacroHedge = async () => {
    if (busy) return;
    if (onRequestConfirm) {
      const ok = await onRequestConfirm({
        title: t('确认一键解除全部宏观现货底仓对冲空单', 'Confirm Unwinding Macro Spot Inventory Hedge'),
        subject: {
          label: t('当前已对冲名义价值', 'Current Short Hedge Notional'),
          value: fmtUsd(mh?.total_hedged_usd, 2),
        },
        message: t(
          '将立即平仓解除全部宏观底仓永续空单保护。确定继续吗？',
          'Unwind and close all 1x perpetual short macro hedge positions immediately?'
        ),
        consequence: t(
          '解除后全所预置现货底仓将完全暴露于市场单边下跌风险，且平仓将产生 Taker 手续费。',
          'Unwinding exposes pre-funded spot inventory to directional market drawdown and incurs closing fees.'
        ),
        confirmLabel: t('确认解除宏观对冲', 'Unwind Macro Hedge'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusy(true);
    setLastErrorBanner(null);
    try {
      const res = await adminApiFetch<{ message?: string }>(
        apiConfig,
        '/api/admin/treasury/macro-hedge',
        {
          method: 'DELETE',
        }
      );
      const summary =
        res.message || t('已解除全部宏观现货底仓对冲空单', 'Macro spot inventory hedge unwound');
      setLastOutcomeSummary(summary);
      onToast(summary);
      onRefresh();
    } catch (err) {
      recordMacroHedgeError(err);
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
            {mh === undefined
              ? '—'
              : mh.auto_sync_enabled
                ? t('已对冲保护', 'Active')
                : t('未开启', 'Inactive')}
          </div>
          <div className="kpi-sub">
            {t('覆盖率: ', 'Coverage: ')}
            {mh?.overall_coverage_pct != null ? `${fmtNum(mh.overall_coverage_pct, 1)}%` : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('全所现货库存 Beta 估值', 'Total Spot Beta')}</span>
          <div className="kpi-value">{fmtUsd(mh?.total_spot_beta_usd, 2)}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('已开立 1x 永续空单名义价值', '1x Short Hedge Notional')}</span>
          <div className="kpi-value pos">{fmtUsd(mh?.total_hedged_usd, 2)}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('未对冲残余净 Beta 敞口', 'Net Unhedged Beta')}</span>
          <div className="kpi-value">{fmtUsd(mh?.net_unhedged_beta_usd, 2)}</div>
        </div>
      </div>

      {lastErrorBanner ? (
        <div id="macro-hedge-error-banner" className="alert-banner tone-neg" role="alert">
          <span>
            <strong>
              {lastErrorBanner.status === 403
                ? t(
                    '实盘风控策略拦截 (403 Forbidden)：',
                    'Live Risk Policy Blocked Direct Macro Hedge (403 Forbidden): '
                  )
                : t('宏观对冲操作失败：', 'Macro Hedge Action Failed: ')}
            </strong>
            {lastErrorBanner.message}
          </span>
        </div>
      ) : null}

      {lastOutcomeSummary ? (
        <div id="macro-hedge-outcome-banner" className="alert-banner tone-cyan" role="status">
          <span>
            <strong>{t('最近宏观对冲执行回执：', 'Latest Macro Hedge Execution: ')}</strong>
            {lastOutcomeSummary}
          </span>
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">
              {t('跨所现货搬砖底仓 1x 永续空单同步保护', '1x Perpetual Short Overlay for Cross-Venue Spot Inventory')}
            </h3>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t(
                '消除为跨所现货吃单套利预置 50% 币种底仓时的单边下跌风险，同时顺带收取正资金费率。',
                'Eliminates directional drawdown on pre-funded spot inventory while harvesting positive perp funding.'
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label={t('对冲合约交易所', 'Hedge Exchange')}
              className="nav-search-input"
              style={{ width: 'auto' }}
              disabled={busy}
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
              {busy ? t('执行中...', 'Running...') : t('同步 1x 宏观空单对冲', 'Sync 1x Macro Hedge')}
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
