/**
 * 零提币金库、同所现货<->合约内部划转、跨所在途 NAV 保护登记、HLP 官方协议金库与碎币清扫单页（`adm-treasury`）：
 * 1. 绑定 `usePageTab()` 支持侧栏与全局搜索直达 `transfer` / `history` / `vault` / `positions` 子标签。
 * 2. 严格遵循后端 `POST /api/admin/treasury/transfer` 权威契约（请求携带 `register_inflight_nav_guard`，
 *    严格依据响应 `zero_withdraw_key_policy` 与 `inflight_nav_registered` 展示推荐公链、冷端人工提币指引与真实在途 NAV 登记结果，
 *    严禁在未登记成功时误导操作员“已登记在途资产”）。
 */

import React, { useState } from 'react';
import {
  fmtDateTime,
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
  type TreasuryView,
} from '../../types/domain';

interface CrossChainRebalanceRecommendationView {
  asset?: string;
  amount?: string | number;
  recommended_chain?: string;
  chain?: string;
  estimated_chain_fee?: string | number;
  estimated_net_arrival?: string | number;
  estimated_usd_value?: string | number;
  eta_secs?: number;
  zero_withdraw_key_enforced?: boolean;
}

interface SimulatedTransferReceiptPayload {
  transfer_id?: string;
  asset?: string;
  amount?: string | number;
  net_arrival_amount?: string | number;
  chain?: string;
  expires_at_ms?: number;
}

interface TreasuryTransferResponse {
  ok: boolean;
  zero_withdraw_key_policy?: boolean;
  inflight_nav_registered?: boolean;
  transfer_id?: string;
  expires_at_ms?: number;
  transfer?: SimulatedTransferReceiptPayload | null;
  recommendation?: CrossChainRebalanceRecommendationView | string | null;
  message?: string;
  treasury?: TreasuryView;
}

const SUPPORTED_CHAINS = ['Arbitrum', 'Optimism', 'Tron', 'BSC', 'Solana', 'Ethereum'] as const;

/**
 * 将后端 `eta_secs`（秒数）格式化为秒或分钟的人类可读预计到账耗时文案。
 */
function formatEtaDurationText(
  etaSecs: number,
  t: (zh: string, en: string) => string
): string {
  if (etaSecs < 60) {
    return t(`预计 ${etaSecs} 秒到账`, `ETA ${etaSecs}s`);
  }
  const mins = Math.floor(etaSecs / 60);
  const remSecs = etaSecs % 60;
  if (remSecs === 0) {
    return t(`预计 ${mins} 分钟（${etaSecs} 秒）到账`, `ETA ${mins}m (${etaSecs}s)`);
  }
  return t(`预计 ${mins} 分 ${remSecs} 秒到账`, `ETA ${mins}m ${remSecs}s`);
}

/**
 * 解析后端 `CrossChainRebalanceRecommendation` 真实序列化字段（`estimated_chain_fee`、`estimated_net_arrival`、`eta_secs`）。
 */
function formatRecommendationText(
  rec: TreasuryTransferResponse['recommendation'],
  fallbackChain: string,
  t: (zh: string, en: string) => string
): string {
  if (!rec) {
    return t(`推荐网络：${fallbackChain}`, `Recommended network: ${fallbackChain}`);
  }
  if (typeof rec === 'string') {
    return rec;
  }
  const chainName = rec.recommended_chain || rec.chain || fallbackChain;
  const assetSuffix = rec.asset ? ` ${rec.asset}` : '';
  const parts = [t(`推荐公链：${chainName}`, `Recommended chain: ${chainName}`)];
  if (rec.estimated_chain_fee !== undefined && rec.estimated_chain_fee !== null) {
    parts.push(
      t(
        `预估链上手续费 ${rec.estimated_chain_fee}${assetSuffix}`,
        `Est. chain fee ${rec.estimated_chain_fee}${assetSuffix}`
      )
    );
  }
  if (rec.estimated_net_arrival !== undefined && rec.estimated_net_arrival !== null) {
    parts.push(
      t(
        `预计净到账 ${rec.estimated_net_arrival}${assetSuffix}`,
        `Est. net arrival ${rec.estimated_net_arrival}${assetSuffix}`
      )
    );
  }
  if (typeof rec.eta_secs === 'number' && Number.isFinite(rec.eta_secs) && rec.eta_secs >= 0) {
    parts.push(formatEtaDurationText(rec.eta_secs, t));
  }
  return parts.join(' · ');
}

