/**
 * K 线信号策略实盘部署、参数编辑与 TradingView Pine Script v5 源码弹窗。
 * 供「策略列表」、「策略详情」、「历史回测（6 关筛选）」与「部署向导与模板」统一复用。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../ConfirmDialog';
import type { InstanceLifecycleStage, StrategyInstance } from '../../types/domain';

export interface KlineEligibleAccountView {
  account_id: string;
  label: string;
  exchange: string;
  environment: string;
  enabled: boolean;
  has_credentials: boolean;
  withdraw_permission_warning: boolean;
  perp_taker_bps: string;
  eligible: boolean;
  ineligible_reason?: string | null;
}

export interface KlineDeployTarget {
  strategy_id: string;
  title_zh: string;
  family: string;
  symbols: string[];
  timeframe: string;
  param_summary_zh: string;
  candidate: Record<string, unknown>;
}

export function fmtKlineTf(tf: string): string {
  const low = tf.toLowerCase();
  if (low === 'h1') return '1h';
  if (low === 'h4') return '4h';
  if (low === 'm15') return '15m';
  return tf;
}

export function KlineLiveDeployModal({
  target,
  editingInstance,
  initialStage,
  apiConfig,
  onToast,
  onRequestConfirm,
  onDone,
  onClose,
}: {
  target: KlineDeployTarget | null;
  editingInstance?: StrategyInstance | null;
  initialStage?: InstanceLifecycleStage;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onDone: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const isEditExisting = Boolean(editingInstance && !target);
  const kp = editingInstance?.kline_profile;

  const [eligibleAccounts, setEligibleAccounts] = useState<KlineEligibleAccountView[]>([]);
  const [accountId, setAccountId] = useState('');
  const [capital, setCapital] = useState('100');
  const [cbPct, setCbPct] = useState('15');
  const [customName, setCustomName] = useState('');
  const [stage, setStage] = useState<InstanceLifecycleStage>('canary_live');
  const [enableNow, setEnableNow] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target && !editingInstance) return;
    if (isEditExisting && editingInstance && kp) {
      setCustomName(editingInstance.name);
      setCapital(String(editingInstance.allocated_capital_usd || '100'));
      setCbPct(String(kp.max_drawdown_circuit_breaker_pct || '15'));
      setStage(editingInstance.stage);
      setEnableNow(editingInstance.enabled);
      return;
    }
    setCustomName('');
    const nextStage =
      initialStage === 'production_live' ? 'production_live' : 'canary_live';
    setStage(nextStage);
    setCapital(nextStage === 'production_live' ? '500' : '100');
    setCbPct('15');
    setEnableNow(true);
    let active = true;
    void (async () => {
      try {
        const res = await adminApiFetch<{ eligible_accounts?: KlineEligibleAccountView[] }>(
          apiConfig,
          '/api/admin/kline-lab/overview'
        );
        if (!active) return;
        const list = res.eligible_accounts ?? [];
        setEligibleAccounts(list);
        const firstOk = list.find((a) => a.eligible);
        setAccountId(firstOk?.account_id ?? '');
      } catch (err) {
        if (active) onToast(err instanceof Error ? err.message : String(err), true);
      }
    })();
    return () => {
      active = false;
    };
  }, [apiConfig, editingInstance, initialStage, isEditExisting, kp, onToast, target]);

  if (!target && !editingInstance) return null;

  const handleSubmit = async () => {
    const capNum = Number(capital);
    const cbNum = Number(cbPct);
    if (!Number.isFinite(capNum) || capNum < 10) {
      onToast(t('分配本金至少为 10 USDT', 'Capital must be at least 10 USDT'), true);
      return;
    }
    if (!Number.isFinite(cbNum) || cbNum < 1 || cbNum > 80) {
      onToast(t('回撤熔断线必须在 1%–80% 之间', 'Drawdown breaker must be 1%–80%'), true);
      return;
    }

    if (isEditExisting && editingInstance) {
      setBusy(true);
      try {
        const { kline_profile: _ignoredProfile, ...instPayload } = editingInstance;
        await adminApiFetch(apiConfig, '/api/admin/instances?mode=edit', {
          method: 'PUT',
          body: JSON.stringify({
            ...instPayload,
            name: customName.trim() || editingInstance.name,
            stage,
            enabled: enableNow,
            allocated_capital_usd: String(capNum),
            max_drawdown_demotion_pct: String(cbNum),
            expected_version: editingInstance.version ?? 1,
          }),
        });
        onToast(t(`已更新策略：${customName.trim() || editingInstance.name}`, 'Updated strategy'));
        onDone();
        onClose();
      } catch (err) {
        onToast(err instanceof Error ? err.message : String(err), true);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!target) return;
    if (!accountId) {
      onToast(t('请先选择一个可用实盘账户', 'Please select an eligible account'), true);
      return;
    }
    const acc = eligibleAccounts.find((a) => a.account_id === accountId);
    if (onRequestConfirm) {
      const ok = await onRequestConfirm({
        title: t('确认部署 K 线信号策略到实盘', 'Confirm Live Kline Deployment'),
        subject: {
          label: t('策略与账户', 'Strategy & Account'),
          value: `${target.strategy_id} → ${acc?.label ?? accountId} (${capNum} USDT)`,
        },
        message: t(
          `将把 ${target.symbols.join('/')} (${fmtKlineTf(target.timeframe)}) 部署至真实永续账户，分配本金 ${capNum} USDT，回撤达 ${cbNum}% 自动市价 reduceOnly 强平熔断。`,
          `Deploy ${target.symbols.join('/')} (${fmtKlineTf(target.timeframe)}) to live account with ${capNum} USDT capital and ${cbNum}% breaker.`
        ),
        consequence: t(
          '新上线策略仅锚定最新已闭合 K 线，从下一根新 K 线收盘开始发单。',
          'Anchored to latest closed bar; real orders begin on the next closed bar.'
        ),
        confirmLabel: t('确认部署到实盘', 'Confirm Deploy Live'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/live/deploy', {
        method: 'POST',
        body: JSON.stringify({
          candidate: target.candidate,
          account_id: accountId,
          allocated_capital_usd: String(capNum),
          max_drawdown_circuit_breaker_pct: String(cbNum),
          enabled: enableNow,
        }),
      });
      onToast(t(`已部署实盘策略：${target.strategy_id}`, `Deployed live: ${target.strategy_id}`));
      onDone();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title">
              {isEditExisting
                ? t('编辑 K 线信号策略参数', 'Edit Kline Strategy Settings')
                : t('部署 K 线信号策略到实盘', 'Deploy Strategy to Live')}
            </h3>
            <div className="muted mono" style={{ fontSize: 12 }}>
              {isEditExisting && editingInstance && kp
                ? `${editingInstance.instance_id} · ${editingInstance.symbols.join('/')} · ${fmtKlineTf(kp.timeframe)}`
                : target
                  ? `${target.strategy_id} · ${target.symbols.join('/')} · ${fmtKlineTf(target.timeframe)}`
                  : ''}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, padding: 10, borderRadius: 8, background: 'var(--bg-2)' }}>
            {isEditExisting ? kp?.param_summary_zh : target?.param_summary_zh}
          </div>

          {isEditExisting ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('策略显示名称', 'Display Name')}</span>
              <input value={customName} onChange={(e) => setCustomName(e.target.value)} />
            </label>
          ) : (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('绑定实盘交易所账户（永续合约）', 'Exchange Account (Perp)')}</span>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                aria-label="实盘账户"
              >
                <option value="">{t('请选择可用账户...', 'Select an account...')}</option>
                {eligibleAccounts.map((acc) => (
                  <option key={acc.account_id} value={acc.account_id} disabled={!acc.eligible}>
                    {acc.label} ({acc.account_id} · {acc.exchange.toUpperCase()})
                    {!acc.eligible && acc.ineligible_reason ? ` — ${acc.ineligible_reason}` : ''}
                  </option>
                ))}
              </select>
              {eligibleAccounts.filter((a) => a.eligible).length === 0 && (
                <span className="neg" style={{ fontSize: 12 }}>
                  {t(
                    '暂无可用账户：请先前往「交易所与币对 → 交易所账户与密钥」添加并启用无提现权限的 API 密钥（支持 Binance / Hyperliquid / OKX / Bybit）。',
                    'No eligible accounts configured.'
                  )}
                </span>
              )}
            </label>
          )}

          {(!isEditExisting || kp?.execution_mode === 'live') && (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('运行阶段', 'Stage')}</span>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as InstanceLifecycleStage)}
              >
                <option value="canary_live">{t('小额验证 (canary_live)', 'Canary Live')}</option>
                <option value="production_live">{t('正式实盘 (production_live)', 'Production Live')}</option>
              </select>
            </label>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('分配实盘本金 (USDT)', 'Allocated Capital (USDT)')}</span>
              <input
                className="mono"
                type="number"
                min={20}
                step={10}
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('最大回撤硬熔断 (%)', 'Max Drawdown Breaker (%)')}</span>
              <input
                className="mono"
                type="number"
                min={1}
                max={80}
                step={1}
                value={cbPct}
                onChange={(e) => setCbPct(e.target.value)}
              />
            </label>
          </div>

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={enableNow}
              onChange={(e) => setEnableNow(e.target.checked)}
            />
            <span>
              {isEditExisting
                ? t('保持策略启用运行', 'Keep strategy enabled')
                : t('部署后立即启用（锚定最新已闭合 K 线，下一根新 K 线开始真实下单）', 'Enable immediately on next closed bar')}
            </span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || (!isEditExisting && !accountId)}
              onClick={() => void handleSubmit()}
            >
              {busy
                ? t('提交中...', 'Saving...')
                : isEditExisting
                  ? t('保存参数', 'Save Settings')
                  : t('确认部署到实盘', 'Confirm Deploy Live')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * TradingView Pine Script v5 源码查看与一键复制弹窗。
 */
