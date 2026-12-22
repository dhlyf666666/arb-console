/**
 * K 线模拟试跑策略参数编辑弹窗与 TradingView Pine Script v5 源码查看弹窗。
 * 实盘部署路径已物理移除；所有实盘准入统一收敛至 T0/T3/T4 校准验证管线。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ExchangeAccount, InstanceLifecycleStage, StrategyInstance } from '../../types/domain';

export function fmtKlineTf(tf: string): string {
  const low = tf.toLowerCase();
  if (low === 'h1') return '1h';
  if (low === 'h4') return '4h';
  if (low === 'm15') return '15m';
  return tf;
}

export function KlineTrialEditModal({
  editingInstance,
  apiConfig,
  onToast,
  onDone,
  onClose,
}: {
  editingInstance: StrategyInstance | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const kp = editingInstance?.kline_profile;

  const [capital, setCapital] = useState('100');
  const [cbPct, setCbPct] = useState('15');
  const [customName, setCustomName] = useState('');
  const [enableNow, setEnableNow] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editingInstance || !kp) return;
    setCustomName(editingInstance.name);
    setCapital(String(editingInstance.allocated_capital_usd || '100'));
    setCbPct(String(kp.max_drawdown_circuit_breaker_pct || '15'));
    setEnableNow(editingInstance.enabled);
  }, [editingInstance, kp]);

  if (!editingInstance || !kp) return null;

  const handleSubmit = async () => {
    const capNum = Number(capital);
    const cbNum = Number(cbPct);
    if (!Number.isFinite(capNum) || capNum < 10) {
      onToast(t('模拟本金至少为 10 USDT', 'Capital must be at least 10 USDT'), true);
      return;
    }
    if (!Number.isFinite(cbNum) || cbNum < 1 || cbNum > 80) {
      onToast(t('回撤熔断线必须在 1%–80% 之间', 'Drawdown breaker must be 1%–80%'), true);
      return;
    }

    setBusy(true);
    try {
      const { kline_profile: _ignoredProfile, ...instPayload } = editingInstance;
      await adminApiFetch(apiConfig, '/api/admin/instances?mode=edit', {
        method: 'PUT',
        body: JSON.stringify({
          ...instPayload,
          name: customName.trim() || editingInstance.name,
          stage: editingInstance.stage,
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
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title">
              {t('编辑 K 线信号策略参数', 'Edit Kline Strategy Settings')}
            </h3>
            <div className="muted mono" style={{ fontSize: 12 }}>
              {`${editingInstance.instance_id} · ${editingInstance.symbols.join('/')} · ${fmtKlineTf(kp.timeframe)}`}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, padding: 10, borderRadius: 8, background: 'var(--bg-2)' }}>
            {kp.param_summary_zh}
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>{t('策略显示名称', 'Display Name')}</span>
            <input value={customName} onChange={(e) => setCustomName(e.target.value)} />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('模拟账本本金 (USDT)', 'Paper Capital (USDT)')}</span>
              <input
                className="mono"
                type="number"
                min={10}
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
            <span>{t('保持模拟试跑启用运行', 'Keep paper trial enabled')}</span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void handleSubmit()}
            >
              {busy ? t('提交中...', 'Saving...') : t('保存参数', 'Save Settings')}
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

/**
 * K 线信号策略升级为符合主 OMS 风控规范实盘实例（`CanaryLive` / `ProductionLive`）弹窗。
 * 遵循 Apple HIG 留白、对比度与单次明确任务原则。
 */