/**
 * 统一推导跨所划转响应的实盘零提币策略与 Paper 模拟划转回执语义，确保 Toast 与回执横幅 100% 一致无自相矛盾。
 * 当 `zero_withdraw_key_policy === true && inflight_nav_registered !== true` 时，固定输出醒目的中文未登记风险警示，
 * 严禁采用通用或英文 `res.message` 覆盖核心未登记警示，也严禁在横幅尾部拼接可能矛盾的 `res.message`。
 */
function describeTransferOutcome(
  res: TreasuryTransferResponse,
  fallbackChain: string,
  t: (zh: string, en: string) => string
): {
  isWarning: boolean;
  resolvedTransferId: string | null;
  bannerTitle: string;
  bannerDetail: string;
  toastMessage: string;
} {
  const effectiveChain = res.transfer?.chain || fallbackChain;
  const recText = formatRecommendationText(res.recommendation, effectiveChain, t);
  const resolvedTransferId = res.transfer_id || res.transfer?.transfer_id || null;
  const resolvedExpiresAtMs = res.expires_at_ms ?? res.transfer?.expires_at_ms;

  if (res.zero_withdraw_key_policy === true) {
    const bannerTitle = t(
      '零提币密钥安全策略生效（需人工冷端提币）：',
      'Zero-Withdrawal-Key Policy Active (Manual Withdrawal Required): '
    );
    if (res.inflight_nav_registered === true) {
      const idPart = resolvedTransferId ? ` (单号 ${resolvedTransferId})` : '';
      const idPartEn = resolvedTransferId ? ` (ID ${resolvedTransferId})` : '';
      const expPart = resolvedExpiresAtMs
        ? ` · ${t('保护有效期至', 'Valid until')} ${fmtDateTime(resolvedExpiresAtMs)}`
        : '';
      return {
        isWarning: false,
        resolvedTransferId,
        bannerTitle,
        bannerDetail: `${t(`已登记在途 NAV 保护${idPart}`, `In-Flight NAV guard registered${idPartEn}`)}${expPart} · ${recText}${res.message ? ` · ${res.message}` : ''}`,
        toastMessage: t(
          `零提币策略生效：已登记在途 NAV 保护${resolvedTransferId ? ` (#${resolvedTransferId})` : ''} · ${recText}，请前往交易所人工完成链上提币`,
          `Zero-Withdrawal-Key policy: In-Flight NAV guard registered${resolvedTransferId ? ` (#${resolvedTransferId})` : ''} · ${recText}. Complete withdrawal manually.`
        ),
      };
    }
    return {
      isWarning: true,
      resolvedTransferId,
      bannerTitle,
      bannerDetail: `${t(
        '注意：本次未登记在途 NAV 保护，直接人工提币可能触发回撤或对账熔断（人工提币前可勾选在途保护重新登记）',
        'Warning: In-Flight NAV guard was NOT registered; direct manual withdrawal may trigger drawdown or reconciliation circuit breakers'
      )} · ${recText}`,
      toastMessage: t(
        `零提币策略已返回推荐路由（注意：本次未登记在途 NAV 保护，直接人工提币可能触发回撤或对账熔断）· ${recText}`,
        `Zero-Withdrawal-Key route recommendation returned (Warning: In-Flight NAV guard NOT registered; direct manual withdrawal may trigger drawdown or reconciliation circuit breakers) · ${recText}`
      ),
    };
  }

  const isSimulatedCompleted =
    res.zero_withdraw_key_policy === false ||
    Boolean(res.transfer) ||
    res.inflight_nav_registered === true;

  if (!isSimulatedCompleted) {
    return {
      isWarning: true,
      resolvedTransferId,
      bannerTitle: t('跨所划转登记回执：', 'Cross-Venue Transfer Receipt: '),
      bannerDetail: `${t(
        '注意：本次未登记在途 NAV 保护，直接人工提币可能触发回撤或对账熔断',
        'Warning: In-Flight NAV guard was NOT registered; direct manual withdrawal may trigger drawdown or reconciliation circuit breakers'
      )} · ${recText}`,
      toastMessage: t(
        `跨所划转请求已返回（注意：本次未登记在途 NAV 保护，直接人工提币可能触发回撤或对账熔断）· ${recText}`,
        `Transfer request returned (Warning: In-Flight NAV guard NOT registered; direct manual withdrawal may trigger drawdown or reconciliation circuit breakers) · ${recText}`
      ),
    };
  }

  const idLabelZh = resolvedTransferId ? `（单号 ${resolvedTransferId}）` : '';
  const idLabelEn = resolvedTransferId ? ` (ID ${resolvedTransferId})` : '';
  const arrivalNote =
    res.transfer?.net_arrival_amount != null
      ? ` · ${t('预计净到账', 'Est. net arrival')} ${res.transfer.net_arrival_amount} ${res.transfer.asset || 'USDT'}`
      : '';
  const summaryCore = t(
    `已完成模拟盘跨所划转 / 在途登记${idLabelZh}`,
    `Completed simulated cross-venue transfer / in-flight registration${idLabelEn}`
  );

  return {
    isWarning: false,
    resolvedTransferId,
    bannerTitle: t('模拟盘跨所划转回执：', 'Simulated Cross-Venue Transfer Receipt: '),
    bannerDetail: `${summaryCore}${arrivalNote} · ${recText}${res.message ? ` · ${res.message}` : ''}`,
    toastMessage: res.message || summaryCore,
  };
}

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
  const [transferChain, setTransferChain] = useState<string>('Arbitrum');
  const [transferAmt, setTransferAmt] = useState('500');
  const [registerInflightGuard, setRegisterInflightGuard] = useState(true);
  const [lastTransferOutcome, setLastTransferOutcome] =
    useState<TreasuryTransferResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const treasury = state?.treasury;
  const hlp = treasury?.hlp_vault;
  const accounts = state?.accounts ?? [];
  const dustItems = state?.dust ?? [];
  const inFlightTransfers = treasury?.in_flight_transfers ?? [];
  const isLiveMode = state?.stats?.execution_mode === 'live';

  const tabs = [
    ['all', t('全部金库操作', 'All Treasury')],
    ['transfer', t('资金划转', 'Transfer')],
    ['history', `${t('划转记录', 'Transfer History')} (${inFlightTransfers.length})`],
    ['vault', t('HLP 金库', 'HLP Vault')],
    ['positions', `${t('持仓与结算', 'Positions & Settlement')} (${dustItems.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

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
    const approved = await onRequestConfirm(
      isDeposit
        ? {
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
          }
        : {
            title: t('确认从 Hyperliquid HLP 金库赎回资金', 'Confirm Withdrawal from HLP Vault'),
            subject: {
              label: t('赎回金额', 'Withdrawal Amount'),
              value: `${amt} USDC ← Hyperliquid HLP`,
            },
            message: t(
              `确定从官方 HLP 协议金库赎回 ${amt} USDC 至自有 Hyperliquid 永续账户吗？`,
              `Withdraw ${amt} USDC from HLP protocol vault back to your Hyperliquid perp account?`
            ),
            confirmLabel: t('确认赎回 USDC', 'Confirm Withdraw'),
            danger: false,
          }
    );
    if (!approved) return;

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
    const dirLabel =
      internalDir === 'spot_to_perp'
        ? t('现货 → 永续合约', 'Spot -> Perp')
        : t('永续合约 → 现货', 'Perp -> Spot');
    const approved = await onRequestConfirm({
      title: t('确认同所内部账户资金划转', 'Confirm Internal Account Wallet Transfer'),
      subject: {
        label: t('划转账户与方向', 'Account & Direction'),
        value: `${accId} · ${dirLabel} · ${amt} ${internalAsset.trim().toUpperCase()}`,
      },
      message: t(
        '同所划转将调整现货与永续保证金池可用余额，请确认不会导致在途永续仓位保证金率过低。是否继续？',
        'Internal transfer reallocates Spot and Perp margin balances. Ensure open perp positions maintain safe margin. Proceed?'
      ),
      confirmLabel: t('确认内部划转', 'Confirm Transfer'),
      danger: internalDir === 'perp_to_spot',
    });
    if (!approved) return;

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
    if (fromEx === toEx) {
      onToast(t('跨所划转源交易所与目标交易所不能相同', 'Source and destination venues must differ'), true);
      return;
    }

    const approved = await onRequestConfirm({
      title: isLiveMode
        ? t('确认实盘零提币策略跨所划转与在途 NAV 保护', 'Confirm Live Cross-Venue Transfer & In-Flight NAV Guard')
        : t('确认跨所资金划转与在途记账', 'Confirm Cross-Venue Transfer Accounting'),
      subject: {
        label: t('跨所路径与金额', 'Route & Amount'),
        value: `${fromEx.toUpperCase()} → ${toEx.toUpperCase()} · ${amt} USDT (${transferChain})`,
      },
      message: isLiveMode
        ? t(
            `当前为 LIVE 零提币密钥模式：服务端绝不持有任何链上提币私钥，需由操作员在交易所冷端/网页人工发起链上提币。本次请求将携带 register_inflight_nav_guard=${String(registerInflightGuard)}。`,
            `LIVE Zero-Withdrawal-Key policy is active: the engine holds no withdrawal keys, so chain withdrawal must be executed manually by an operator. Sending register_inflight_nav_guard=${String(registerInflightGuard)}.`
          )
        : t(
            `确定提交 ${fromEx.toUpperCase()} → ${toEx.toUpperCase()} (${amt} USDT) 跨所划转记录吗？`,
            `Submit ${fromEx.toUpperCase()} -> ${toEx.toUpperCase()} (${amt} USDT) transfer?`
          ),
      consequence: registerInflightGuard
        ? t(
            '勾选在途 NAV 保护后，仅当服务端返回 inflight_nav_registered=true 时在途金额才计入受保护总 NAV，避免提币出账瞬间误触发单日回撤熔断。',
            'Protected NAV continuity applies only after the server confirms inflight_nav_registered=true.'
          )
        : t(
            '未勾选在途 NAV 保护：服务端仅返回推荐公链建议，不会登记在途资产，提币期间账面权益下降可能触发回撤风控！',
            'Without In-Flight NAV guard registration, manual withdrawal will temporarily reduce visible wallet NAV.'
          ),
      confirmLabel: isLiveMode
        ? t('知悉零提币策略并提交', 'Acknowledge & Submit')
        : t('确认提交', 'Confirm'),
      danger: isLiveMode && !registerInflightGuard,
    });
    if (!approved) return;

    setBusy(true);
    try {
      const res = await adminApiFetch<TreasuryTransferResponse>(
        apiConfig,
        '/api/admin/treasury/transfer',
        {
          method: 'POST',
          body: JSON.stringify({
            from_exchange: fromEx,
            to_exchange: toEx,
            asset: 'USDT',
            amount: amt,
            chain: transferChain,
            register_inflight_nav_guard: registerInflightGuard,
          }),
        }
      );
      setLastTransferOutcome(res);

      const outcome = describeTransferOutcome(res, transferChain, t);
      onToast(outcome.toastMessage, outcome.isWarning);
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const settleTransfer = async (transferId: string) => {
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  };

  const reconcileTreasury = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/treasury/reconcile', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('全网金库与钱包净值对账完成', 'Treasury NAV reconciliation completed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const sweepDust = async () => {
    const approved = await onRequestConfirm({
      title: t('确认清扫残余现货碎币尾仓', 'Confirm Spot Dust Sweep'),
      subject: {
        label: t('待扫描碎币项', 'Residual Dust Items'),
        value: `${dustItems.length}`,
      },
      message: t(
        '将对满足交易所最小名义下单金额的残余非稳定币现货尾仓发送市价卖出清扫委托。是否继续？',
        'Market sell orders will sweep residual base-asset dust meeting minimum venue notional filters. Proceed?'
      ),
      confirmLabel: t('确认清扫碎币', 'Sweep Dust'),
      danger: false,
    });
    if (!approved) return;

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/oms/dust/sweep', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已对满足最小名义金额的残余现货尾仓执行清扫回收', 'Sellable spot dust sweep executed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const showVault = tab === 'all' || tab === 'vault';
  const showTransfer = tab === 'all' || tab === 'transfer';
  const showHistory = tab === 'all' || tab === 'history';
  const showPositions = tab === 'all' || tab === 'positions';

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

      <div className="segmented" role="tablist" aria-label={t('金库操作分区', 'Treasury sections')}>
        {tabs.map(([k, labelTxt]) => (
          <button
            key={k}
            id={`adm-treasury-tab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`seg-btn ${tab === k ? 'is-active' : ''}`}
            onClick={() => setTab(k)}
          >
            {labelTxt}
          </button>
        ))}
      </div>

      {lastTransferOutcome ? (
        (() => {
          const outcome = describeTransferOutcome(lastTransferOutcome, transferChain, t);
          return (
            <div
              id="treasury-transfer-outcome-banner"
              className={`alert-banner ${outcome.isWarning ? 'tone-warn' : 'tone-pos'}`}
              role="status"
            >
              <div>
                <strong>{outcome.bannerTitle}</strong>
                <span>{outcome.bannerDetail}</span>
              </div>
            </div>
          );
        })()
      ) : null}

      {showVault || showTransfer ? (
        <div className={showVault && showTransfer ? 'grid-2' : undefined}>
          {showVault ? (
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
          ) : null}

          {showTransfer ? (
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
          ) : null}
        </div>
      ) : null}

      {showTransfer || showPositions ? (
        <div className={showTransfer && showPositions ? 'grid-2' : undefined}>
          {showTransfer ? (
            <form className="panel" onSubmit={recordInFlightTransfer}>
              <div className="panel-header">
                <h3 className="panel-title">{t('跨所在途资金记账与零提币策略路由', 'Cross-Venue Transfer & In-Flight NAV Guard')}</h3>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn-xs" disabled={busy} onClick={reconcileTreasury}>
                    {t('金库对账', 'Reconcile')}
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
                  <label>{t('目标公链', 'Chain')}</label>
                  <select value={transferChain} onChange={(e) => setTransferChain(e.target.value)}>
                    {SUPPORTED_CHAINS.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>{t('划转金额 (USDT)', 'Transfer USDT')}</label>
                  <input
                    className="mono"
                    type="number"
                    value={transferAmt}
                    onChange={(e) => setTransferAmt(e.target.value)}
                  />
                </div>
              </div>
              <div className="panel-body" style={{ paddingTop: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-footnote)' }}>
                  <input
                    id="chk-register-inflight-nav-guard"
                    type="checkbox"
                    checked={registerInflightGuard}
                    onChange={(e) => setRegisterInflightGuard(e.target.checked)}
                  />
                  <span>
                    {t(
                      '同步登记跨所在途 NAV 保护（register_inflight_nav_guard，防止冷端人工提币在途期间误触发净值回撤熔断）',
                      'Register In-Flight NAV Guard (prevents false drawdown breaker trips during manual withdrawal)'
                    )}
                  </span>
                </label>
                <div>
                  <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
                    {t('登记人工提币在途单', 'Record In-Flight')}
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {showPositions ? (
            <div className="panel">
              <div className="panel-header">
                <h3 className="panel-title">{t('当前残余碎币尾仓清单', 'Residual Spot Dust Inventory')}</h3>
                <button
                  type="button"
                  className="btn btn-xs btn-tinted"
                  disabled={busy}
                  onClick={sweepDust}
                >
                  {t('清扫碎币尾仓', 'Sweep Dust')} ({dustItems.length})
                </button>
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
                            {fmtUsd(d.estimated_usd, 4)}{' '}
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
          ) : null}
        </div>
      ) : null}

      {showHistory && (tab === 'history' || inFlightTransfers.length > 0) ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('在途跨所划转台账', 'In-Flight Transfer Ledger')}</h3>
            <button type="button" className="btn btn-xs" disabled={busy} onClick={reconcileTreasury}>
              {t('核对在途与钱包账本', 'Reconcile NAV')}
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('单号 / 时间', 'ID / Initiated')}</th>
                  <th>{t('路径', 'Route')}</th>
                  <th>{t('金额', 'Amount')}</th>
                  <th>{t('状态 / 操作', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {inFlightTransfers.length > 0 ? (
                  inFlightTransfers.map((tr) => (
                    <tr key={tr.transfer_id}>
                      <td className="mono muted">
                        <div>{tr.transfer_id}</div>
                        <div>{fmtDateTime(tr.initiated_at_ms)}</div>
                      </td>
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
                            disabled={busy}
                            onClick={() => settleTransfer(tr.transfer_id)}
                          >
                            {t('确认已到账', 'Mark Settled')}
                          </button>
                        ) : (
                          <span className="tag tag-positive">{tr.status}</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('当前无跨所在途划转记录', 'No active in-flight cross-venue transfers')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