export function KlinePineScriptModal({
  strategyId,
  apiConfig,
  onToast,
  onClose,
}: {
  strategyId: string | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [data, setData] = useState<{ title: string; summary: string; code: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!strategyId) return;
    let active = true;
    setLoading(true);
    setData(null);
    void (async () => {
      try {
        const res = await adminApiFetch<{
          title_zh?: string;
          param_summary_zh?: string;
          pine_script?: string;
        }>(apiConfig, `/api/admin/kline-lab/pinescript/${encodeURIComponent(strategyId)}`);
        if (!active) return;
        setData({
          title: res.title_zh ?? strategyId,
          summary: res.param_summary_zh ?? '',
          code: res.pine_script ?? '// Pine Script unavailable',
        });
      } catch (err) {
        if (active) onToast(err instanceof Error ? err.message : String(err), true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [apiConfig, onToast, strategyId]);

  if (!strategyId) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title mono">{strategyId}</h3>
            <div className="muted" style={{ fontSize: 12 }}>
              {data ? `${data.title} · ${data.summary}` : t('加载中...', 'Loading...')}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>TradingView Pine Script v5</strong>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!data}
              onClick={() => {
                if (!data) return;
                void navigator.clipboard?.writeText(data.code);
                onToast(t('已复制 Pine Script 到剪贴板', 'Copied Pine Script'));
              }}
            >
              {t('复制脚本', 'Copy Script')}
            </button>
          </div>
          <pre
            className="mono"
            style={{
              background: 'var(--bg-2)',
              padding: 12,
              borderRadius: 8,
              overflow: 'auto',
              maxHeight: 360,
              fontSize: 12,
            }}
          >
            {loading ? t('正在生成同源 Pine Script v5...', 'Generating Pine Script v5...') : data?.code ?? ''}
          </pre>
        </div>
      </div>
    </div>
  );
}
