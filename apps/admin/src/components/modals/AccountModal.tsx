import React, { useEffect, useState } from 'react';
import { parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import {
  ALL_EXCHANGES,
  type CredentialVerifyReport,
  type ExchangeAccount,
  type ExchangeEnvironment,
  type ExchangeId,
} from '../../types/domain';

export interface AccountModalProps {
  open: boolean;
  editingAccount: ExchangeAccount | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
}

/**
 * 解析账户编辑弹窗初始网络环境：已绑定密钥的历史模拟盘账户自动归正为主网，未配置密钥账户如实展示当前环境。
 */
export function resolveAccountModalEnvironment(
  editingAccount: Pick<ExchangeAccount, 'environment' | 'has_api_key'> | null
): ExchangeEnvironment {
  if (!editingAccount || !editingAccount.environment) return 'mainnet';
  if (editingAccount.environment === 'local_paper' && editingAccount.has_api_key) {
    return 'mainnet';
  }
  return editingAccount.environment;
}

/**
 * 交易所主网/测试网 API 账户新增、CAS 版本编辑与凭据连通性测试弹窗（`#modal-account`）。
 */
export function AccountModal({
  open,
  editingAccount,
  apiConfig,
  onToast,
  onSaved,
  onClose,
}: AccountModalProps): React.ReactElement | null {
  const { t } = useI18n();
  const [accountId, setAccountId] = useState('');
  const [label, setLabel] = useState('');
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [environment, setEnvironment] = useState<ExchangeEnvironment>('mainnet');
  const [enabled, setEnabled] = useState(true);
  const [spotEnabled, setSpotEnabled] = useState(true);
  const [perpEnabled, setPerpEnabled] = useState(true);
  const [wsUserStreamEnabled, setWsUserStreamEnabled] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [marginMode, setMarginMode] = useState<'cross' | 'isolated'>('cross');
  const [maxLeverage, setMaxLeverage] = useState('5');
  const [spotMakerBps, setSpotMakerBps] = useState('2.0');
  const [spotTakerBps, setSpotTakerBps] = useState('5.0');
  const [perpMakerBps, setPerpMakerBps] = useState('1.5');
  const [perpTakerBps, setPerpTakerBps] = useState('4.5');
  const [orderRateLimit, setOrderRateLimit] = useState('10');
  const [queryRateLimit, setQueryRateLimit] = useState('20');
  const [verifyReport, setVerifyReport] = useState<CredentialVerifyReport | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open) return;
    if (editingAccount) {
      setAccountId(editingAccount.account_id);
      setLabel(editingAccount.label);
      setExchange(editingAccount.exchange);
      setEnvironment(resolveAccountModalEnvironment(editingAccount));
      setEnabled(editingAccount.enabled);
      setSpotEnabled(editingAccount.spot_enabled ?? true);
      setPerpEnabled(editingAccount.perp_enabled ?? true);
      setWsUserStreamEnabled(editingAccount.ws_user_stream_enabled ?? true);
      setMarginMode(editingAccount.margin_mode || 'cross');
      setMaxLeverage(String(editingAccount.max_leverage ?? 5));
      setSpotMakerBps(String(editingAccount.spot_maker_bps ?? '2.0'));
      setSpotTakerBps(String(editingAccount.spot_taker_bps ?? '5.0'));
      setPerpMakerBps(String(editingAccount.perp_maker_bps ?? '1.5'));
      setPerpTakerBps(String(editingAccount.perp_taker_bps ?? '4.5'));
      setOrderRateLimit(String(editingAccount.order_rate_limit_per_sec ?? 10));
      setQueryRateLimit(String(editingAccount.query_rate_limit_per_sec ?? 20));
    } else {
      setAccountId('');
      setLabel('');
      setExchange('binance');
      setEnvironment('mainnet');
      setEnabled(true);
      setSpotEnabled(true);
      setPerpEnabled(true);
      setWsUserStreamEnabled(true);
      setMarginMode('cross');
      setMaxLeverage('5');
      setSpotMakerBps('2.0');
      setSpotTakerBps('5.0');
      setPerpMakerBps('1.5');
      setPerpTakerBps('4.5');
      setOrderRateLimit('10');
      setQueryRateLimit('20');
    }
    setApiKey('');
    setApiSecret('');
    setPassphrase('');
    setVerifyReport(null);
  }, [open, editingAccount?.account_id, editingAccount?.environment, editingAccount?.has_api_key]);

  if (!open) return null;

  const isHl = exchange === 'hyperliquid';
  const isOkx = exchange === 'okx';
  const isEdit = Boolean(editingAccount);

  const handleTestConnectivity = async () => {
    setBusy(true);
    try {
      const res = await adminApiFetch<{
        ok: boolean;
        report?: CredentialVerifyReport;
        message?: string;
        clock_offset_ms?: number;
      }>(apiConfig, '/api/admin/accounts/test-credentials', {
        method: 'POST',
        body: JSON.stringify({
          account_id: accountId.trim() || null,
          exchange,
          environment,
          raw_api_key: apiKey.trim() || null,
          raw_api_secret: apiSecret.trim() || null,
          raw_passphrase: passphrase.trim() || null,
        }),
      });
      const report = res.report ?? null;
      setVerifyReport(report);
      if (!report || report.authenticated !== true) {
        const failReason =
          report?.error ||
          report?.detail ||
          report?.summary ||
          t('API 凭据鉴权失败，请检查 Key / Secret / IP 白名单', 'API credential authentication failed');
        onToast(failReason, true);
        return;
      }
      if (report.withdraw_enabled_warning === true) {
        onToast(
          t(
            '高危阻断：检测到该 API Key 开启了提币权限（违反 Zero-Withdrawal-Key 铁律），实盘交易已被阻断！',
            'HIGH SEVERITY: Withdrawal permission detected on API key (Zero-Withdrawal-Key violation) — live trading blocked!'
          ),
          true
        );
        return;
      }
      onToast(
        report.summary ||
          res.message ||
          t(
            `连通性与鉴权校验通过 (${report.latency_ms ?? 0}ms)`,
            `Connectivity & signature verified (${report.latency_ms ?? 0}ms)`
          )
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lev = parseStrictFiniteNumber(maxLeverage);
    const sMaker = parseStrictFiniteNumber(spotMakerBps);
    const sTaker = parseStrictFiniteNumber(spotTakerBps);
    const pMaker = parseStrictFiniteNumber(perpMakerBps);
    const pTaker = parseStrictFiniteNumber(perpTakerBps);
    const ordRate = parseStrictFiniteNumber(orderRateLimit);
    const qryRate = parseStrictFiniteNumber(queryRateLimit);

    if (
      lev === null ||
      lev < 1 ||
      sMaker === null ||
      sTaker === null ||
      pMaker === null ||
      pTaker === null ||
      ordRate === null ||
      ordRate < 1 ||
      qryRate === null ||
      qryRate < 1
    ) {
      onToast(t('请填写有效的杠杆、费率（支持负数返佣）与限频数值', 'Invalid leverage, fee bps, or rate limit number'), true);
      return;
    }

    setBusy(true);
    try {
      const mode = isEdit ? 'edit' : 'create';
      await adminApiFetch(
        apiConfig,
        `/api/admin/accounts?mode=${encodeURIComponent(mode)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            account_id: accountId.trim() || `${exchange}-main-01`,
            label: label.trim() || `${exchange.toUpperCase()} Primary`,
            exchange,
            environment,
            enabled,
            spot_enabled: spotEnabled,
            perp_enabled: perpEnabled,
            ws_user_stream_enabled: wsUserStreamEnabled,
            margin_mode: marginMode,
            max_leverage: Math.round(lev),
            spot_maker_bps: sMaker,
            spot_taker_bps: sTaker,
            perp_maker_bps: pMaker,
            perp_taker_bps: pTaker,
            order_rate_limit_per_sec: Math.round(ordRate),
            query_rate_limit_per_sec: Math.round(qryRate),
            raw_api_key: apiKey.trim() || null,
            raw_api_secret: apiSecret.trim() || null,
            raw_passphrase: passphrase.trim() || null,
            expected_version: isEdit ? (editingAccount?.version ?? 1) : 0,
          }),
        }
      );
      onToast(t('交易所账户已加密保存（仅交易权限）', 'Exchange account encrypted & saved'));
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="modal-account" className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">
            {isEdit
              ? t('编辑交易所账户', 'Edit Exchange Account')
              : t('绑定新交易所 API 账户', 'Bind Exchange API Account')}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="alert-banner tone-warn" style={{ fontSize: 'var(--text-caption-1)' }}>
          <span>
            {t(
              '零提币密钥铁律：请务必在交易所后台关闭该 API Key 的“提币 (Withdraw)”权限，仅勾选现货与合约交易。',
              'Zero-Withdrawal-Key Policy: Never enable withdrawal permissions on exchange API keys.'
            )}
          </span>
        </div>

        {verifyReport ? (
          verifyReport.authenticated !== true ? (
            <div
              id="account-verify-error"
              className="alert-banner tone-neg"
              role="alert"
              style={{ fontSize: 'var(--text-footnote)' }}
            >
              <div>
                <strong>{t('凭据鉴权失败：', 'Authentication Failed: ')}</strong>
                <span>
                  {verifyReport.error ||
                    verifyReport.detail ||
                    verifyReport.summary ||
                    t('交易所拒绝签名或未配置有效 API 凭据', 'Signature rejected or missing credentials')}
                </span>
              </div>
            </div>
          ) : verifyReport.withdraw_enabled_warning === true ? (
            <div
              id="account-withdraw-warning"
              className="alert-banner tone-neg"
              role="alert"
              style={{ fontSize: 'var(--text-footnote)' }}
            >
              <div>
                <strong>
                  {t(
                    '零提币密钥阻断告警 (Zero-Withdrawal-Key Violation)：',
                    'Zero-Withdrawal-Key Violation — Live Trading Blocked: '
                  )}
                </strong>
                <span>
                  {t(
                    '检测到该 API Key 开启了提币权限！系统已禁止该密钥参与实盘发单，请立即前往交易所后台关闭 Withdraw 权限或轮换新密钥。',
                    'This API key has withdrawal permissions enabled and is blocked from live trading. Revoke withdrawal permission on the exchange immediately.'
                  )}
                </span>
              </div>
            </div>
          ) : (
            <div
              id="account-verify-ok"
              className="alert-banner tone-pos"
              role="status"
              style={{ fontSize: 'var(--text-footnote)' }}
            >
              <div>
                <strong>{t('鉴权通过（无提币权限）：', 'Verified (No Withdrawal Scope): ')}</strong>
                <span>
                  {verifyReport.summary}
                  {verifyReport.balance_summary ? ` · ${verifyReport.balance_summary}` : ''}
                </span>
              </div>
            </div>
          )
        ) : null}

        <div className="form-grid">
          <div className="field">
            <label>{t('账户唯一 ID', 'Account ID')}</label>
            <input
              className="mono"
              required
              disabled={isEdit}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="bn-main-01"
            />
          </div>

          <div className="field">
            <label>{t('显示别名', 'Display Label')}</label>
            <input
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Binance Main VIP1"
            />
          </div>

          <div className="field">
            <label>{t('交易所', 'Exchange')}</label>
            <select
              value={exchange}
              disabled={isEdit}
              onChange={(e) => setExchange(e.target.value as ExchangeId)}
            >
              {ALL_EXCHANGES.map((ex) => (
                <option key={ex} value={ex}>
                  {ex.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>{t('网络环境', 'Environment')}</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as ExchangeEnvironment)}
            >
              <option value="mainnet">{t('主网实盘 (Mainnet)', 'Mainnet')}</option>
              <option value="exchange_testnet">{t('交易所测试网 (Testnet)', 'Exchange Testnet')}</option>
              <option value="local_paper">{t('本地模拟沙盒 (Local Paper)', 'Local Paper Sandbox')}</option>
            </select>
          </div>

          <div className="field">
            <label>
              {isHl
                ? t('主钱包地址 (0x... 42位)', 'Master Wallet Address (0x...)')
                : 'API Key'}
            </label>
            <input
              className="mono"
              type="text"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => {
                const nextVal = e.target.value;
                setApiKey(nextVal);
                if (
                  environment === 'local_paper' &&
                  !editingAccount?.has_api_key &&
                  nextVal.trim().length > 0
                ) {
                  setEnvironment('mainnet');
                }
              }}
              placeholder={
                isEdit
                  ? t('留空保持原加密凭据不变', 'Leave blank to keep existing key')
                  : isHl
                    ? '0x...'
                    : 'API Key'
              }
            />
          </div>

          <div className="field">
            <label>
              {isHl
                ? t('API Agent 私钥 (0x... 66位)', 'API Agent Private Key (0x...)')
                : 'API Secret'}
            </label>
            <input
              className="mono"
              type="password"
              autoComplete="new-password"
              value={apiSecret}
              onChange={(e) => {
                const nextVal = e.target.value;
                setApiSecret(nextVal);
                if (
                  environment === 'local_paper' &&
                  !editingAccount?.has_api_key &&
                  nextVal.trim().length > 0
                ) {
                  setEnvironment('mainnet');
                }
              }}
              placeholder={
                isEdit ? t('留空保持不变', 'Keep existing secret') : '••••••••••••'
              }
            />
          </div>

          {isOkx ? (
            <div className="field">
              <label>OKX Passphrase</label>
              <input
                type="password"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            </div>
          ) : null}

          <div className="field">
            <label>{t('保证金模式 / 最大杠杆', 'Margin Mode / Max Leverage')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={marginMode}
                onChange={(e) => setMarginMode(e.target.value as 'cross' | 'isolated')}
              >
                <option value="cross">Cross</option>
                <option value="isolated">Isolated</option>
              </select>
              <input
                className="mono"
                type="number"
                min={1}
                max={20}
                value={maxLeverage}
                onChange={(e) => setMaxLeverage(e.target.value)}
                style={{ width: 84 }}
              />
            </div>
          </div>

          <div className="field">
            <label>{t('现货 Maker / Taker (bps)', 'Spot Maker / Taker (bps)')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mono"
                type="number"
                step="0.1"
                value={spotMakerBps}
                onChange={(e) => setSpotMakerBps(e.target.value)}
              />
              <input
                className="mono"
                type="number"
                step="0.1"
                value={spotTakerBps}
                onChange={(e) => setSpotTakerBps(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>{t('永续 Maker / Taker (bps)', 'Perp Maker / Taker (bps)')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mono"
                type="number"
                step="0.1"
                value={perpMakerBps}
                onChange={(e) => setPerpMakerBps(e.target.value)}
              />
              <input
                className="mono"
                type="number"
                step="0.1"
                value={perpTakerBps}
                onChange={(e) => setPerpTakerBps(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label>{t('下单 / 查询每秒限频', 'Order / Query Rate Limit (/s)')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mono"
                type="number"
                min={1}
                value={orderRateLimit}
                onChange={(e) => setOrderRateLimit(e.target.value)}
              />
              <input
                className="mono"
                type="number"
                min={1}
                value={queryRateLimit}
                onChange={(e) => setQueryRateLimit(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--text-footnote)' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            {t('启用此账户', 'Enabled')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={spotEnabled} onChange={(e) => setSpotEnabled(e.target.checked)} />
            {t('允许现货', 'Spot Enabled')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={perpEnabled} onChange={(e) => setPerpEnabled(e.target.checked)} />
            {t('允许永续', 'Perp Enabled')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={wsUserStreamEnabled}
              onChange={(e) => setWsUserStreamEnabled(e.target.checked)}
            />
            {t('私有回报 WS', 'Private User WS')}
          </label>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-tinted" disabled={busy} onClick={handleTestConnectivity}>
            {t('测试凭据与时钟偏移', 'Test Credentials')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('加密存储中...', 'Encrypting...') : t('保存账户', 'Save Account')}
          </button>
        </div>
      </form>
    </div>
  );
}