export function KlinePromoteLiveModal({
  sourceInstance,
  accounts,
  allInstances,
  apiConfig,
  onToast,
  onDone,
  onClose,
}: {
  sourceInstance: StrategyInstance | null;
  accounts: ExchangeAccount[];
  allInstances: StrategyInstance[];
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const kp = sourceInstance?.kline_profile;
  const sourceStrategyId =
    kp?.execution_mode === 'oms_live'
      ? kp.source_paper_strategy_id ?? sourceInstance?.instance_id ?? ''
      : sourceInstance?.instance_id ?? '';
  const symbol = sourceInstance?.symbols?.[0] ?? '';
  const isSixGate = kp?.gate_tier === 'passed_6_gates' || kp?.gate_tier === 'preliminary_tier_a';
  const existingLiveId =
    kp?.execution_mode === 'oms_live' ? sourceInstance?.instance_id : kp?.promoted_live_instance_id;
  const existingLive = existingLiveId
    ? allInstances.find((i) => i.instance_id === existingLiveId)
    : undefined;
  const canPromoteProd =
    isSixGate &&
    existingLive?.stage === 'canary_live' &&
    (existingLive.trades_count ?? 0) >= 1 &&
    !existingLive.loss_guard_tripped;

  const eligibleAccounts = accounts.filter(
    (acc) =>
      kp &&
      acc.exchange === kp.venue &&
      acc.enabled &&
      acc.environment !== 'local_paper' &&
      !acc.withdraw_permission_warning,
  );

  const [stage, setStage] = useState<InstanceLifecycleStage>('canary_live');
  const [accountId, setAccountId] = useState('');
  const [capital, setCapital] = useState('100');
  const [orderNotional, setOrderNotional] = useState('50');
  const [maxLoss, setMaxLoss] = useState('15');
  const [leverage, setLeverage] = useState('1');
  const [keepPaperRunning, setKeepPaperRunning] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!sourceInstance || !kp) return;
    setStage('canary_live');
    const firstAcc =
      existingLive?.account_ids?.[0] ??
      eligibleAccounts[0]?.account_id ??
      '';
    setAccountId(firstAcc);
    setCapital(String(existingLive?.allocated_capital_usd ?? sourceInstance.allocated_capital_usd ?? '100'));
    setOrderNotional(
      String(
        existingLive?.order_notional_usd ??
          Math.min(Number(sourceInstance.order_notional_usd || 50), 250),
      ),
    );
    setMaxLoss(String(existingLive?.max_loss_usd || 15));
    setLeverage(String(existingLive?.target_leverage && Number(existingLive.target_leverage) >= 1 ? existingLive.target_leverage : 1));
    setKeepPaperRunning(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceInstance?.instance_id, kp?.execution_mode]);

  if (!sourceInstance || !kp) return null;

  const conflictedAccounts = new Set<string>();
  for (const inst of allInstances) {
    if (inst.instance_id === existingLive?.instance_id) continue;
    const isActiveLive =
      inst.enabled && (inst.stage === 'canary_live' || inst.stage === 'production_live');
    if (!isActiveLive) continue;
    if (inst.symbols.some((s) => s.toUpperCase() === symbol.toUpperCase())) {
      for (const aid of inst.account_ids ?? []) {
        conflictedAccounts.add(aid);
      }
    }
  }

  const handleSubmit = async () => {
    const capNum = Number(capital);
    const ordNum = Number(orderNotional);
    const lossNum = Number(maxLoss);
    const levNum = Number(leverage);
    if (!accountId) {
      onToast(t('请先选择可用的实盘交易所账户', 'Select an eligible live account'), true);
      return;
    }
    if (conflictedAccounts.has(accountId)) {
      onToast(
        t(
          `账户 ${accountId} 的 ${symbol} 已被其他活跃实盘策略占用，请选择其他账户或先停用冲突策略`,
          `Account ${accountId} already has an active live strategy on ${symbol}`,
        ),
        true,
      );
      return;
    }
    if (!Number.isFinite(capNum) || capNum < 10 || !Number.isFinite(ordNum) || ordNum < 10) {
      onToast(t('实盘本金与单笔金额均不得低于 10 USDT', 'Capital and order size must be >= 10 USDT'), true);
      return;
    }
    if (stage === 'canary_live' && ordNum > 250) {
      onToast(t('金丝雀小额实盘阶段单笔金额上限为 $250', 'CanaryLive max order size is $250'), true);
      return;
    }
    if (ordNum > capNum) {
      onToast(t('单笔金额不能大于分配本金', 'Order notional cannot exceed allocated capital'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/kline-lab/promote-live', {
        method: 'POST',
        body: JSON.stringify({
          source_strategy_id: sourceStrategyId,
          account_id: accountId,
          stage,
          allocated_capital_usd: String(capNum),
          order_notional_usd: String(ordNum),
          max_loss_usd: Number.isFinite(lossNum) && lossNum > 0 ? String(lossNum) : undefined,
          target_leverage: String(Math.min(3, Math.max(1, Number.isFinite(levNum) ? levNum : 1))),
          keep_paper_running: keepPaperRunning,
        }),
      });
      onToast(
        t(
          stage === 'production_live'
            ? `已将 ${sourceStrategyId} 晋升为正式实盘（主 OMS 托管）`
            : `已将 ${sourceStrategyId} 升级为小额实盘验证（CanaryLive，主 OMS 托管）`,
          `Promoted ${sourceStrategyId} to ${stage}`,
        ),
      );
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
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title">
              {t('升级 K 线策略至实盘（主 OMS 风控托管）', 'Promote Kline Strategy to Live (Main OMS)')}
            </h3>
            <div className="muted mono" style={{ fontSize: 12 }}>
              {`${sourceStrategyId} · ${symbol} · ${fmtKlineTf(kp.timeframe)} · ${kp.venue.toUpperCase()}`}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={`tag ${isSixGate ? 'tag-positive' : 'tag-cyan'}`}>
              {isSixGate ? t('6 关全过', '6/6 Gates') : t('过前 5 关', '5/6 Gates')}
            </span>
            <span className="muted" style={{ fontSize: 12 }}>
              {t(
                '实盘下单由 arb-worker 经 RiskEngine 预扣、redb 崩溃恢复 WAL、实时 BBO 止损护盾与 Reconciler 对账托管执行；不追单历史在途模拟仓位。',
                'Live execution runs in arb-worker via RiskEngine, redb WAL, live BBO stop-loss barriers, and Reconciler.',
              )}
            </span>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>{t('目标实盘阶段', 'Target Stage')}</span>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as InstanceLifecycleStage)}
            >
              <option value="canary_live">
                {t('小额金丝雀实盘 (CanaryLive · 单笔 ≤ $250)', 'Canary Live (<= $250/order)')}
              </option>
              <option value="production_live" disabled={!canPromoteProd}>
                {canPromoteProd
                  ? t('正式全额实盘 (ProductionLive)', 'Production Live')
                  : t('正式全额实盘 (需 6 关全过且金丝雀已成交 ≥ 1 笔)', 'Production Live (Requires 6/6 & Canary fill)')}
              </option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>{t(`绑定 ${kp.venue.toUpperCase()} 实盘账户（零提币权限）`, `Bind ${kp.venue.toUpperCase()} Live Account`)}</span>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {eligibleAccounts.length === 0 ? (
                <option value="">{t('暂无可用非模拟账户', 'No eligible live accounts')}</option>
              ) : (
                eligibleAccounts.map((acc) => {
                  const busySym = conflictedAccounts.has(acc.account_id);
                  return (
                    <option key={acc.account_id} value={acc.account_id}>
                      {`${acc.label || acc.account_id} (${acc.account_id})${busySym ? ' [同币对已占用]' : ''}`}
                    </option>
                  );
                })
              )}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('实盘分配本金 (USDT)', 'Allocated Capital (USDT)')}</span>
              <input
                className="mono"
                type="number"
                min={10}
                step={10}
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>
                {stage === 'canary_live'
                  ? t('单笔基准金额 (USDT, ≤ 250)', 'Order Size (USDT, <= 250)')
                  : t('单笔基准金额 (USDT)', 'Order Size (USDT)')}
              </span>
              <input
                className="mono"
                type="number"
                min={10}
                max={stage === 'canary_live' ? 250 : undefined}
                step={10}
                value={orderNotional}
                onChange={(e) => setOrderNotional(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('单策略硬止损亏损额 (USDT)', 'Max Loss Stop (USDT)')}</span>
              <input
                className="mono"
                type="number"
                min={1}
                step={1}
                value={maxLoss}
                onChange={(e) => setMaxLoss(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('目标杠杆 (1x–3x)', 'Target Leverage (1x-3x)')}</span>
              <input
                className="mono"
                type="number"
                min={1}
                max={3}
                step={1}
                value={leverage}
                onChange={(e) => setLeverage(e.target.value)}
              />
            </label>
          </div>

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={keepPaperRunning}
              onChange={(e) => setKeepPaperRunning(e.target.checked)}
            />
            <span>{t('保留原模拟试跑并行对照（推荐，互不污染盈亏）', 'Keep paper trial running in parallel')}</span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !accountId || conflictedAccounts.has(accountId)}
              onClick={() => void handleSubmit()}
            >
              {busy
                ? t('签封并下发中...', 'Promoting...')
                : t('确认升级实盘', 'Promote to Live')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
