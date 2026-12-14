/**
 * 交易所 API 账户与双模行情引擎管控单页（`adm-accounts`）：
 * 对齐 `state.stats.feed_mode`、`acc.clock_offset_ms`、`DELETE /api/admin/accounts/:id`、`/diagnostics` 与 `/api/admin/exchange-ledger/sync`。
 */

import React, { useState } from 'react';
import { fmtDateTime, fmtNum, useI18n } from '@arb/web-core';
import { buildUpdateExchangesPayload, fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload, ExchangeAccount } from '../../types/domain';
import { evaluateAccountAccessStatus, evaluateAccountPoolRows } from '../../utils/adminAccountMath';

export interface AccountsPageProps {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onOpenCreateAccount: () => void;
  onOpenEditAccount: (acc: ExchangeAccount) => void;
}

/** 对照最近一次凭据核验的结果与时间，危险权限提示始终可见。 */
function AccessCell({ account }: { account: ExchangeAccount }) {
  const { t, isEn } = useI18n();
  const access = evaluateAccountAccessStatus(account, isEn);
  return (
    <td>
      {account.withdraw_enabled_warning ? (
        <span className="tag tag-negative">{t('禁提币违规阻断', 'Withdraw Key Blocked')}</span>
      ) : (
        <span className={`tag tag-${access.tone}`}>{access.label}</span>
      )}
      {account.last_auth_check_ms != null && (
        <div className="muted mono">{fmtDateTime(account.last_auth_check_ms)}</div>
      )}
    </td>
  );
}

