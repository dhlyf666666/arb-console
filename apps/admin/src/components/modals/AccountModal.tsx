import React, { useEffect, useState } from 'react';
import { parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { ConfirmActionModal } from '../ConfirmActionModal';
import { evaluateAccountAccessStatus } from '../../utils/adminAccountMath';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import {
  ALL_EXCHANGES,
  type CredentialVerifyReport,
  type DetectedAccountFeeProfile,
  type ExchangeAccount,
  type ExchangeEnvironment,
  type ExchangeId,
} from '../../types/domain';
import './AccountModal.css';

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
  astralx: { vipTier: 'VIP0', spotMaker: '10', spotTaker: '10', perpMaker: '2', perpTaker: '5', maxOrders: '10', restWeight: '1200' },
  hotcoin: { vipTier: 'VIP0', spotMaker: '20', spotTaker: '20', perpMaker: '2', perpTaker: '6', maxOrders: '10', restWeight: '1200' },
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

type AccountSection = 'credentials' | 'trading';

type CredentialAction = 'keep' | 'replace' | 'clear';

interface CredentialFieldProps {
  id: 'account-key' | 'account-secret' | 'account-passphrase';
  label: string;
  saved: boolean;
  mask?: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}

/** 已存凭据只展示脱敏摘要。进入编辑后使用空白输入框，掩码不会成为提交值。 */
function CredentialField({ id, label, saved, mask, value, placeholder, onChange }: CredentialFieldProps) {
  const { t } = useI18n();
  if (mask !== undefined) {
    const summary = saved ? mask : t('未配置', 'Not set');
    return (
      <div className="account-key-summary">
        <span className="muted">{label}</span>
        <span className={id === 'account-key' && saved ? 'mono' : undefined}>{summary}</span>
      </div>
    );
  }

  const isKey = id === 'account-key';
  return (
    <div className="field account-credential">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="mono"
        type={isKey ? 'text' : 'password'}
        autoComplete={isKey ? 'off' : 'new-password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

/** 每组凭据只展示一条提示，区分权限阻断、旧密钥不可用、上次验证失败和一般录入说明。 */
function CredentialNote({ account, action, needsReentry }: {
  account: ExchangeAccount | null;
  action: CredentialAction;
  needsReentry: boolean;
}) {
  const { t, isEn } = useI18n();
  if (action === 'clear') {
    return (
      <p role="status" className="account-key-note warn-text">
        {t(
          '保存后将清空已存密钥并切换到本地模拟。交易所端的密钥不会被撤销。',
          'Saving removes all credentials here and switches to local simulation. Keys on the exchange are not revoked.'
        )}
      </p>
    );
  }
  const access = account && evaluateAccountAccessStatus(account, isEn);
  let message = '';
  let tone = 'muted';
  if (account?.withdraw_permission_warning) {
    message = t(
      '密钥已开启提币权限，实盘下单已阻止。请关闭提币权限或更换密钥。',
      'Withdrawals enabled. Live orders are blocked. Disable withdrawals or replace the key.'
    );
    tone = 'neg';
  } else if (needsReentry) {
    message = t('无法读取已存密钥，请重新填写所需凭据。', 'Saved credentials cannot be read. Re-enter the required fields.');
    tone = 'warn-text';
  } else if (action === 'replace') {
    message = t('仅开启交易权限，请关闭提币权限。', 'Enable trading only. Keep withdrawals disabled.');
  } else if (account?.last_verify_outcome === 'transport_unreachable' && !account.credential_access?.authenticated) {
    message = t('上次连接超时，请重新测试。', 'The last connection timed out. Test again.');
    tone = 'warn-text';
  } else if (access?.tone === 'negative' || account?.last_verify_outcome === 'auth_rejected') {
    message = t('上次验证未通过，请检查密钥和 IP 白名单。', 'Verification failed. Check the key and IP allowlist.');
    tone = 'warn-text';
  }
  if (!message) return null;
  return <p role="status" className={`account-key-note ${tone}`}>{message}</p>;
}

interface FeeInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** 用市场和成交角色标识每项费率，保留负数返佣输入。 */
function FeeInput({ label, value, onChange }: FeeInputProps) {
  return (
    <input
      className="mono"
      aria-label={`${label} (bps)`}
      type="number"
      step="0.1"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** 在当前分段内给出最近一次校验结果，提币权限风险优先于成功提示。 */
function AccountVerification({ report }: { report: CredentialVerifyReport }) {
  const { t } = useI18n();
  if (report.authenticated !== true) {
    const detail = report.error || report.detail || report.summary;
    return (
      <div id="account-verify-error" className="alert-banner tone-warn" role="alert">
        <strong>{t('验证未通过', 'Verification failed')}</strong>
        <span>{detail || t('交易所拒绝签名或未配置有效 API 凭据', 'Signature rejected or missing credentials')}</span>
      </div>
    );
  }
  if (report.withdraw_enabled_warning === true) {
    return (
      <div id="account-withdraw-warning" className="alert-banner tone-neg" role="alert">
        <strong>{t('已阻止实盘下单（Zero-Withdrawal-Key）', 'Zero-Withdrawal-Key Violation — Live Trading Blocked')}</strong>
        <span>
          {t(
            '该密钥已开启提币权限。请立即在交易所关闭提币权限，或更换密钥。',
            'This key allows withdrawals. Disable withdrawals on the exchange immediately or replace the key.'
          )}
        </span>
      </div>
    );
  }
  return (
    <div id="account-verify-ok" className="alert-banner tone-pos" role="status">
      <strong>{t('鉴权通过（无提币权限）', 'Verified (No Withdrawal Scope)')}</strong>
      <span>{[report.summary, report.balance_summary].filter(Boolean).join(' · ')}</span>
    </div>
  );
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
  const [section, setSection] = useState<AccountSection>('credentials');
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [accountId, setAccountId] = useState('');
  const [label, setLabel] = useState('');
  const [exchange, setExchange] = useState<ExchangeId>('binance');
  const [environment, setEnvironment] = useState<ExchangeEnvironment>('mainnet');
  const [enabled, setEnabled] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [marginMode, setMarginMode] = useState<ExchangeAccount['margin_mode']>('cross');
  const [vipTier, setVipTier] = useState('VIP0');
  const [platformTokenFeeDiscount, setPlatformTokenFeeDiscount] = useState(false);
  const [spotMakerBps, setSpotMakerBps] = useState('10');
  const [spotTakerBps, setSpotTakerBps] = useState('10');
  const [perpMakerBps, setPerpMakerBps] = useState('2');
  const [perpTakerBps, setPerpTakerBps] = useState('5');
  const [maxOrdersPerSec, setMaxOrdersPerSec] = useState('10');
  const [restWeightPerMin, setRestWeightPerMin] = useState('2400');
  const [credentialAction, setCredentialAction] = useState<CredentialAction>('keep');
  const [confirmClear, setConfirmClear] = useState(false);
  const [feeSyncNote, setFeeSyncNote] = useState<string | null>(null);
  const [verifyReport, setVerifyReport] = useState<CredentialVerifyReport | null>(null);
  const [busy, setBusy] = useState(false);

  const hasSavedKey = Boolean(editingAccount?.has_api_key);
  const hasSavedSecret = editingAccount?.has_api_secret ?? (hasSavedKey && editingAccount?.exchange !== 'astralx');
  const hasSavedPassphrase = Boolean(editingAccount?.has_passphrase);
  const hasCredentials = hasSavedKey || hasSavedSecret || hasSavedPassphrase;
  const needsReentry = editingAccount?.credentials_decryptable === false
    || editingAccount?.last_verify_outcome === 'decryption_failed';

  useEffect(() => {
    if (!open || confirmClear) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose, confirmClear]);

  useEffect(() => {
    if (!open) return;
    setSection('credentials');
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
    setCredentialAction(hasCredentials && !needsReentry ? 'keep' : 'replace');
    setConfirmClear(false);
    setApiKey('');
    setApiSecret('');
    setPassphrase('');
    setFeeSyncNote(null);
    setVerifyReport(null);
  }, [
    open,
    editingAccount?.account_id,
    editingAccount?.environment,
    hasCredentials,
    needsReentry,
  ]);

  // 分段共享滚动容器，切换后从第一行开始阅读，校验反馈在两页均可见。
  React.useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [section, verifyReport]);

  if (!open) return null;

  const isHl = exchange === 'hyperliquid';
  const isOkx = exchange === 'okx';
  const isEdit = Boolean(editingAccount);
  const replacing = credentialAction === 'replace';
  const clearing = hasCredentials && credentialAction === 'clear';
  const credentials = {
    raw_api_key: replacing ? apiKey.trim() || null : null,
    raw_api_secret: replacing ? apiSecret.trim() || null : null,
    raw_passphrase: replacing && isOkx ? passphrase.trim() || null : null,
  };

  /** 切换操作时丢弃未保存的输入，避免把替换值与清空请求一起提交。 */
  const changeCredentialAction = (action: CredentialAction) => {
    setCredentialAction(action);
    setApiKey('');
    setApiSecret('');
    setPassphrase('');
    setVerifyReport(null);
    setFeeSyncNote(null);
  };

  const sections = [
    { key: 'credentials', title: t('账户与密钥', 'Account & Keys') },
    { key: 'trading', title: t('交易与费率', 'Trading & Fees') },
  ] as const;

  /** 键盘切换分段时同步焦点，Tab 键直接进入选中页的表单。 */
  const switchSection = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    let next: AccountSection = section === 'credentials' ? 'trading' : 'credentials';
    if (key === 'Home') next = 'credentials';
    if (key === 'End') next = 'trading';
    setSection(next);
    const group = event.currentTarget.parentElement;
    group?.querySelector<HTMLButtonElement>(`#account-tab-${next}`)?.focus();
  };

  /** 表单跨页校验时展示首个无效字段所在页，再让浏览器定位并显示输入要求。 */
  const revealInvalidField = (event: React.InvalidEvent<HTMLFormElement>) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    const panel = field.closest('[role="tabpanel"]');
    if (!panel?.hasAttribute('hidden')) return;
    event.preventDefault();
    if (field !== event.currentTarget.querySelector('input:invalid')) return;
    setSection(panel.id === 'account-panel-trading' ? 'trading' : 'credentials');
    requestAnimationFrame(() => field.reportValidity());
  };

  /** 新建时切换交易所，并应用对应的费率和限频初值。 */
  const selectExchange = (venue: ExchangeId) => {
    setExchange(venue);
    setVerifyReport(null);
    setFeeSyncNote(null);
    const defaults = DEFAULT_FEE_BY_EXCHANGE[venue];
    setVipTier(defaults.vipTier);
    setSpotMakerBps(defaults.spotMaker);
    setSpotTakerBps(defaults.spotTaker);
    setPerpMakerBps(defaults.perpMaker);
    setPerpTakerBps(defaults.perpTaker);
    setMaxOrdersPerSec(defaults.maxOrders);
    setRestWeightPerMin(defaults.restWeight);
  };

  /** 首次在本地模拟账户录入密钥或私钥时，将网络选择同步到主网。 */
  const updateCredential = (setValue: (value: string) => void, value: string) => {
    setVerifyReport(null);
    setValue(value);
    const firstCredential = !hasSavedKey && value.trim().length > 0;
    if (environment === 'local_paper' && firstCredential) setEnvironment('mainnet');
  };

  const applyDetectedFeeProfile = (fees: DetectedAccountFeeProfile | null | undefined) => {
    if (!fees) return;
    if (fees.vip_tier) setVipTier(fees.vip_tier);
    if (fees.spot_maker_bps != null) setSpotMakerBps(String(fees.spot_maker_bps));
    if (fees.spot_taker_bps != null) setSpotTakerBps(String(fees.spot_taker_bps));
    if (fees.perp_maker_bps != null) setPerpMakerBps(String(fees.perp_maker_bps));
    if (fees.perp_taker_bps != null) setPerpTakerBps(String(fees.perp_taker_bps));
    if (fees.max_orders_per_sec != null) setMaxOrdersPerSec(String(fees.max_orders_per_sec));
    if (fees.rest_weight_per_min != null) setRestWeightPerMin(String(fees.rest_weight_per_min));
    if (fees.platform_token_fee_discount != null) {
      setPlatformTokenFeeDiscount(Boolean(fees.platform_token_fee_discount));
    }
    const tierSuffix = fees.vip_tier ? ` (${fees.vip_tier})` : '';
    setFeeSyncNote(
      fees.source === 'exchange_api'
        ? t(`已从交易所实时读取精准费率${tierSuffix}`, `Synced exact live fees from exchange${tierSuffix}`)
        : t(`当前使用 VIP0 保守基线（成交后自动校准）${tierSuffix}`, `Using conservative VIP0 baseline (auto-calibrated from fills)${tierSuffix}`)
    );
  };

  /** 仅对当前选择的凭据进行验证，准备清空时不再请求旧密钥。 */
  const handleTestConnectivity = async () => {
    if (clearing || busy) return;
    setVerifyReport(null);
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
          ...credentials,
        }),
      });
      const report = res.report ?? null;
      setVerifyReport(report);
      if (!report) {
        onToast(res.message || t('未收到验证结果，请重试。', 'No verification result. Try again.'), true);
        return;
      }
      if (report.authenticated && report.detected_fees) {
        applyDetectedFeeProfile(report.detected_fees);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  /** 清空是账户级操作，只有确认界面能提交清空请求。 */
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (clearing) {
      setConfirmClear(true);
      return;
    }
    void saveAccount(false);
  };

  /** 保存当前表单。清空时与本地模拟环境一并提交，仍使用账户版本检查。 */
  const saveAccount = async (clearConfirmed: boolean) => {
    const sMaker = parseStrictFiniteNumber(spotMakerBps);
    const sTaker = parseStrictFiniteNumber(spotTakerBps);
    const pMaker = parseStrictFiniteNumber(perpMakerBps);
    const pTaker = parseStrictFiniteNumber(perpTakerBps);
    const ordRate = parseStrictFiniteNumber(maxOrdersPerSec);
    const weightLimit = parseStrictFiniteNumber(restWeightPerMin);

    const invalidFees = [sMaker, sTaker, pMaker, pTaker].includes(null);
    const invalidOrderLimit = ordRate === null || ordRate < 1;
    const invalidWeight = weightLimit === null || weightLimit < 60;
    if (invalidFees || invalidOrderLimit || invalidWeight) {
      setSection('trading');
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
            environment: clearConfirmed ? 'local_paper' : environment,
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
            ...credentials,
            clear_credentials: clearConfirmed,
            expected_version: isEdit ? (editingAccount?.version ?? 1) : 0,
          }),
        }
      );
      const success = clearConfirmed
        ? t('密钥已清空，账户已切换到本地模拟', 'Saved keys removed. Account switched to local simulation.')
        : t('交易所账户已保存', 'Exchange account saved');
      onToast(success);
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  /** 按账户标识、归属交易所和运行环境排列基本信息。 */
  const renderAccountInfo = () => (
    <div className="form-grid account-identity">
      <div className="field">
        <label htmlFor="account-id">{t('账户 ID', 'Account ID')}</label>
        <input
          id="account-id"
          className="mono"
          required
          disabled={isEdit}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          placeholder="bn-main-01"
        />
      </div>
      <div className="field">
        <label htmlFor="account-label">{t('显示别名', 'Display Label')}</label>
        <input
          id="account-label"
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Binance Main VIP1"
        />
      </div>
      <div className="field">
        <label htmlFor="account-venue">{t('交易所', 'Exchange')}</label>
        <select
          id="account-venue"
          value={exchange}
          disabled={isEdit}
          onChange={(e) => selectExchange(e.target.value as ExchangeId)}
        >
          {ALL_EXCHANGES.map((ex) => (
            <option key={ex} value={ex}>{ex.toUpperCase()}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="account-environment">{t('网络环境', 'Environment')}</label>
        <select
          id="account-environment"
          value={clearing ? 'local_paper' : environment}
          disabled={clearing || busy}
          onChange={(e) => {
            setVerifyReport(null);
            setEnvironment(e.target.value as ExchangeEnvironment);
          }}
        >
          <option value="mainnet">{t('主网实盘', 'Mainnet')}</option>
          <option value="exchange_testnet">{t('交易所测试网', 'Exchange Testnet')}</option>
          <option value="local_paper">{t('本地模拟沙盒', 'Local Paper Sandbox')}</option>
        </select>
      </div>
    </div>
  );

  /** 将已存密钥的查看、更换和清空集中到同一个菜单。 */
  const renderCredentials = () => (
    <>
      <section className="account-block account-credentials" aria-labelledby="account-credentials-title">
        <div className="account-field-heading">
          <h3 id="account-credentials-title">{t('API 凭据', 'API Credentials')}</h3>
          {hasCredentials && (
            <select
              id="account-credential-action"
              aria-label={t('密钥操作', 'Credential action')}
              value={credentialAction}
              disabled={busy}
              onChange={(e) => changeCredentialAction(e.target.value as CredentialAction)}
            >
              <option value="keep">{t('保留现有密钥', 'Keep saved keys')}</option>
              <option value="replace">{t('更换密钥', 'Replace keys')}</option>
              <option value="clear">{t('清空已存密钥', 'Clear saved keys')}</option>
            </select>
          )}
        </div>
        {!clearing && renderCredentialFields()}
        {!verifyReport && (
          <CredentialNote account={editingAccount} action={credentialAction} needsReentry={needsReentry} />
        )}
      </section>
      <label className="account-choice">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {t('启用此账户', 'Enabled')}
      </label>
    </>
  );

  /** 按交易所排列密钥字段，保留原值只适用于可用的已存凭据。 */
  const renderCredentialFields = () => {
    const keeping = credentialAction === 'keep';
    const canReuse = !needsReentry;
    const reuse = t('留空保留原值', 'Leave blank to keep');
    const stored = t('已保存', 'Saved');
    const keyPlaceholder = isHl ? '0x...' : t('请输入 API Key', 'Enter API Key');
    let secretPlaceholder = t('请输入 API Secret', 'Enter API Secret');
    if (isHl) secretPlaceholder = '0x...';
    if (exchange === 'astralx') secretPlaceholder = t('单钥模式留空', 'Optional for single-key mode');
    return (
      <div className={keeping ? 'account-key-list' : 'form-grid'}>
        <CredentialField
          id="account-key"
          label={isHl ? t('主钱包地址（42 位）', 'Master wallet (42 chars)') : 'API Key'}
          saved={hasSavedKey}
          mask={keeping ? editingAccount?.api_key_masked || stored : undefined}
          value={apiKey}
          placeholder={canReuse && hasSavedKey ? reuse : keyPlaceholder}
          onChange={(value) => updateCredential(setApiKey, value)}
        />
        <CredentialField
          id="account-secret"
          label={isHl ? t('API Agent 私钥（66 位）', 'Agent private key (66 chars)') : 'API Secret'}
          saved={hasSavedSecret}
          mask={keeping ? stored : undefined}
          value={apiSecret}
          placeholder={canReuse && hasSavedSecret ? reuse : secretPlaceholder}
          onChange={(value) => updateCredential(setApiSecret, value)}
        />
        {isOkx && (
          <CredentialField
            id="account-passphrase"
            label="OKX Passphrase"
            saved={hasSavedPassphrase}
            mask={keeping ? stored : undefined}
            value={passphrase}
            placeholder={canReuse && hasSavedPassphrase ? reuse : t('请输入 OKX Passphrase', 'Enter OKX Passphrase')}
            onChange={(value) => {
              setVerifyReport(null);
              setPassphrase(value);
            }}
          />
        )}
      </div>
    );
  };

  /** 将保证金模式、费率矩阵和请求限额分组显示；实盘与测试网费率由对账服务定时自动同步并实时下发，仅本地模拟支持自定义输入。 */
  const renderTrading = () => {
    const effectiveEnv: ExchangeEnvironment = clearing ? 'local_paper' : environment;
    const isAutoSyncedFeeEnv = effectiveEnv !== 'local_paper';
    const spotOrigin = verifyReport?.detected_fees?.spot_fee_origin ?? editingAccount?.spot_fee_origin;
    const perpOrigin = verifyReport?.detected_fees?.perp_fee_origin ?? editingAccount?.perp_fee_origin;
    const symbolOverrides = verifyReport?.detected_fees?.symbol_overrides?.length
      ? verifyReport.detected_fees.symbol_overrides
      : (editingAccount?.symbol_fee_overrides ?? []);
    const harvestedCount = symbolOverrides.filter((o) => o.origin === 'fill_harvested').length;
    const isBothApiSynced = (spotOrigin === 'exchange_api' && perpOrigin === 'exchange_api')
      || (exchange !== 'astralx' && exchange !== 'hotcoin'
        && (editingAccount?.fee_source === 'exchange_api' || verifyReport?.detected_fees?.source === 'exchange_api'));
    const isSpotOnlyApi = exchange === 'astralx'
      && (spotOrigin === 'exchange_api' || editingAccount?.fee_source === 'exchange_api');
    const syncTimeText = editingAccount?.fee_synced_at_ms
      ? new Date(editingAccount.fee_synced_at_ms).toLocaleTimeString()
      : '';

    let feeHeaderTag = <span className="tag">{t('本地模拟自定义', 'Paper Custom')}</span>;
    if (isAutoSyncedFeeEnv) {
      if (isBothApiSynced) {
        feeHeaderTag = <span className="tag tag-positive">{t('交易所精准同步', 'Exact API Sync')}</span>;
      } else if (isSpotOnlyApi) {
        feeHeaderTag = <span className="tag tag-cyan">{t('现货接口同步 · 永续成交校准', 'Spot API · Perp Fill-Calibrated')}</span>;
      } else if (harvestedCount > 0) {
        feeHeaderTag = (
          <span className="tag tag-positive">
            {t(`VIP0 基线 · 已成交校准 ${harvestedCount} 币对`, `VIP0 · ${harvestedCount} Fill-Calibrated`)}
          </span>
        );
      } else {
        feeHeaderTag = <span className="tag">{t('VIP0 保守基线 + 成交校准', 'VIP0 Baseline + Fill Calibration')}</span>;
      }
    }

    let autoFeeNote = '';
    if (isAutoSyncedFeeEnv) {
      const suffix = syncTimeText ? t(`（最近同步 ${syncTimeText}）`, ` (last synced ${syncTimeText})`) : '';
      if (isBothApiSynced) {
        autoFeeNote = t(
          `账户基线与活跃币对特殊费率均由对账服务每 5 分钟精准拉取上报并下发执行节点${suffix}`,
          `Account baseline and per-symbol overrides are synced every 5 minutes and pushed to workers${suffix}`
        );
      } else if (isSpotOnlyApi) {
        autoFeeNote = t(
          `现货由交易所接口实时同步；永续无事前费率接口，事前按 VIP0 保守基线准入，实盘成交后自动回收校准${suffix}`,
          `Spot fees sync via API; perp degrades to VIP0 baseline and auto-calibrates from real fills${suffix}`
        );
      } else if (exchange === 'hotcoin') {
        autoFeeNote = t(
          '该所无事前费率接口：事前按公开 VIP0 保守基线（现货 20/20、永续 2/6 bps）准入，实盘成交后自动从真实成交回执回收校准币对费率',
          'No pre-trade fee API: starts at conservative VIP0 baseline (spot 20/20, perp 2/6 bps) and auto-calibrates per symbol from real fill receipts'
        );
      } else {
        autoFeeNote = t(
          '保存后由对账服务定时拉取精准费率；拉取前按公开 VIP0 保守基线准入，实盘成交后自动回收校准',
          'Exact fees sync on schedule after saving; conservative VIP0 baseline and fill calibration apply before sync'
        );
      }
    }

    return (
      <div id="account-panel-trading" role="tabpanel" aria-labelledby="account-tab-trading" hidden={section !== 'trading'}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="account-margin">{t('保证金模式', 'Margin Mode')}</label>
            <select
              id="account-margin"
              value={marginMode}
              onChange={(e) => setMarginMode(e.target.value as ExchangeAccount['margin_mode'])}
            >
              <option value="cross">{t('全仓 (Cross)', 'Cross')}</option>
              <option value="isolated">{t('逐仓 (Isolated)', 'Isolated')}</option>
              <option value="unified_trading_account">{t('统一交易账户 (UTA)', 'Unified Trading Account (UTA)')}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="account-vip">{t('VIP 档位', 'VIP Tier')}</label>
            {isAutoSyncedFeeEnv ? (
              <div id="account-vip" className="account-readonly-value mono" aria-readonly="true">
                {vipTier || DEFAULT_FEE_BY_EXCHANGE[exchange].vipTier}
              </div>
            ) : (
              <input id="account-vip" value={vipTier} onChange={(e) => setVipTier(e.target.value)} placeholder="VIP0" />
            )}
          </div>
        </div>

        <section className="account-block" aria-labelledby="account-fees">
          <div className="account-field-heading">
            <h3 id="account-fees">{t('交易手续费', 'Trading Fees')} <span className="muted">(bps)</span></h3>
            {feeHeaderTag}
          </div>
          <div className="account-fee-grid">
            <span />
            <span className="muted">{t('挂单 Maker', 'Maker')}</span>
            <span className="muted">{t('吃单 Taker', 'Taker')}</span>
            <span>{t('现货', 'Spot')}</span>
            {isAutoSyncedFeeEnv ? (
              <>
                <span className="account-readonly-value mono" aria-readonly="true">{spotMakerBps} bps</span>
                <span className="account-readonly-value mono" aria-readonly="true">{spotTakerBps} bps</span>
              </>
            ) : (
              <>
                <FeeInput label={t('现货 Maker', 'Spot Maker')} value={spotMakerBps} onChange={setSpotMakerBps} />
                <FeeInput label={t('现货 Taker', 'Spot Taker')} value={spotTakerBps} onChange={setSpotTakerBps} />
              </>
            )}
            <span>{t('永续', 'Perp')}</span>
            {isAutoSyncedFeeEnv ? (
              <>
                <span className="account-readonly-value mono" aria-readonly="true">{perpMakerBps} bps</span>
                <span className="account-readonly-value mono" aria-readonly="true">{perpTakerBps} bps</span>
              </>
            ) : (
              <>
                <FeeInput label={t('永续 Maker', 'Perp Maker')} value={perpMakerBps} onChange={setPerpMakerBps} />
                <FeeInput label={t('永续 Taker', 'Perp Taker')} value={perpTakerBps} onChange={setPerpTakerBps} />
              </>
            )}
          </div>
          {(autoFeeNote || feeSyncNote) && (
            <div className="account-fee-note muted" role="status">{autoFeeNote || feeSyncNote}</div>
          )}
          {symbolOverrides.length > 0 && (
            <div className="account-symbol-fees" aria-label={t('币对专属与成交校准费率', 'Per-symbol and fill-calibrated fees')}>
              <div className="account-symbol-fees-title muted">
                {t(`币对专属与成交校准费率 (${symbolOverrides.length})`, `Per-Symbol & Calibrated Fees (${symbolOverrides.length})`)}
              </div>
              <div className="account-symbol-fee-table">
                <span className="muted">{t('币对 / 市场', 'Symbol / Market')}</span>
                <span className="muted">Maker / Taker</span>
                <span className="muted">{t('来源', 'Origin')}</span>
                {symbolOverrides.map((ov) => (
                  <React.Fragment key={`${ov.symbol}:${ov.instrument}`}>
                    <span className="mono">
                      {ov.symbol}{' '}
                      <span className="muted">{ov.instrument === 'perp' ? t('永续', 'Perp') : t('现货', 'Spot')}</span>
                    </span>
                    <span className="mono">{ov.maker_bps} / {ov.taker_bps} bps</span>
                    <span>
                      <span className={`tag ${ov.origin === 'exchange_api' ? 'tag-positive' : 'tag-cyan'}`}>
                        {ov.origin === 'exchange_api'
                          ? t('API 精准', 'API Exact')
                          : t('成交回执校准', 'Fill Calibrated')}
                      </span>
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
          <label className="account-choice">
            <input
              type="checkbox"
              checked={platformTokenFeeDiscount}
              onChange={(e) => setPlatformTokenFeeDiscount(e.target.checked)}
            />
            {t('平台币抵扣手续费', 'Platform Token Fee Discount')}
          </label>
        </section>

        <div className="account-block form-grid account-limits">
          <div className="field">
            <label htmlFor="account-orders">{t('下单限频（笔/秒）', 'Order limit (orders/s)')}</label>
            <input
              id="account-orders"
              className="mono"
              type="number"
              min={1}
              value={maxOrdersPerSec}
              onChange={(e) => setMaxOrdersPerSec(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="account-rest">{t('REST 权重（每分钟）', 'REST weight (per minute)')}</label>
            <input
              id="account-rest"
              className="mono"
              type="number"
              min={60}
              value={restWeightPerMin}
              onChange={(e) => setRestWeightPerMin(e.target.value)}
            />
          </div>
        </div>
      </div>
    );
  };

  if (confirmClear && editingAccount) {
    return (
      <ConfirmActionModal
        dialog={{
          title: t('清空已存密钥？', 'Clear saved keys?'),
          subject: { label: exchange.toUpperCase(), value: `${editingAccount.label} · ${editingAccount.account_id}` },
          message: t(
            '将保存账户修改，清空本系统中的 API 凭据，并切换到本地模拟。此操作不会平仓或撤单。',
            'Save changes, remove all credentials from this system and switch to local simulation. Open positions and orders will remain.'
          ),
          confirmLabel: t('确认清空并保存', 'Clear and Save'),
          danger: true,
        }}
        onResolve={(approved) => {
          setConfirmClear(false);
          if (approved) {
            void saveAccount(true);
          } else {
            changeCredentialAction(needsReentry ? 'replace' : 'keep');
          }
        }}
      />
    );
  }

  const saveLabel = clearing ? t('清空并保存…', 'Clear and Save…') : t('保存账户', 'Save Account');
  return (
    <div id="modal-account" className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="account-title">
      <form className="modal-card" onInvalidCapture={revealInvalidField} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 id="account-title" className="modal-title">
            {isEdit
              ? t('编辑交易所账户', 'Edit Exchange Account')
              : t('绑定新交易所 API 账户', 'Bind Exchange API Account')}
          </h2>
          <button type="button" className="btn btn-xs account-dismiss" aria-label={t('关闭', 'Close')} onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="segmented account-tabs" role="tablist" aria-label={t('账户设置', 'Account settings')}>
          {sections.map(({ key, title }) => (
            <button
              key={key}
              id={`account-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={section === key}
              aria-controls={`account-panel-${key}`}
              tabIndex={section === key ? 0 : -1}
              className={`seg-btn${section === key ? ' is-active' : ''}`}
              onClick={() => setSection(key)}
              onKeyDown={switchSection}
            >
              {title}
            </button>
          ))}
        </div>

        <div className="account-body" ref={contentRef}>
          {verifyReport && <AccountVerification report={verifyReport} />}
          <fieldset disabled={busy}>
            <div id="account-panel-credentials" role="tabpanel" aria-labelledby="account-tab-credentials" hidden={section !== 'credentials'}>
              {renderAccountInfo()}
              {renderCredentials()}
            </div>
            {renderTrading()}
          </fieldset>
        </div>

        <div className="modal-actions">
          {!clearing && (
            <button type="button" className="btn btn-tinted" disabled={busy} onClick={handleTestConnectivity}>
              {t('测试凭据与时钟偏移', 'Test Credentials')}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('处理中…', 'Working…') : saveLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
