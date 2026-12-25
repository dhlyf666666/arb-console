/**
 * K 线信号策略晋升/配置为主 OMS 风控托管实盘实例（`canary_live` / `production_live`）独立弹窗组件：
 * 支持多信号共享绑定同一永续实盘账户与币对（运行期动态持仓互斥抢占），自动对齐既有共享策略目标杠杆。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type {
  ExchangeAccount,
  InstanceLifecycleStage,
  StrategyInstance,
} from '../../types/domain';
import { fmtKlineTf } from './KlinePineScriptModal';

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
    kp?.execution_mode === 'oms_live'
      ? sourceInstance?.instance_id
      : kp?.promoted_live_instance_id;
  const existingLive = existingLiveId
    ? allInstances.find((i) => i.instance_id === existingLiveId)
    : undefined;
  const canPromoteProd =
    existingLive?.stage === 'canary_live' &&
    (existingLive.trades_count ?? 0) >= 1 &&
    !existingLive.loss_guard_tripped;

  const eligibleAccounts = accounts.filter(
    (acc) =>
      kp &&
      acc.exchange === kp.venue &&
      acc.enabled &&
      acc.environment !== 'local_paper' &&
      acc.credential_access?.authenticated !== false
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
      existingLive?.account_ids?.[0] ?? eligibleAccounts[0]?.account_id ?? '';
    setAccountId(firstAcc);
    setCapital(
      String(existingLive?.allocated_capital_usd ?? sourceInstance.allocated_capital_usd ?? '100')
    );
    setOrderNotional(
      String(
        existingLive?.order_notional_usd ??
          Math.min(Number(sourceInstance.order_notional_usd || 50), 250)
      )
    );
    setMaxLoss(String(existingLive?.max_loss_usd || 15));
    setLeverage(
      String(
        existingLive?.target_leverage && Number(existingLive.target_leverage) >= 1
          ? existingLive.target_leverage
          : 1
      )
    );
    setKeepPaperRunning(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceInstance?.instance_id, kp?.execution_mode]);

  if (!sourceInstance || !kp) return null;

  const sharedAccountLeverageMap = new Map<string, { leverage: string; count: number }>();
  const spotBlockedAccounts = new Set<string>();
  const SPOT_ONLY_ARCHETYPES = new Set([
    'spatial_taker_taker',
    'vip_volume_rebalance_assist',
    'auto_graph_triangular',
    'stablecoin_bridge_fx',
  ]);
  for (const inst of allInstances) {
    if (inst.instance_id === existingLive?.instance_id) continue;
    const isActiveLive =
      inst.enabled && (inst.stage === 'canary_live' || inst.stage === 'production_live');
    if (!isActiveLive) continue;
    if (!inst.symbols.some((s) => s.toUpperCase() === symbol.toUpperCase())) continue;
    const isSpotOnly = SPOT_ONLY_ARCHETYPES.has(String(inst.archetype));
    const levStr = String(
      inst.target_leverage && Number(inst.target_leverage) >= 1 ? inst.target_leverage : 1
    );
    for (const aid of inst.account_ids ?? []) {
      if (isSpotOnly) {
        spotBlockedAccounts.add(aid);
      } else {
        const prev = sharedAccountLeverageMap.get(aid);
        if (prev) {
          prev.count += 1;
        } else {
          sharedAccountLeverageMap.set(aid, { leverage: levStr, count: 1 });
        }
      }
    }
  }
  const activeSharedInfo = accountId ? sharedAccountLeverageMap.get(accountId) : undefined;
  const activeSpotBlocked = Boolean(accountId && spotBlockedAccounts.has(accountId));
  const effectiveLeverage = activeSharedInfo ? activeSharedInfo.leverage : leverage;

  const handleSubmit = async () => {
    const capNum = Number(capital);
    const ordNum = Number(orderNotional);
    const lossNum = Number(maxLoss);
    const levNum = Number(effectiveLeverage);
    if (!accountId) {
      onToast(t('请先选择可用的实盘交易所账户', 'Select an eligible live account'), true);
      return;
    }
    if (activeSpotBlocked) {
      onToast(
        t(
          `账户 ${accountId} 的 ${symbol} 已被纯现货实盘策略独占，请选择其他账户`,
          `Account ${accountId} is exclusively reserved by a spot-only live strategy on ${symbol}`
        ),
        true
      );
      return;
    }
    if (!Number.isFinite(capNum) || capNum < 10 || !Number.isFinite(ordNum) || ordNum < 10) {
      onToast(
        t('实盘本金与单笔金额均不得低于 10 USDT', 'Capital and order size must be >= 10 USDT'),
        true
      );
      return;
    }
    if (stage === 'canary_live' && ordNum > 250) {
      onToast(
        t('金丝雀小额实盘阶段单笔金额上限为 $250', 'CanaryLive max order size is $250'),
        true
      );
      return;
    }
    if (ordNum > capNum) {
      onToast(
        t('单笔金额不能大于分配本金', 'Order notional cannot exceed allocated capital'),
        true
      );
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
          `Promoted ${sourceStrategyId} to ${stage}`
        )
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
                'Live execution runs in arb-worker via RiskEngine, redb WAL, live BBO stop-loss barriers, and Reconciler.'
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
                  : t(
                      '正式全额实盘 (需金丝雀已成交 ≥ 1 笔且无止损熔断)',
                      'Production Live (Requires Canary fill & no stop-loss trip)'
                    )}
              </option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>
              {t(
                `绑定 ${kp.venue.toUpperCase()} 实盘账户`,
                `Bind ${kp.venue.toUpperCase()} Live Account`
              )}
            </span>
            <select
              value={accountId}
              onChange={(e) => {
                const nextAcc = e.target.value;
                setAccountId(nextAcc);
                const shared = sharedAccountLeverageMap.get(nextAcc);
                if (shared) setLeverage(shared.leverage);
              }}
            >
              {eligibleAccounts.length === 0 ? (
                <option value="">{t('暂无可用非模拟账户', 'No eligible live accounts')}</option>
              ) : (
                eligibleAccounts.map((acc) => {
                  const shared = sharedAccountLeverageMap.get(acc.account_id);
                  const spotBusy = spotBlockedAccounts.has(acc.account_id);
                  const badge = spotBusy
                    ? ' [现货已独占]'
                    : shared
                      ? ` [共享信号抢占 · 对齐 ${shared.leverage}x 杠杆]`
                      : '';
                  return (
                    <option key={acc.account_id} value={acc.account_id}>
                      {`${acc.label || acc.account_id} (${acc.account_id})${badge}`}
                    </option>
                  );
                })
              )}
            </select>
            {activeSharedInfo ? (
              <span className="muted" style={{ fontSize: 12 }}>
                {t(
                  `该账户同币对已有 ${activeSharedInfo.count} 套实盘策略监听，已自动对齐杠杆 (${activeSharedInfo.leverage}x)，空仓时先触发信号者优先占用开仓机会`,
                  `${activeSharedInfo.count} active live strategies already share ${symbol} on this account; leverage aligned to ${activeSharedInfo.leverage}x with first-signal slot preemption.`
                )}
              </span>
            ) : null}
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
                value={effectiveLeverage}
                readOnly={Boolean(activeSharedInfo)}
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
            <span>
              {t('保留原模拟试跑并行对照（推荐，互不污染盈亏）', 'Keep paper trial running in parallel')}
            </span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !accountId || activeSpotBlocked}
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