export default function AccountsPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onOpenCreateAccount,
  onOpenEditAccount,
}: AccountsPageProps): React.ReactElement {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const accounts = state?.accounts ?? [];
  const poolRows = evaluateAccountPoolRows(state?.account_pool_usage ?? []);
  const feedMode = state?.stats?.feed_mode;

  const switchFeedMode = async (mode: 'simulated' | 'hybrid_auto' | 'live') => {
    try {
      const bundle = await fetchAdminConfigBundle(apiConfig);
      const payload = buildUpdateExchangesPayload(bundle.config, {
        feed_mode: mode,
        fallbackExecutionMode: state?.stats?.execution_mode,
      });
      await adminApiFetch(apiConfig, '/api/admin/config/exchanges', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onToast(t(`行情数据源已切换至 ${mode}`, `Feed mode switched to ${mode}`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const runDiagnostics = async (acc: ExchangeAccount) => {
    setBusyId(acc.account_id);
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        clock_offset_ms?: number;
        summary?: string;
        message?: string;
      }>(
        apiConfig,
        `/api/admin/accounts/${encodeURIComponent(acc.account_id)}/diagnostics`,
        { method: 'POST', body: '{}' }
      );
      onToast(
        res.summary ||
          res.message ||
          t(
            `${acc.label} 诊断通过 (时钟偏移 ${res.clock_offset_ms ?? 0}ms)`,
            `${acc.label} healthy (clock drift ${res.clock_offset_ms ?? 0}ms)`
          )
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  };

  const syncLedger = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/exchange-ledger/sync', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已触发六所真实余额、委托与永续实仓全量对账同步', 'Live exchange ledger sync triggered'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const removeAccount = async (acc: ExchangeAccount) => {
    const ok = await onRequestConfirm({
      title: t(`确认删除交易所账户 ${acc.label}`, `Delete Account ${acc.label}`),
      message: t(
        '删除后使用该账户的策略路由将不再向该账户发单。是否继续删除？',
        'Strategies bound to this account will stop routing orders to it. Proceed?'
      ),
      confirmLabel: t('确认删除', 'Delete'),
      danger: true,
    });
    if (!ok) return;

    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/accounts/${encodeURIComponent(acc.account_id)}`,
        { method: 'DELETE' }
      );
      onToast(t(`账户 ${acc.label} 已安全移除`, `Account ${acc.label} deleted`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-adm-accounts" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            {t('交易所账户', 'Exchange Accounts')} ({accounts.length})
          </h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-xs" onClick={syncLedger}>
              {t('立即同步实仓账本', 'Sync Live Ledger')}
            </button>
            <button type="button" className="btn btn-xs btn-primary" onClick={onOpenCreateAccount}>
              {t('+ 绑定新交易所账户', '+ Bind Account')}
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('账户 ID / 别名', 'Account / Label')}</th>
                <th>{t('密钥访问 / 检查时间', 'Key Access / Last Check')}</th>
                <th>{t('交易所 / 环境', 'Exchange / Env')}</th>
                <th>{t('脱敏凭据 / 时钟偏移', 'Masked Key / Clock Drift')}</th>
                <th>{t('合约费率 / 杠杆', 'Perp Fee / Lev')}</th>
                <th>{t('操作', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.length > 0 ? (
                accounts.map((acc) => (
                  <tr key={acc.account_id}>
                    <td>
                      <strong>{acc.label}</strong>
                      <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                        {acc.account_id} · v{acc.version ?? 1}
                      </div>
                    </td>
                    <AccessCell account={acc} />
                    <td>
                      <span className="tag tag-cyan mono">{acc.exchange.toUpperCase()}</span>{' '}
                      <span className="tag">{acc.environment}</span>
                    </td>
                    <td>
                      <span className="mono">{acc.masked_api_key || '—'}</span>
                      {acc.clock_offset_ms != null && (
                        <div className="muted">{t('时钟偏移', 'Clock drift')} {acc.clock_offset_ms} ms</div>
                      )}
                    </td>
                    <td className="mono">
                      M:{acc.perp_maker_bps} / T:{acc.perp_taker_bps} bps · {acc.max_leverage}x
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-xs btn-tinted"
                          disabled={busyId === acc.account_id}
                          onClick={() => runDiagnostics(acc)}
                        >
                          {t('诊断', 'Diagnose')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onOpenEditAccount(acc)}
                        >
                          {t('编辑', 'Edit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          onClick={() => removeAccount(acc)}
                        >
                          {t('删除', 'Delete')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="muted">
                    {t('尚未绑定任何交易所 API 账户，点击右上角绑定', 'No exchange accounts configured yet')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {poolRows.length > 0 ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('同账户池多策略资金配额占用率核对', 'Shared Account Pool Capital Allocation Check')}</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('账户', 'Account')}</th>
                  <th>{t('真实钱包权益', 'Wallet Equity')}</th>
                  <th>{t('策略分配总额', 'Total Allocated')}</th>
                  <th>{t('超额分配预警', 'Allocation Status')}</th>
                </tr>
              </thead>
              <tbody>
                {poolRows.map((row) => (
                  <tr key={row.account_id}>
                    <td>
                      <strong>{row.label}</strong> ({row.exchange.toUpperCase()})
                    </td>
                    <td className="mono">${fmtNum(row.wallet_equity_usd, 2)}</td>
                    <td className="mono">${fmtNum(row.total_allocated_usd, 2)}</td>
                    <td>
                      <span className={`tag ${row.isOverAllocated ? 'tag-warning' : 'tag-positive'}`}>
                        {row.isOverAllocated
                          ? t(`超配 ${fmtNum(row.over_allocation_ratio, 2)}x`, `Over-allocated ${fmtNum(row.over_allocation_ratio, 2)}x`)
                          : t('配额健康', 'Within Equity')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">{t('行情数据源', 'Market Data Feed')}</h3>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t(
                '混合自愈模式优先直连六所主网实时 WebSocket，遇断连自动热重连',
                'Hybrid Auto connects to live 6-exchange public WebSockets with automatic failover'
              )}
            </div>
          </div>
          <div className="segmented">
            {(
              [
                ['live', t('纯主网 WS (Live)', 'Live WS Only')],
                ['hybrid_auto', t('主网优先自愈 (Hybrid)', 'Hybrid Auto')],
                ['simulated', t('离线仿真沙盒 (Sim)', 'Simulated')],
              ] as const
            ).map(([m, labelTxt]) => (
              <button
                key={m}
                type="button"
                className={`seg-btn ${feedMode === m ? 'is-active' : ''}`}
                onClick={() => switchFeedMode(m)}
              >
                {labelTxt}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
