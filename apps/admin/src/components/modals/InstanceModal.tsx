import React, { useEffect, useState } from 'react';
import {
  ALL_STRATEGY_ARCHETYPES,
  getArchetypeLabel,
  getDepthLabel,
  getStageLabel,
  parseStrictFiniteNumber,
  STRATEGY_DEPLOY_SPECS,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../ConfirmDialog';
import type {
  DepthTier,
  ExchangeAccount,
  InstanceLifecycleStage,
  LossProtectionAction,
  StrategyArchetype,
  StrategyInstance,
} from '../../types/domain';

export interface InstanceModalProps {
  open: boolean;
  editingInstance: StrategyInstance | null;
  accounts: readonly ExchangeAccount[];
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}

const STAGES: readonly InstanceLifecycleStage[] = [
  'shadow_paper',
  'canary_live',
  'production_live',
  'backtest',
];
const DEPTHS: readonly DepthTier[] = ['bbo', 'l2_top5', 'l2_top20', 'l2_incremental50'];

/**
 * 18 大套利与量化策略实例新增与 CAS 乐观锁参数调整弹窗（`#modal-instance`）。
 */
export function InstanceModal({
  open,
  editingInstance,
  accounts,
  apiConfig,
  onToast,
  onSaved,
  onClose,
  onRequestConfirm,
}: InstanceModalProps): React.ReactElement | null {
  const { isEn, t } = useI18n();
  const [instanceId, setInstanceId] = useState('');
  const [name, setName] = useState('');
  const [archetype, setArchetype] = useState<StrategyArchetype>('lead_lag_maker_basis_mr');
  const [stage, setStage] = useState<InstanceLifecycleStage>('shadow_paper');
  const [depthTier, setDepthTier] = useState<DepthTier>('l2_top5');
  const [allocatedUsd, setAllocatedUsd] = useState('1000');
  const [orderNotionalUsd, setOrderNotionalUsd] = useState('50');
  const [minSpreadBps, setMinSpreadBps] = useState('6.5');
  const [targetLeverage, setTargetLeverage] = useState('3');
  const [maxLossUsd, setMaxLossUsd] = useState('25');
  const [lossAction, setLossAction] = useState<LossProtectionAction>('stop_and_unwind');
  const [symbolsText, setSymbolsText] = useState('BTC/USDT, ETH/USDT, SOL/USDT');
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [primaryAccountId, setPrimaryAccountId] = useState('');
  const [enabled, setEnabled] = useState(true);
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

  // 仅在弹窗打开或切换目标实例时初始化，杜绝 1s WS 帧刷新覆盖操作员正在编辑的草稿
  useEffect(() => {
    if (!open) return;
    if (editingInstance) {
      setInstanceId(editingInstance.instance_id);
      setName(editingInstance.name);
      setArchetype(editingInstance.archetype);
      setStage(editingInstance.stage);
      setDepthTier(editingInstance.depth_tier || 'l2_top5');
      setAllocatedUsd(String(editingInstance.allocated_capital_usd));
      setOrderNotionalUsd(String(editingInstance.order_notional_usd));
      setMinSpreadBps(String(editingInstance.min_net_spread_bps));
      setTargetLeverage(String(editingInstance.target_leverage ?? 3));
      setMaxLossUsd(String(editingInstance.max_loss_usd ?? 25));
      setLossAction(editingInstance.loss_protection_action ?? 'stop_and_unwind');
      setSymbolsText((editingInstance.symbols ?? []).join(', '));
      setAccountIds([...(editingInstance.account_ids ?? [])]);
      setPrimaryAccountId(editingInstance.primary_account_id || '');
      setEnabled(editingInstance.enabled);
    } else {
      setInstanceId(`inst-${Date.now().toString(36)}`);
      setName('');
      setArchetype('lead_lag_maker_basis_mr');
      setStage('shadow_paper');
      setDepthTier('l2_top5');
      setAllocatedUsd('1000');
      setOrderNotionalUsd('50');
      setMinSpreadBps('6.5');
      setTargetLeverage('3');
      setMaxLossUsd('25');
      setLossAction('stop_and_unwind');
      setSymbolsText('BTC/USDT, ETH/USDT, SOL/USDT');
      setAccountIds(accounts.map((a) => a.account_id));
      setPrimaryAccountId(accounts[0]?.account_id || '');
      setEnabled(true);
    }
  }, [open, editingInstance?.instance_id]);

  if (!open) return null;

  const spec = STRATEGY_DEPLOY_SPECS[archetype];
  const isEdit = Boolean(editingInstance);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const alloc = parseStrictFiniteNumber(allocatedUsd);
    const notional = parseStrictFiniteNumber(orderNotionalUsd);
    const spread = parseStrictFiniteNumber(minSpreadBps);
    const lev = parseStrictFiniteNumber(targetLeverage);
    const maxLoss = parseStrictFiniteNumber(maxLossUsd);
    const symbols = symbolsText
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    if (
      alloc === null ||
      alloc <= 0 ||
      notional === null ||
      notional <= 0 ||
      spread === null ||
      lev === null ||
      lev < 1 ||
      maxLoss === null ||
      maxLoss < 0
    ) {
      onToast(t('请填写有效的资金配额、下单金额、净差价与杠杆数值', 'Please enter valid positive capital, order notional, spread, and leverage'), true);
      return;
    }
    if (symbols.length === 0) {
      onToast(t('请至少配置一个交易币对', 'At least one trading symbol is required'), true);
      return;
    }

    const promotingToLive =
      (stage === 'canary_live' || stage === 'production_live') &&
      (!isEdit || editingInstance?.stage !== stage);
    if (promotingToLive && onRequestConfirm) {
      const isProd = stage === 'production_live';
      const ok = await onRequestConfirm({
        title: isProd
          ? t('确认晋升至全额实盘 (production_live)', 'Confirm Promotion to Production Live')
          : t('确认切换至金丝雀小额实盘 (canary_live)', 'Confirm Switching to Canary Live'),
        subject: {
          label: t('策略实例', 'Strategy Instance'),
          value: `${name.trim() || getArchetypeLabel(archetype, isEn)} (${instanceId.trim()})`,
        },
        message: t(
          `该实例将以 $${alloc} 资金上限（单笔 $${notional}）在真实交易所账户执行实盘发单。确定切换到 ${stage} 吗？`,
          `This strategy will execute real exchange orders up to $${alloc} capital cap ($${notional}/order). Switch to ${stage}?`
        ),
        consequence: isProd
          ? t(
              '若未完成金丝雀实盘 (canary_live) 验证直接切入全额实盘，可能产生真实滑点与手续费敞口。',
              'Skipping canary_live validation exposes full allocated capital to live market execution and fees.'
            )
          : t(
              '切换至实盘阶段后，请确保授权账户具备零提币权限且止损红线已核验。',
              'Ensure authorized accounts use zero-withdrawal keys and loss guards are verified.'
            ),
        confirmLabel: isProd
          ? t('确认切入全额实盘', 'Promote to Production Live')
          : t('确认切入金丝雀实盘', 'Switch to Canary Live'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusy(true);
    try {
      const mode = isEdit ? 'edit' : 'create';
      const primary = primaryAccountId || null;
      const targetAccounts = primary
        ? accountIds.filter((id) => id !== primary)
        : accountIds;

      await adminApiFetch(
        apiConfig,
        `/api/admin/instances?mode=${encodeURIComponent(mode)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            instance_id: instanceId.trim(),
            name: name.trim() || getArchetypeLabel(archetype, isEn),
            archetype,
            stage,
            enabled,
            pause_new_orders: editingInstance?.pause_new_orders ?? false,
            depth_tier: depthTier,
            allocated_capital_usd: alloc,
            order_notional_usd: notional,
            min_net_spread_bps: spread,
            maker_timeout_ms: editingInstance?.maker_timeout_ms ?? 1500,
            twap_slice_usd: editingInstance?.twap_slice_usd ?? notional,
            max_breakeven_days: editingInstance?.max_breakeven_days ?? 3,
            daily_fee_budget_usd: editingInstance?.daily_fee_budget_usd ?? 25,
            target_leverage: lev,
            max_loss_usd: maxLoss,
            loss_protection_action: lossAction,
            symbols,
            account_ids: accountIds,
            primary_account_id: primary,
            target_account_ids: targetAccounts,
            expected_version: isEdit ? (editingInstance?.version ?? 1) : 0,
          }),
        }
      );
      onToast(t('策略实例已保存', 'Strategy instance saved'));
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="modal-instance" className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="instance-title">
      <form className="modal-card" style={{ maxWidth: 760 }} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 id="instance-title" className="modal-title">
            {isEdit
              ? t(`编辑策略实例 · ${editingInstance?.name}`, `Edit Strategy · ${editingInstance?.name}`)
              : t('创建套利 / 量化策略实例', 'Create Strategy Instance')}
          </h2>
          <button type="button" className="btn btn-xs" aria-label={t('关闭', 'Close')} onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="panel model-hint">
          <div className="panel-body" style={{ padding: 12, fontSize: 'var(--text-caption-1)' }}>
            <div>
              <strong>{t('适用场景：', 'Best-Fit: ')}</strong>
              {isEn ? spec.bestFitEn : spec.bestFitZh}
            </div>
            <div style={{ marginTop: 4 }}>
              <strong>{t('不适用提示：', 'Avoid When: ')}</strong>
              {isEn ? spec.avoidWhenEn : spec.avoidWhenZh}
            </div>
          </div>
        </div>

        <div className="form-grid">
          <h3>{t('基本信息', 'Strategy')}</h3>
          <div className="field">
            <label htmlFor="instance-name">{t('策略名称', 'Instance Name')}</label>
            <input id="instance-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={getArchetypeLabel(archetype, isEn)}
            />
          </div>

          <div className="field">
            <label htmlFor="instance-archetype">{t('策略原型 (18 大模型)', 'Strategy Archetype')}</label>
            <select id="instance-archetype"
              value={archetype}
              onChange={(e) => setArchetype(e.target.value as StrategyArchetype)}
            >
              {ALL_STRATEGY_ARCHETYPES.map((arch) => (
                <option key={arch} value={arch}>
                  {getArchetypeLabel(arch, isEn)}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="instance-stage">{t('生命周期阶段', 'Lifecycle Stage')}</label>
            <select id="instance-stage"
              value={stage}
              onChange={(e) => setStage(e.target.value as InstanceLifecycleStage)}
            >
              {STAGES.map((st) => (
                <option key={st} value={st}>
                  {getStageLabel(st, isEn)}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="instance-depth-tier">{t('盘口订阅深度', 'Orderbook Depth Tier')}</label>
            <select id="instance-depth-tier"
              value={depthTier}
              onChange={(e) => setDepthTier(e.target.value as DepthTier)}
            >
              {DEPTHS.map((d) => (
                <option key={d} value={d}>
                  {getDepthLabel(d, isEn)}
                </option>
              ))}
            </select>
          </div>

          <h3>{t('下单与资金', 'Orders & Capital')}</h3>
          <div className="field">
            <label htmlFor="instance-allocated-usd">{t('分配总资金上限 (USD)', 'Allocated Capital (USD)')}</label>
            <input id="instance-allocated-usd"
              className="mono"
              type="number"
              min={10}
              step="10"
              value={allocatedUsd}
              onChange={(e) => setAllocatedUsd(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="instance-order-notional-usd">{t('单笔下单名义金额 (USD)', 'Order Notional (USD)')}</label>
            <input id="instance-order-notional-usd"
              className="mono"
              type="number"
              min={5}
              step="5"
              value={orderNotionalUsd}
              onChange={(e) => setOrderNotionalUsd(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="instance-min-spread-bps">{t('最低扣费净差价门槛 (bps)', 'Min Net Spread (bps)')}</label>
            <input id="instance-min-spread-bps"
              className="mono"
              type="number"
              step="0.5"
              value={minSpreadBps}
              onChange={(e) => setMinSpreadBps(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="instance-target-leverage">{t('目标合约杠杆倍数', 'Target Perp Leverage')}</label>
            <input id="instance-target-leverage"
              className="mono"
              type="number"
              min={1}
              max={20}
              value={targetLeverage}
              onChange={(e) => setTargetLeverage(e.target.value)}
            />
          </div>

          <h3>{t('亏损保护', 'Loss Guard')}</h3>
          <div className="field">
            <label htmlFor="instance-max-loss-usd">{t('策略最大亏损止损红线 (USD)', 'Max Loss Guard (USD)')}</label>
            <input id="instance-max-loss-usd"
              className="mono"
              type="number"
              min={0}
              step="1"
              value={maxLossUsd}
              onChange={(e) => setMaxLossUsd(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="instance-loss-action">{t('触达亏损红线动作', 'Loss Guard Action')}</label>
            <select id="instance-loss-action"
              value={lossAction}
              onChange={(e) => setLossAction(e.target.value as LossProtectionAction)}
            >
              <option value="stop_and_unwind">{t('停止并自动平仓', 'Stop & Unwind Positions')}</option>
              <option value="stop_only">{t('仅停止开新单（保留存量持仓）', 'Stop New Orders Only')}</option>
            </select>
          </div>

          <h3>{t('交易所与币对', 'Accounts & Pairs')}</h3>
          <div className="field">
            <label htmlFor="instance-primary-account-id">{t('主对冲领航账户 (Primary)', 'Primary Anchor Account')}</label>
            <select id="instance-primary-account-id" value={primaryAccountId} onChange={(e) => setPrimaryAccountId(e.target.value)}>
              <option value="">{t('自动按路由选择', 'Auto Select')}</option>
              {accounts.map((acc) => (
                <option key={acc.account_id} value={acc.account_id}>
                  {acc.label} ({acc.exchange})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="instance-symbols-text">{t('监控交易币对（逗号分隔）', 'Trading Pairs (comma-separated)')}</label>
          <input id="instance-symbols-text"
            className="mono"
            value={symbolsText}
            onChange={(e) => setSymbolsText(e.target.value)}
            placeholder="BTC/USDT, ETH/USDT, SOL/USDT"
          />
        </div>

        <div className="field">
          <label>{t('授权使用账户池', 'Authorized Account Pool')}</label>
          <div className="account-options">
            {accounts.map((acc) => (
              <label key={acc.account_id} className="account-option">
                <input
                  type="checkbox"
                  checked={accountIds.includes(acc.account_id)}
                  onChange={() =>
                    setAccountIds((prev) =>
                      prev.includes(acc.account_id)
                        ? prev.filter((x) => x !== acc.account_id)
                        : [...prev, acc.account_id]
                    )
                  }
                />
                <span>
                  {acc.label} ({acc.exchange})
                </span>
              </label>
            ))}
          </div>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-footnote)' }}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t('保存后立即启用运行', 'Enable strategy immediately')}
        </label>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('提交中...', 'Submitting...') : t('保存策略实例', 'Save Strategy')}
          </button>
        </div>
      </form>
    </div>
  );
}
