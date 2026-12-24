/**
 * 交易所 API 账户与双模行情引擎管控单页（`adm-accounts`）：
 * 对齐 `state.stats.feed_mode`、`acc.clock_offset_ms`、`DELETE /api/admin/accounts/:id`、`/diagnostics` 与 `/api/admin/exchange-ledger/sync`。
 */

import React, { useState } from 'react';
import { fmtDateTime, useI18n, usePageTab } from '@arb/web-core';
import { buildUpdateExchangesPayload, fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { AccountPoolUsageView, DashboardStatePayload, ExchangeAccount } from '../../types/domain';
import { evaluateAccountAccessStatus } from '../../utils/adminAccountMath';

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
      {account.withdraw_permission_warning ? (
        <span className="tag tag-negative">{t('禁提币违规阻断', 'Withdraw Key Blocked')}</span>
      ) : (
        <span className={`tag tag-${access.tone}`}>{access.label}</span>
      )}
      {account.credential_access?.checked_at_ms != null && (
        <div className="muted mono">{fmtDateTime(account.credential_access.checked_at_ms)}</div>
      )}
      {access.hint && (
        <div
          className="muted"
          title={access.hint}
          style={{
            fontSize: 'var(--text-caption-2, 11px)',
            maxWidth: 220,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {access.hint}
        </div>
      )}
    </td>
  );
}

/** 按账户编号匹配独立推送的占用快照，账户列表尚未到达时仍可核对策略。 */
function AccountPoolTable({ accounts, usage }: {
  accounts: readonly ExchangeAccount[];
  usage?: readonly AccountPoolUsageView[];
}) {
  const { t } = useI18n();
  const byId = new Map(accounts.map((account) => [account.account_id, account]));
  return (
    <table>
      <thead>
        <tr>
          <th>{t('账户 / 交易所', 'Account / Exchange')}</th>
          <th>{t('占用策略', 'Assigned Strategies')}</th>
          <th>{t('重复配置的账户 ID', 'Duplicate Account IDs')}</th>
        </tr>
      </thead>
      <tbody>
        {usage?.map((row) => {
          const account = byId.get(row.account_id);
          return (
            <tr key={row.account_id}>
              <td>
                <strong>{account?.label || row.account_id}</strong>
                {account && <div className="muted mono">{account.exchange.toUpperCase()} · {row.account_id}</div>}
              </td>
              <td>
                {row.active_instances.length === 0 && <span className="muted">{t('暂无占用', 'Unassigned')}</span>}
                {row.active_instances.map((strategy) => (
                  <div key={strategy.instance_id}>
                    <strong>{strategy.instance_name || strategy.instance_id}</strong>{' '}
                    <span className="muted" title={strategy.claimed_symbols.join(', ')}>
                      {strategy.target_leverage}x · {strategy.claimed_symbols.length} {t('个币对', 'pairs')}
                    </span>{' '}
                    {strategy.pause_new_orders && <span className="tag tag-warning">{t('暂停新单', 'New orders paused')}</span>}
                  </div>
                ))}
              </td>
              <td className="mono">{row.duplicate_of_account_ids.join(', ') || '—'}</td>
            </tr>
          );
        })}
        {!usage?.length && (
          <tr>
            <td colSpan={3} className="muted">
              {usage ? t('暂无账户池记录', 'No account pool records') : t('等待账户池数据', 'Waiting for account pool data')}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function formatAccountFeeOriginLabel(account: ExchangeAccount, t: (zh: string, en: string) => string): string {
  if (account.environment === 'local_paper') return '';
  const overrides = account.symbol_fee_overrides ?? [];
  const harvested = overrides.filter((o) => o.origin === 'fill_harvested').length;
  const apiExact = overrides.filter((o) => o.origin === 'exchange_api').length;
  if (harvested > 0) {
    return t(`成交校准 ${harvested} 币对`, `${harvested} fill-calibrated`);
  }
  if (account.spot_fee_origin === 'exchange_api' && account.perp_fee_origin === 'exchange_api') {
    return apiExact > 0
      ? t(`接口精准 (+${apiExact} 币对)`, `API Exact (+${apiExact})`)
      : t('接口精准', 'API Exact');
  }
  if (account.fee_source === 'exchange_api' && account.exchange !== 'astralx' && account.exchange !== 'hotcoin') {
    return apiExact > 0
      ? t(`接口精准 (+${apiExact} 币对)`, `API Exact (+${apiExact})`)
      : t('接口精准', 'API Exact');
  }
  if (account.exchange === 'astralx' && account.fee_source === 'exchange_api') {
    return t('现货精准·永续基线', 'Spot API · Perp VIP0');
  }
  return t('VIP0 保守基线', 'VIP0 Baseline');
}

/** 显示交易所账户快照和对应账户的操作入口。 */
function AccountRow({ account, busy, onDiagnose, onEdit, onRemove }: {
  account: ExchangeAccount;
  busy: boolean;
  onDiagnose: (account: ExchangeAccount) => void;
  onEdit: (account: ExchangeAccount) => void;
  onRemove: (account: ExchangeAccount) => void;
}) {
  const { t } = useI18n();
  const originLabel = formatAccountFeeOriginLabel(account, t);
  return (
    <tr>
      <td>
        <strong>{account.label}</strong>
        <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
          {account.account_id} · v{account.version ?? 1}
        </div>
      </td>
      <AccessCell account={account} />
      <td>
        <span className="tag tag-cyan mono">{account.exchange.toUpperCase()}</span>{' '}
        <span className="tag">{account.environment}</span>
      </td>
      <td>
        <span className="mono">{account.api_key_masked || '—'}</span>
        {account.clock_offset_ms != null && (
          <div className="muted">{t('时钟偏移', 'Clock drift')} {account.clock_offset_ms} ms</div>
        )}
      </td>
      <td className="mono" style={{ fontSize: 'var(--text-caption-1)' }}>
        <div>{t('合约', 'Perp')} M:{account.perp_maker_bps} / T:{account.perp_taker_bps} bps</div>
        <div
          className="muted"
          title={account.fee_synced_at_ms
            ? `${t('最近自动同步', 'Last auto-sync')}: ${new Date(account.fee_synced_at_ms).toLocaleString()}`
            : undefined}
        >
          {t('现货', 'Spot')} M:{account.spot_maker_bps} / T:{account.spot_taker_bps} bps
          {account.vip_tier ? ` · ${account.vip_tier}` : ''}
          {originLabel ? ` · ${originLabel}` : ''}
        </div>
      </td>
      <td>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn btn-xs btn-tinted" disabled={busy} onClick={() => onDiagnose(account)}>
            {t('诊断', 'Diagnose')}
          </button>
          <button type="button" className="btn btn-xs" disabled={busy} onClick={() => onEdit(account)}>
            {t('编辑', 'Edit')}
          </button>
          <button type="button" className="btn btn-xs btn-danger" disabled={busy} onClick={() => onRemove(account)}>
            {t('删除', 'Delete')}
          </button>
        </div>
      </td>
    </tr>
  );
}

/** 账户列表的诊断与删除操作完成后刷新账户快照。 */
function useAccountActions({ apiConfig, onToast, onRefresh, onRequestConfirm }: AccountsPageProps) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);

  const runDiagnostics = async (acc: ExchangeAccount) => {
    if (busyId === acc.account_id) return;
    setBusyId(acc.account_id);
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        authenticated?: boolean;
        withdraw_enabled_warning?: boolean;
        clock_offset_ms?: number;
        summary?: string;
        message?: string;
        error?: string;
        report?: { server_clock_offset_ms?: number };
      }>(
        apiConfig,
        `/api/admin/accounts/${encodeURIComponent(acc.account_id)}/diagnostics`,
        { method: 'POST', body: '{}' }
      );
      const driftMs = res.clock_offset_ms ?? res.report?.server_clock_offset_ms ?? 0;
      const isAbnormal = res.authenticated === false || res.withdraw_enabled_warning === true;
      if (isAbnormal) {
        onToast(
          res.summary ||
            res.error ||
            res.message ||
            t(`${acc.label} 密钥诊断异常`, `${acc.label} credential check failed`),
          true
        );
      } else {
        onToast(
          res.summary ||
            res.message ||
            t(
              `${acc.label} 诊断通过 (时钟偏移 ${driftMs}ms)`,
              `${acc.label} healthy (clock drift ${driftMs}ms)`
            )
        );
      }
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  };

  const removeAccount = async (acc: ExchangeAccount) => {
    if (busyId === acc.account_id) return;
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

    setBusyId(acc.account_id);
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
    } finally {
      setBusyId(null);
    }
  };

  return { busyId, runDiagnostics, removeAccount };
}

/** 账户数据尚未到达时展示等待状态，空列表才提示绑定。 */
function AccountTable({ accounts, actions, onOpenEditAccount }: {
  accounts?: readonly ExchangeAccount[];
  actions: ReturnType<typeof useAccountActions>;
  onOpenEditAccount: AccountsPageProps['onOpenEditAccount'];
}) {
  const { t } = useI18n();
  const { busyId, runDiagnostics, removeAccount } = actions;
  return (
    <table>
      <thead>
        <tr>
          <th>{t('账户 ID / 别名', 'Account / Label')}</th>
          <th>{t('密钥访问 / 检查时间', 'Key Access / Last Check')}</th>
          <th>{t('交易所 / 环境', 'Exchange / Env')}</th>
          <th>{t('脱敏凭据 / 时钟偏移', 'Masked Key / Clock Drift')}</th>
          <th>{t('合约费率', 'Perp Fees')}</th>
          <th>{t('操作', 'Actions')}</th>
        </tr>
      </thead>
      <tbody>
        {accounts?.length ? (
          accounts.map((account) => (
            <AccountRow
              key={account.account_id}
              account={account}
              busy={busyId === account.account_id}
              onDiagnose={runDiagnostics}
              onEdit={onOpenEditAccount}
              onRemove={removeAccount}
            />
          ))
        ) : (
          <tr>
            <td colSpan={6} className="muted">
              {accounts
                ? t('尚未绑定任何交易所 API 账户，点击右上角绑定', 'No exchange accounts configured yet')
                : t('等待账户数据', 'Waiting for accounts')}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** 选择行情来源，强制二次确认与 `busy` 互斥防连点锁，保存后刷新当前配置。 */
function MarketFeed({ state, apiConfig, onToast, onRefresh, onRequestConfirm }: AccountsPageProps) {
  const { t } = useI18n();
  const [busyFeed, setBusyFeed] = useState(false);
  const feedMode = state?.stats?.feed_mode;

  const switchFeedMode = async (mode: 'simulated' | 'hybrid_auto' | 'live') => {
    if (busyFeed || mode === feedMode) return;
    const isSim = mode === 'simulated';
    const ok = await onRequestConfirm({
      title: isSim
        ? t('确认切换行情源至离线仿真沙盒 (Simulated)', 'Confirm Switching Market Feed to Simulated Sandbox')
        : t(`确认切换行情数据源至 ${mode}`, `Confirm Switching Market Data Feed to ${mode}`),
      subject: {
        label: t('目标行情源模式', 'Target Feed Mode'),
        value: mode,
      },
      message: isSim
        ? t(
            '切换至 simulated 后，盘口将改用本地合成仿真行情而非六所主网真实 WebSocket 数据。实盘模式下严禁使用仿真行情发单！确定切换吗？',
            'Simulated feed replaces live 6-venue WebSocket orderbooks with synthetic ticks. Never run live trading on simulated feed. Proceed?'
          )
        : t(
            `确定将全局行情接入模式切换为 ${mode} 吗？切换期间行情订阅流将执行平滑重连。`,
            `Switch global market data feed mode to ${mode}?`
          ),
      consequence: isSim
        ? t(
            '高危提示：仿真盘口价格与真实交易所价格偏离，若全局处于 LIVE 发单模式将触发严重错价风险。',
            'Synthetic prices diverge from real venue books and must not drive live order execution.'
          )
        : undefined,
      confirmLabel: isSim
        ? t('确认切换至仿真行情', 'Switch to Simulated')
        : t('确认切换行情源', 'Confirm Feed Switch'),
      danger: isSim || state?.stats?.execution_mode === 'live',
    });
    if (!ok) return;

    setBusyFeed(true);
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
    } finally {
      setBusyFeed(false);
    }
  };

  return (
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
              disabled={busyFeed}
              className={`seg-btn ${feedMode === m ? 'is-active' : ''}`}
              onClick={() => switchFeedMode(m)}
            >
              {labelTxt}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 账户核验与策略占用分表展示，切换时共用当前快照。 */
export default function AccountsPage(props: AccountsPageProps): React.ReactElement {
  const { state, apiConfig, onToast, onRefresh, onOpenCreateAccount, onOpenEditAccount } = props;
  const { t } = useI18n();
  const [syncingLedger, setSyncingLedger] = useState(false);
  const actions = useAccountActions(props);
  const accounts = state?.accounts ?? [];
  const tabs = [
    ['access', t('交易所账户', 'Exchange Accounts'), state?.accounts?.length],
    ['pool', t('账户池占用', 'Account Pool')],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  const syncLedger = async () => {
    if (syncingLedger) return;
    setSyncingLedger(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/exchange-ledger/sync', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已触发六所真实余额、委托与永续实仓全量对账同步', 'Live exchange ledger sync triggered'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingLedger(false);
    }
  };

  return (
    <section id="view-adm-accounts" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel">
        <div className="panel-header">
          <div className="segmented" role="group" aria-label={t('账户视图', 'Account view')}>
            {tabs.map(([key, label, count]) => (
              <button key={key} type="button" className={`seg-btn ${tab === key ? 'is-active' : ''}`}
                aria-pressed={tab === key} onClick={() => setTab(key)}>
                {label}{count != null && ` (${count})`}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-xs" disabled={syncingLedger} onClick={syncLedger}>
              {syncingLedger
                ? t('同步账本中...', 'Syncing...')
                : t('立即同步实仓账本', 'Sync Live Ledger')}
            </button>
            <button type="button" className="btn btn-xs btn-primary" onClick={onOpenCreateAccount}>
              {t('+ 绑定新交易所账户', '+ Bind Account')}
            </button>
          </div>
        </div>

        <div className="table-wrap">
          {tab === 'pool' ? (
            <AccountPoolTable accounts={accounts} usage={state?.account_pool_usage} />
          ) : (
            <AccountTable accounts={state?.accounts} actions={actions} onOpenEditAccount={onOpenEditAccount} />
          )}
        </div>
      </div>
      <MarketFeed {...props} />
    </section>
  );
}
