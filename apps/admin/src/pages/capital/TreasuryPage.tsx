/**
 * 零提币金库、同所现货<->合约内部划转、HLP 官方协议金库与碎币清扫单页（`adm-treasury`）：
 * 对齐 `TreasurySnapshot`、`POST /api/admin/treasury/reconcile`、`POST /api/admin/oms/dust/sweep`、
 * `POST /api/admin/treasury/internal-transfer` 与 HLP 金库接口。
 */

import React, { useState } from 'react';
import {
  fmtDateTime,
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
} from '../../types/domain';

export default function TreasuryPage({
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
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const [hlpAmount, setHlpAmount] = useState('250');
  const [internalAccountId, setInternalAccountId] = useState('');
  const [internalDir, setInternalDir] = useState<'spot_to_perp' | 'perp_to_spot'>('spot_to_perp');
  const [internalAsset, setInternalAsset] = useState('USDT');
  const [internalAmount, setInternalAmount] = useState('100');
  const [fromEx, setFromEx] = useState<ExchangeId>('binance');
  const [toEx, setToEx] = useState<ExchangeId>('hyperliquid');
  const [transferAmt, setTransferAmt] = useState('500');
  const [busy, setBusy] = useState(false);

  const treasury = state?.treasury;
  const hlp = treasury?.hlp_vault;
  const accounts = state?.accounts ?? [];
  const dustItems = state?.dust ?? [];

  const syncHlp = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/hlp-vault/refresh', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('HLP 金库链上权益与锁定窗口已刷新', 'HLP vault telemetry refreshed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const transferHlp = async (isDeposit: boolean) => {
    const amt = parseStrictFiniteNumber(hlpAmount);
    if (amt === null || amt <= 0) {
      onToast(t('请输入大于 0 的 USDC 划转金额', 'Enter a positive USDC amount'), true);
      return;
    }
    if (isDeposit) {
      const approved = await onRequestConfirm({
        title: t('确认申购划入 Hyperliquid HLP 金库', 'Confirm Deposit to Hyperliquid HLP Vault'),
        subject: {
          label: t('申购金额', 'Deposit Amount'),
          value: `${amt} USDC → Hyperliquid HLP`,
        },
        message: t(
          `确定从自有 Hyperliquid 永续账户向官方 HLP 协议金库划入 ${amt} USDC 吗？`,
          `Deposit ${amt} USDC from your Hyperliquid perp account into the HLP protocol vault?`
        ),
        consequence: t(
          '重要锁定提示：申购划入后将触发 Hyperliquid HLP 协议级 96 小时（4 天）强制锁定期，锁定期内全额金库份额均无法赎回至交易保证金账户！',
          '96-Hour Lockup Warning: Depositing into HLP enforces a mandatory 96-hour (4-day) protocol lockup during which funds cannot be withdrawn.'
        ),
        confirmLabel: t('确认申购并接受 96h 锁定', 'Deposit & Accept 96h Lockup'),
        danger: true,
      });
      if (!approved) return;
    }
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/hlp-vault/transfer', {
        method: 'POST',
        body: JSON.stringify({
          is_deposit: isDeposit,
          amount_usdc: amt,
        }),
      });
      onToast(
        isDeposit
          ? t('已向 Hyperliquid HLP 官方金库申购划入 USDC', 'HLP vault deposit submitted')
          : t('已从 Hyperliquid HLP 官方金库赎回 USDC 至自有账户', 'HLP vault withdrawal submitted')
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const submitInternalWalletTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const accId = internalAccountId || accounts[0]?.account_id || '';
    const amt = parseStrictFiniteNumber(internalAmount);
    if (!accId) {
      onToast(t('请先选择有效的交易所账户', 'Select an exchange account first'), true);
      return;
    }
    if (amt === null || amt <= 0) {
      onToast(t('内部划转金额必须大于 0', 'Internal transfer amount must be positive'), true);
      return;
    }
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/internal-transfer', {
        method: 'POST',
        body: JSON.stringify({
          account_id: accId,
          direction: internalDir,
          asset: internalAsset.trim().toUpperCase(),
          amount: amt,
        }),
      });
      onToast(t('同所现货 <-> 永续账户内部划转完成', 'Internal Spot <-> Perp wallet transfer completed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const recordInFlightTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseStrictFiniteNumber(transferAmt);
    if (amt === null || amt <= 0) {
      onToast(t('在途登记金额必须大于 0', 'In-flight transfer amount must be positive'), true);
      return;
    }
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/transfer', {
        method: 'POST',
        body: JSON.stringify({
          from_exchange: fromEx,
          to_exchange: toEx,
          asset: 'USDT',
          amount: amt,
          chain: 'Arbitrum',
        }),
      });
      onToast(t('已登记外部人工跨所划转在途资产（保持总 NAV 连续不虚跌）', 'In-flight transfer registered for NAV continuity'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const settleTransfer = async (transferId: string) => {
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/treasury/transfer/${encodeURIComponent(transferId)}/settle`,
        { method: 'POST', body: '{}' }
      );
      onToast(t('在途划转已确认为到账完成', 'In-flight transfer settled'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const reconcileTreasury = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/reconcile', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('全网金库与钱包净值对账完成', 'Treasury NAV reconciliation completed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const sweepDust = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/oms/dust/sweep', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已对满足最小名义金额的残余现货尾仓执行清扫回收', 'Sellable spot dust sweep executed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-adm-treasury" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('受保护总资产净值 (Protected NAV)', 'Protected NAV')}</span>
          <div className="kpi-value">{fmtUsd(treasury?.total_protected_nav_usd, 2)}</div>
          <div className="kpi-sub">
            {t('钱包权益: ', 'Wallet: ')}
            {fmtUsd(treasury?.wallet_equity_usd, 2)}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('跨所在途资金 (In-Flight)', 'In-Flight Transfers')}</span>
          <div className="kpi-value">{fmtUsd(treasury?.in_flight_usd, 2)}</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('HLP 官方金库权益 / APR', 'HLP Vault Equity / APR')}</span>
          <div className="kpi-value pos">
            {fmtUsd(hlp?.deposited_equity_usdc, 2)} ·{' '}
            {hlp?.apr_pct != null ? `${fmtNum(hlp.apr_pct, 2)}%` : '—'}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('Hyperliquid HLP 协议金库内部划转', 'Hyperliquid HLP Protocol Vault')}</h3>
            <button type="button" className="btn btn-xs" disabled={busy} onClick={syncHlp}>
              {t('刷新状态', 'Sync HLP')}
            </button>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t(
                '仅支持自有 Hyperliquid 账户与官方 HLP 合约地址间划转（申购后受协议 96 小时锁定期约束）。',
                'Internal protocol transfer only (subject to Hyperliquid 96-hour deposit lockup).'
              )}
            </div>
            <div className="field">
              <label>{t('划转金额 (USDC)', 'Amount (USDC)')}</label>
              <input
                className="mono"
                type="number"
                min={10}
                value={hlpAmount}
                onChange={(e) => setHlpAmount(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => transferHlp(true)}
              >
                {t('申购划入 HLP', 'Deposit to HLP')}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || hlp?.can_withdraw === false}
                onClick={() => transferHlp(false)}
              >
                {t('赎回至永续账户', 'Withdraw from HLP')}
              </button>
            </div>
          </div>
        </div>

        <form className="panel" onSubmit={submitInternalWalletTransfer}>
          <div className="panel-header">
            <h3 className="panel-title">{t('同所现货 <-> 永续账户内部划转', 'Internal Spot <-> Perp Wallet Transfer')}</h3>
          </div>
          <div className="panel-body form-grid">
            <div className="field">
              <label>{t('交易所账户', 'Account')}</label>
              <select
                value={internalAccountId || accounts[0]?.account_id || ''}
                onChange={(e) => setInternalAccountId(e.target.value)}
              >
                {accounts.map((acc) => (
                  <option key={acc.account_id} value={acc.account_id}>
                    {acc.label} ({acc.exchange.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>{t('划转方向', 'Direction')}</label>
              <select
                value={internalDir}
                onChange={(e) => setInternalDir(e.target.value as 'spot_to_perp' | 'perp_to_spot')}
              >
                <option value="spot_to_perp">{t('现货 -> 永续合约', 'Spot -> Perp')}</option>
                <option value="perp_to_spot">{t('永续合约 -> 现货', 'Perp -> Spot')}</option>
              </select>
            </div>
            <div className="field">
              <label>{t('币种 / 数量', 'Asset / Amount')}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="mono"
                  style={{ width: 88 }}
                  value={internalAsset}
                  onChange={(e) => setInternalAsset(e.target.value)}
                />
                <input
                  className="mono"
                  type="number"
                  step="0.01"
                  value={internalAmount}
                  onChange={(e) => setInternalAmount(e.target.value)}
                />
              </div>
            </div>
          </div>
          <div className="panel-body" style={{ paddingTop: 0 }}>
            <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
              {t('执行同所内部划转', 'Transfer Internally')}
            </button>
          </div>
        </form>
      </div>

      <div className="grid-2">
        <form className="panel" onSubmit={recordInFlightTransfer}>
          <div className="panel-header">
            <h3 className="panel-title">{t('跨所在途资金记账与尾仓清扫', 'In-Flight NAV Accounting & Dust Sweep')}</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-xs" onClick={reconcileTreasury}>
                {t('金库对账', 'Reconcile')}
              </button>
              <button type="button" className="btn btn-xs btn-tinted" onClick={sweepDust}>
                {t('清扫碎币尾仓', 'Sweep Dust')} ({dustItems.length})
              </button>
            </div>
          </div>
          <div className="panel-body form-grid">
            <div className="field">
              <label>{t('调出交易所', 'From Venue')}</label>
              <select value={fromEx} onChange={(e) => setFromEx(e.target.value as ExchangeId)}>
                {ALL_EXCHANGES.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>{t('调入交易所', 'To Venue')}</label>
              <select value={toEx} onChange={(e) => setToEx(e.target.value as ExchangeId)}>
                {ALL_EXCHANGES.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>{t('登记在途金额 (USDT)', 'In-Flight USDT')}</label>
              <input
                className="mono"
                type="number"
                value={transferAmt}
                onChange={(e) => setTransferAmt(e.target.value)}
              />
            </div>
          </div>
          <div className="panel-body" style={{ paddingTop: 0 }}>
            <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
              {t('登记人工提币在途单', 'Record In-Flight')}
            </button>
          </div>
        </form>

        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('当前残余碎币尾仓清单', 'Residual Spot Dust Inventory')}</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('交易所 / 币种', 'Venue / Asset')}</th>
                  <th>{t('数量', 'Dust Qty')}</th>
                  <th>{t('估算金额 / 可清扫', 'Est. USD / Sweepable')}</th>
                </tr>
              </thead>
              <tbody>
                {dustItems.length > 0 ? (
                  dustItems.map((d) => (
                    <tr key={`${d.exchange}-${d.asset}`}>
                      <td className="mono">
                        {d.exchange.toUpperCase()} · {d.asset}
                      </td>
                      <td className="mono">{d.dust_qty}</td>
                      <td className="mono">
                        {fmtUsd(d.estimated_usd ?? 0, 4)}{' '}
                        <span className={`tag ${d.sweepable ? 'tag-positive' : ''}`}>
                          {d.sweepable ? t('可清扫', 'Sweepable') : t('亚步长', 'Sub-lot')}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
                      {t('当前无残余现货碎币尾仓', 'No residual spot dust')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {(treasury?.in_flight_transfers ?? []).length > 0 ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('在途跨所划转台账', 'In-Flight Transfer Ledger')}</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Initiated')}</th>
                  <th>{t('路径', 'Route')}</th>
                  <th>{t('金额', 'Amount')}</th>
                  <th>{t('状态 / 操作', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {(treasury?.in_flight_transfers ?? []).map((tr) => (
                  <tr key={tr.transfer_id}>
                    <td className="mono muted">{fmtDateTime(tr.initiated_at_ms)}</td>
                    <td className="mono">
                      {tr.from_exchange.toUpperCase()} → {tr.to_exchange.toUpperCase()} ({tr.chain})
                    </td>
                    <td className="mono">
                      {tr.amount} {tr.asset}
                    </td>
                    <td>
                      {tr.status === 'in_flight' ? (
                        <button
                          type="button"
                          className="btn btn-xs btn-tinted"
                          onClick={() => settleTransfer(tr.transfer_id)}
                        >
                          {t('确认已到账', 'Mark Settled')}
                        </button>
                      ) : (
                        <span className="tag tag-positive">{tr.status}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
