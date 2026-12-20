import React, { useEffect, useState } from 'react';
import { parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import {
  ALL_EXCHANGES,
  type CredentialVerifyReport,
  type DetectedAccountFeeProfile,
  type ExchangeAccount,
  type ExchangeEnvironment,
  type ExchangeId,
} from '../../types/domain';

const DEFAULT_FEE_BY_EXCHANGE: Record<ExchangeId, {
  vipTier: string;
  spotMaker: string;
  spotTaker: string;
  perpMaker: string;
  perpTaker: string;
  maxOrders: string;
  restWeight: string;
}> = {
  binance: { vipTier: 'VIP0', spotMaker: '10', spotTaker: '10', perpMaker: '2', perpTaker: '5', maxOrders: '10', restWeight: '2400' },
  okx: { vipTier: 'OKX Lv1', spotMaker: '8', spotTaker: '10', perpMaker: '2', perpTaker: '5', maxOrders: '20', restWeight: '1200' },
  bybit: { vipTier: 'VIP0', spotMaker: '10', spotTaker: '10', perpMaker: '2', perpTaker: '5.5', maxOrders: '20', restWeight: '1200' },
  hyperliquid: { vipTier: 'Base Tier', spotMaker: '4', spotTaker: '7', perpMaker: '1.5', perpTaker: '4.5', maxOrders: '20', restWeight: '1200' },
  astralx: { vipTier: 'VIP0', spotMaker: '10', spotTaker: '10', perpMaker: '1.5', perpTaker: '5', maxOrders: '10', restWeight: '1200' },
  hotcoin: { vipTier: 'VIP0', spotMaker: '10', spotTaker: '20', perpMaker: '2', perpTaker: '6', maxOrders: '10', restWeight: '1200' },
};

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
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [marginMode, setMarginMode] = useState<'cross' | 'isolated' | 'unified_trading_account'>('cross');
  const [vipTier, setVipTier] = useState('VIP0');
  const [platformTokenFeeDiscount, setPlatformTokenFeeDiscount] = useState(false);
  const [spotMakerBps, setSpotMakerBps] = useState('10');
  const [spotTakerBps, setSpotTakerBps] = useState('10');
  const [perpMakerBps, setPerpMakerBps] = useState('2');
  const [perpTakerBps, setPerpTakerBps] = useState('5');
  const [maxOrdersPerSec, setMaxOrdersPerSec] = useState('10');
  const [restWeightPerMin, setRestWeightPerMin] = useState('2400');
  const [isReplacingKey, setIsReplacingKey] = useState(false);
  const [isReplacingSecret, setIsReplacingSecret] = useState(false);
  const [isReplacingPassphrase, setIsReplacingPassphrase] = useState(false);
  const [feeSyncNote, setFeeSyncNote] = useState<string | null>(null);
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
      const defaults = DEFAULT_FEE_BY_EXCHANGE[editingAccount.exchange];
      setAccountId(editingAccount.account_id);
      setLabel(editingAccount.label);
      setExchange(editingAccount.exchange);
      setEnvironment(resolveAccountModalEnvironment(editingAccount));
      setEnabled(editingAccount.enabled);
      setMarginMode(editingAccount.margin_mode || 'cross');
      setVipTier(editingAccount.vip_tier || defaults.vipTier);
      setPlatformTokenFeeDiscount(Boolean(editingAccount.platform_token_fee_discount));
      setSpotMakerBps(String(editingAccount.spot_maker_bps ?? defaults.spotMaker));
      setSpotTakerBps(String(editingAccount.spot_taker_bps ?? defaults.spotTaker));
      setPerpMakerBps(String(editingAccount.perp_maker_bps ?? defaults.perpMaker));
      setPerpTakerBps(String(editingAccount.perp_taker_bps ?? defaults.perpTaker));
      setMaxOrdersPerSec(
        String(editingAccount.max_orders_per_sec ?? editingAccount.order_rate_limit_per_sec ?? defaults.maxOrders)
      );
      setRestWeightPerMin(String(editingAccount.rest_weight_per_min ?? defaults.restWeight));
    } else {
      const defaults = DEFAULT_FEE_BY_EXCHANGE.binance;
      setAccountId('');
      setLabel('');
      setExchange('binance');
      setEnvironment('mainnet');
      setEnabled(true);
      setMarginMode('cross');
      setVipTier(defaults.vipTier);
      setPlatformTokenFeeDiscount(false);
      setSpotMakerBps(defaults.spotMaker);
      setSpotTakerBps(defaults.spotTaker);
      setPerpMakerBps(defaults.perpMaker);
      setPerpTakerBps(defaults.perpTaker);
      setMaxOrdersPerSec(defaults.maxOrders);
      setRestWeightPerMin(defaults.restWeight);
    }
    setApiKey('');
    setApiSecret('');
    setPassphrase('');
    setIsReplacingKey(false);
    setIsReplacingSecret(false);
    setIsReplacingPassphrase(false);
    setFeeSyncNote(null);
    setVerifyReport(null);
  }, [open, editingAccount?.account_id, editingAccount?.environment, editingAccount?.has_api_key]);

  if (!open) return null;

  const isHl = exchange === 'hyperliquid';
  const isOkx = exchange === 'okx';
  const isEdit = Boolean(editingAccount);
  const hasSavedKey = isEdit && Boolean(editingAccount?.has_api_key);
  const hasSavedSecret = isEdit && Boolean(
    editingAccount?.has_api_secret ?? (editingAccount?.has_api_key && exchange !== 'astralx')
  );
  const hasSavedPassphrase = isEdit && Boolean(editingAccount?.has_passphrase);
  const hasDecryptOrAuthError =
    hasSavedKey &&
    (editingAccount?.credentials_decryptable === false ||
      editingAccount?.credential_access?.authenticated === false);

  const applyDetectedFeeProfile = (fees: DetectedAccountFeeProfile | null | undefined) => {
    if (!fees) return;
    if (fees.vip_tier) setVipTier(fees.vip_tier);
    if (fees.spot_maker_bps != null) setSpotMakerBps(String(fees.spot_maker_bps));
    if (fees.spot_taker_bps != null) setSpotTakerBps(String(fees.spot_taker_bps));
    if (fees.perp_maker_bps != null) setPerpMakerBps(String(fees.perp_maker_bps));
    if (fees.perp_taker_bps != null) setPerpTakerBps(String(fees.perp_taker_bps));
    if (fees.max_orders_per_sec != null) setMaxOrdersPerSec(String(fees.max_orders_per_sec));
    if (fees.rest_weight_per_min != null) setRestWeightPerMin(String(fees.rest_weight_per_min));
    const tierSuffix = fees.vip_tier ? ` (${fees.vip_tier})` : '';
    setFeeSyncNote(
      fees.source === 'exchange_api'
        ? t(`已从交易所实时读取费率${tierSuffix}`, `Synced live fees from exchange${tierSuffix}`)
        : t(`当前使用交易所标准默认值${tierSuffix}`, `Using venue standard VIP0 defaults${tierSuffix}`)
    );
  };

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
          raw_api_key: !hasSavedKey || isReplacingKey ? apiKey.trim() || null : null,
          raw_api_secret: !hasSavedSecret || isReplacingSecret ? apiSecret.trim() || null : null,
          raw_passphrase: !hasSavedPassphrase || isReplacingPassphrase ? passphrase.trim() || null : null,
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
      if (report.detected_fees) {
        applyDetectedFeeProfile(report.detected_fees);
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
    const sMaker = parseStrictFiniteNumber(spotMakerBps);
    const sTaker = parseStrictFiniteNumber(spotTakerBps);
    const pMaker = parseStrictFiniteNumber(perpMakerBps);
    const pTaker = parseStrictFiniteNumber(perpTakerBps);
    const ordRate = parseStrictFiniteNumber(maxOrdersPerSec);
    const weightLimit = parseStrictFiniteNumber(restWeightPerMin);

    if (
      sMaker === null ||
      sTaker === null ||
      pMaker === null ||
      pTaker === null ||
      ordRate === null ||
      ordRate < 1 ||
      weightLimit === null ||
      weightLimit < 60
    ) {
      onToast(t('请填写有效的费率（支持负数返佣）与限频数值（权重 >= 60/min）', 'Invalid fee bps or rate limit values'), true);
      return;
    }

    setBusy(true);
    try {
      const mode = isEdit ? 'edit' : 'create';
      const fallbackTier = DEFAULT_FEE_BY_EXCHANGE[exchange].vipTier;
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
            margin_mode: marginMode,
            vip_tier: vipTier.trim() || fallbackTier,
            spot_maker_bps: sMaker,
            spot_taker_bps: sTaker,
            perp_maker_bps: pMaker,
            perp_taker_bps: pTaker,
            platform_token_fee_discount: platformTokenFeeDiscount,
            max_orders_per_sec: Math.round(ordRate),
            rest_weight_per_min: Math.round(weightLimit),
            raw_api_key: !hasSavedKey || isReplacingKey ? apiKey.trim() || null : null,
            raw_api_secret: !hasSavedSecret || isReplacingSecret ? apiSecret.trim() || null : null,
            raw_passphrase: !hasSavedPassphrase || isReplacingPassphrase ? passphrase.trim() || null : null,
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
              onChange={(e) => {
                const nextEx = e.target.value as ExchangeId;
                setExchange(nextEx);
                if (!isEdit) {
                  const defaults = DEFAULT_FEE_BY_EXCHANGE[nextEx];
                  setVipTier(defaults.vipTier);
                  setSpotMakerBps(defaults.spotMaker);
                  setSpotTakerBps(defaults.spotTaker);
                  setPerpMakerBps(defaults.perpMaker);
                  setPerpTakerBps(defaults.perpTaker);
                  setMaxOrdersPerSec(defaults.maxOrders);
                  setRestWeightPerMin(defaults.restWeight);
                }
              }}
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
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>
                {isHl
                  ? t('主钱包地址 (0x... 42位)', 'Master Wallet Address (0x...)')
                  : 'API Key'}
              </span>
              {hasSavedKey ? (
                <span className={`tag ${hasDecryptOrAuthError ? 'tag-negative' : 'tag-positive'}`}>
                  {hasDecryptOrAuthError
                    ? t('已配置 · 解密/鉴权异常', 'Saved · Decrypt/Auth Error')
                    : t('已配置', 'Configured')}
                </span>
              ) : (
                <span className="tag">{t('未配置', 'Not set')}</span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {hasSavedKey && !isReplacingKey ? (
                <input
                  className="mono"
                  type="text"
                  readOnly
                  value={editingAccount?.api_key_masked || '••••****••••'}
                />
              ) : (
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
                      !hasSavedKey &&
                      nextVal.trim().length > 0
                    ) {
                      setEnvironment('mainnet');
                    }
                  }}
                  placeholder={isHl ? '0x...' : t('未配置，请输入 API Key', 'Enter API Key')}
                />
              )}
              {hasSavedKey ? (
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    setIsReplacingKey((v) => !v);
                    setApiKey('');
                  }}
                >
                  {isReplacingKey ? t('保留原值', 'Keep') : t('更换', 'Replace')}
                </button>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>
                {isHl
                  ? t('API Agent 私钥 (0x... 66位)', 'API Agent Private Key (0x...)')
                  : 'API Secret'}
              </span>
              {hasSavedSecret ? (
                <span className={`tag ${hasDecryptOrAuthError ? 'tag-negative' : 'tag-positive'}`}>
                  {hasDecryptOrAuthError
                    ? t('已配置 · 请重新录入', 'Saved · Re-enter')
                    : t('已加密配置', 'Encrypted')}
                </span>
              ) : (
                <span className="tag">{t('未配置', 'Not set')}</span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {hasSavedSecret && !isReplacingSecret ? (
                <input
                  className="mono"
                  type="text"
                  readOnly
                  value="••••••••••••••••"
                />
              ) : (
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
                      !hasSavedKey &&
                      nextVal.trim().length > 0
                    ) {
                      setEnvironment('mainnet');
                    }
                  }}
                  placeholder={t('未配置，请输入 API Secret', 'Enter API Secret')}
                />
              )}
              {hasSavedSecret ? (
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    setIsReplacingSecret((v) => !v);
                    setApiSecret('');
                  }}
                >
                  {isReplacingSecret ? t('保留原值', 'Keep') : t('更换', 'Replace')}
                </button>
              ) : null}
            </div>
          </div>

          {isOkx ? (
            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span>OKX Passphrase</span>
                {hasSavedPassphrase ? (
                  <span className="tag tag-positive">{t('已加密配置', 'Encrypted')}</span>
                ) : (
                  <span className="tag">{t('未配置', 'Not set')}</span>
                )}
              </label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {hasSavedPassphrase && !isReplacingPassphrase ? (
                  <input
                    className="mono"
                    type="text"
                    readOnly
                    value="••••••••••••"
                  />
                ) : (
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={t('未配置，请输入 OKX Passphrase', 'Enter OKX Passphrase')}
                  />
                )}
                {hasSavedPassphrase ? (
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => {
                      setIsReplacingPassphrase((v) => !v);
                      setPassphrase('');
                    }}
                  >
                    {isReplacingPassphrase ? t('保留原值', 'Keep') : t('更换', 'Replace')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="field">
            <label>{t('保证金模式 / VIP 档位', 'Margin Mode / VIP Tier')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                value={marginMode}
                onChange={(e) => setMarginMode(e.target.value as 'cross' | 'isolated' | 'unified_trading_account')}
              >
                <option value="cross">Cross</option>
                <option value="isolated">Isolated</option>
                <option value="unified_trading_account">UTA</option>
              </select>
              <input
                className="mono"
                type="text"
                value={vipTier}
                onChange={(e) => setVipTier(e.target.value)}
                placeholder="VIP0"
                style={{ width: 112 }}
              />
            </div>
          </div>

          <div className="field">
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span>{t('现货 Maker / Taker (bps)', 'Spot Maker / Taker (bps)')}</span>
              <button
                type="button"
                className="btn btn-xs btn-tinted"
                disabled={busy}
                onClick={handleTestConnectivity}
              >
                {t('自动读取费率', 'Auto-Read Fees')}
              </button>
            </label>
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
            {feeSyncNote ? (
              <div className="muted" style={{ fontSize: 'var(--text-caption-1)', marginTop: 4 }}>
                {feeSyncNote}
              </div>
            ) : null}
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
            <label>{t('下单限频 (/s) / REST 权重 (/min)', 'Order Limit (/s) / REST Weight (/min)')}</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="mono"
                type="number"
                min={1}
                value={maxOrdersPerSec}
                onChange={(e) => setMaxOrdersPerSec(e.target.value)}
              />
              <input
                className="mono"
                type="number"
                min={60}
                value={restWeightPerMin}
                onChange={(e) => setRestWeightPerMin(e.target.value)}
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
            <input
              type="checkbox"
              checked={platformTokenFeeDiscount}
              onChange={(e) => setPlatformTokenFeeDiscount(e.target.checked)}
            />
            {t('平台币抵扣手续费', 'Platform Token Fee Discount')}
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
