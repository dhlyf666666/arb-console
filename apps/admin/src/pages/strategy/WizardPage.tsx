/**
 * 18 策略适用场景选型与预设实例化向导单页（`adm-wizard`）：
 * 对齐 `POST /api/admin/presets/:template_id/instantiate` `{ custom_name, stage, allocated_capital_usd }`。
 */

import React, { useEffect, useState } from 'react';
import {
  getArchetypeLabel,
  getStageLabel,
  GUIDE_CATEGORY_GROUPS,
  parseStrictFiniteNumber,
  STRATEGY_DEPLOY_SPECS,
  useI18n,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  fmtKlineTf,
  KlineLiveDeployModal,
  type KlineDeployTarget,
} from '../../components/modals/KlineLiveDeployModal';
import type {
  DashboardStatePayload,
  DepthTier,
  InstanceLifecycleStage,
  StrategyArchetype,
  StrategyInstance,
} from '../../types/domain';

export interface PresetTemplateItem {
  template_id: string;
  title_zh?: string;
  title_en?: string;
  archetype: StrategyArchetype;
  default_notional_usd?: string | number;
  min_net_spread_bps?: string | number;
  recommended_depth?: DepthTier;
  symbols?: readonly string[];
}

export const TRIANGULAR_PRESET_SYMBOLS: readonly string[] = [
  'BTC/USDT',
  'ETH/USDT',
  'ETH/BTC',
  'SOL/USDT',
  'SOL/BTC',
];

export const DEFAULT_PRESET_SYMBOLS: readonly string[] = [
  'BTC/USDT',
  'ETH/USDT',
  'SOL/USDT',
];

export const CANARY_MAX_CAPITAL_USD = 250;

export const ARCHETYPE_DEFAULT_TEMPLATE_IDS: Record<StrategyArchetype, string> = {
  derivatives_funding_lifecycle: 'tpl-conservative-carry',
  spatial_taker_taker: 'tpl-majors-bbo-ioc',
  spatial_maker_taker: 'tpl-alt-maker-taker',
  auto_graph_triangular: 'tpl-auto-graph-triangular',
  dislocation_wick_sniper: 'tpl-dislocation-wick-sniper',
  cross_perp_funding_arb: 'tpl-cross-perp-funding',
  perp_spatial_taker: 'tpl-perp-spatial-ioc',
  perp_basis_mean_reversion: 'tpl-perp-basis-zscore',
  stablecoin_bridge_fx: 'tpl-stablecoin-bridge-fx',
  vip_volume_rebalance_assist: 'tpl-vip-volume-assist',
  quant_xs_momentum: 'tpl-quant-xs-momentum',
  quant_obi_reversal: 'tpl-quant-obi-reversal',
  quant_vol_breakout: 'tpl-quant-vol-breakout',
  quant_ml_gbdt: 'tpl-quant-ml-gbdt',
  quant_hl_cascade: 'tpl-quant-hl-cascade',
  lead_lag_maker_basis_mr: 'tpl-lead-lag-maker-basis-mr',
  quant_funding_snapback: 'tpl-quant-funding-snapback',
  quant_ofi_lead_lag: 'tpl-quant-ofi-lead-lag',
  quant_adaptive_grid: 'tpl-quant-adaptive-grid',
  quant_pair_mean_reversion: 'tpl-quant-pair-mr',
  quant_bollinger_limit_fade: 'tpl-quant-bb-limit-fade',
  quant_as_market_maker: 'tpl-quant-as-mm',
  quant_mtf_trend_trailing: 'tpl-quant-mtf-cta',
  quant_oi_funding_squeeze: 'tpl-quant-oi-squeeze',
  quant_cvd_absorption_divergence: 'tpl-quant-cvd-div',
};

export const BUILTIN_PRESET_METADATA: Partial<Record<StrategyArchetype, PresetTemplateItem>> = {
  auto_graph_triangular: {
    template_id: 'tpl-auto-graph-triangular',
    title_zh: '单所全币图自动三角套利',
    title_en: 'Auto-Graph Triangular Arbitrage',
    archetype: 'auto_graph_triangular',
    default_notional_usd: 50,
    min_net_spread_bps: 7.5,
    recommended_depth: 'l2_top5',
    symbols: TRIANGULAR_PRESET_SYMBOLS,
  },
};

const WIZARD_STAGES: readonly InstanceLifecycleStage[] = [
  'shadow_paper',
  'canary_live',
  'production_live',
];

export default function WizardPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onOpenGuide,
  onNavigateInstances,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm?: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onOpenGuide: (arch: string) => void;
  onNavigateInstances: () => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [catKey, setCatKey] = useState(GUIDE_CATEGORY_GROUPS[0].key);
  const [presetsByArch, setPresetsByArch] = useState<Record<StrategyArchetype, string>>(
    ARCHETYPE_DEFAULT_TEMPLATE_IDS
  );
  const [serverPresetIds, setServerPresetIds] = useState<Set<string> | null>(null);
  const [selectedStage, setSelectedStage] = useState<InstanceLifecycleStage>('canary_live');
  const [allocatedUsd, setAllocatedUsd] = useState(String(CANARY_MAX_CAPITAL_USD));
  const [autoEnable, setAutoEnable] = useState(false);
  const [customName, setCustomName] = useState('');
  const [busyArch, setBusyArch] = useState<string | null>(null);
  const [klineTemplates, setKlineTemplates] = useState<Array<{
    strategy_id: string;
    title_zh: string;
    family: string;
    symbols: string[];
    timeframe: string;
    gate_tier: string;
    param_summary_zh: string;
    candidate?: Record<string, unknown>;
  }>>([]);
  const [deployTarget, setDeployTarget] = useState<KlineDeployTarget | null>(null);

  useEffect(() => {
    if (catKey !== 'kline_verified' || klineTemplates.length > 0) return;
    let active = true;
    void (async () => {
      try {
        const res = await adminApiFetch<{
          trials?: Array<{
            strategy_id: string;
            title_zh: string;
            family: string;
            symbols: string[];
            timeframe: string;
            gate_tier: string;
            param_summary_zh: string;
            candidate?: Record<string, unknown>;
          }>;
        }>(apiConfig, '/api/admin/kline-lab/overview');
        if (active && Array.isArray(res.trials)) {
          setKlineTemplates(res.trials);
        }
      } catch (err) {
        if (active) onToast(err instanceof Error ? err.message : String(err), true);
      }
    })();
    return () => {
      active = false;
    };
  }, [apiConfig, catKey, klineTemplates.length, onToast]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await adminApiFetch<{ presets?: PresetTemplateItem[] }>(
          apiConfig,
          '/api/admin/instances'
        );
        if (!active || !Array.isArray(res.presets)) return;
        const nextMap: Record<StrategyArchetype, string> = {
          ...ARCHETYPE_DEFAULT_TEMPLATE_IDS,
        };
        const remoteSet = new Set<string>();
        for (const p of res.presets) {
          if (p.archetype && p.template_id) {
            nextMap[p.archetype] = p.template_id;
            remoteSet.add(p.template_id);
          }
        }
        setPresetsByArch(nextMap);
        setServerPresetIds(remoteSet);
      } catch {
        // 使用内置精确模板 ID 映射兜底
      }
    })();
    return () => {
      active = false;
    };
  }, [apiConfig]);

  const activeCat =
    GUIDE_CATEGORY_GROUPS.find((c) => c.key === catKey) || GUIDE_CATEGORY_GROUPS[0];

  const resolvePresetSymbols = (arch: StrategyArchetype): string[] => {
    const meta = BUILTIN_PRESET_METADATA[arch];
    if (meta?.symbols && meta.symbols.length > 0) {
      return [...meta.symbols];
    }
    if (arch === 'auto_graph_triangular') {
      return [...TRIANGULAR_PRESET_SYMBOLS];
    }
    if (arch === 'stablecoin_bridge_fx') {
      return ['USDC/USDT', 'BTC/USDT', 'BTC/USDC'];
    }
    if (arch === 'quant_pair_mean_reversion') {
      return ['OP/USDT', 'ARB/USDT', 'SOL/USDT', 'AVAX/USDT', 'ETH/USDT', 'BTC/USDT'];
    }
    return [...DEFAULT_PRESET_SYMBOLS];
  };

  const createViaUpsertEndpoint = async (
    arch: StrategyArchetype,
    finalName: string,
    capital: number,
    symbols: string[]
  ) => {
    const accountIds = (state?.accounts ?? []).map((a) => a.account_id);
    const meta = BUILTIN_PRESET_METADATA[arch];
    const orderNotional = Number(
      meta?.default_notional_usd ?? Math.min(100, Math.max(20, Math.round(capital * 0.1)))
    );
    await adminApiFetch(apiConfig, '/api/admin/instances?mode=create', {
      method: 'PUT',
      body: JSON.stringify({
        instance_id: `inst-${arch}-${Date.now().toString(36)}`,
        name: finalName,
        archetype: arch,
        stage: selectedStage,
        enabled: autoEnable,
        pause_new_orders: false,
        allocated_capital_usd: capital,
        order_notional_usd: Math.min(capital, orderNotional),
        min_net_spread_bps: Number(meta?.min_net_spread_bps ?? 6.5),
        depth_tier: meta?.recommended_depth ?? 'l2_top5',
        loss_protection_action: 'stop_and_unwind',
        symbols,
        account_ids: accountIds,
        primary_account_id: accountIds[0] || null,
        target_account_ids: accountIds.slice(1),
        expected_version: 0,
      }),
    });
  };

  const instantiatePreset = async (arch: StrategyArchetype) => {
    const capital = parseStrictFiniteNumber(allocatedUsd);
    if (capital === null || capital <= 0) {
      onToast(t('分配资金上限必须为正数', 'Allocated capital must be a positive number'), true);
      return;
    }
    if (selectedStage === 'canary_live' && capital > CANARY_MAX_CAPITAL_USD) {
      onToast(
        t(
          `金丝雀实盘 (canary_live) 安全配额上限为 $${CANARY_MAX_CAPITAL_USD}，请调低资金或切换阶段`,
          `Canary Live stage enforces a $${CANARY_MAX_CAPITAL_USD} safety capital cap`
        ),
        true
      );
      return;
    }

    if ((selectedStage === 'production_live' || autoEnable) && onRequestConfirm) {
      const ok = await onRequestConfirm({
        title:
          selectedStage === 'production_live'
            ? t('确认直接创建全额实盘策略实例', 'Confirm Creating Production Live Strategy')
            : t('确认创建并立即激活策略实例', 'Confirm Immediate Strategy Activation'),
        subject: {
          label: t('策略原型与阶段', 'Archetype & Stage'),
          value: `${getArchetypeLabel(arch, isEn)} · ${selectedStage} ($${capital})`,
        },
        message: t(
          `将以 ${selectedStage} 阶段（资金上限 $${capital}，立即启用=${autoEnable ? '是' : '否'}）部署该策略实例。确定继续吗？`,
          `Deploy this instance in ${selectedStage} stage ($${capital} cap, enabled=${String(autoEnable)})?`
        ),
        consequence: t(
          '推荐遵循 Shadow Paper -> Canary Live ($250 上限，默认停用核验参数后再启用) -> Production Live 渐进灰度流程。',
          'Recommended rollout: Shadow Paper -> Canary Live ($250 cap, review before enabling) -> Production Live.'
        ),
        confirmLabel: t('确认部署实例', 'Deploy Strategy'),
        danger: selectedStage === 'production_live',
      });
      if (!ok) return;
    }

    setBusyArch(arch);
    try {
      const templateId = presetsByArch[arch];
      const finalName = customName.trim() || `${getArchetypeLabel(arch, isEn)} (${selectedStage})`;
      const symbols = resolvePresetSymbols(arch);
      const canUseServerTemplate =
        Boolean(templateId) && (serverPresetIds === null || serverPresetIds.has(templateId));

      if (canUseServerTemplate && templateId) {
        try {
          const res = await adminApiFetch<{ instance?: StrategyInstance }>(
            apiConfig,
            `/api/admin/presets/${encodeURIComponent(templateId)}/instantiate`,
            {
              method: 'POST',
              body: JSON.stringify({
                custom_name: finalName,
                stage: selectedStage,
                allocated_capital_usd: capital,
                enabled: autoEnable,
                symbols,
              }),
            }
          );
          if (res?.instance) {
            const missingCrossPair =
              arch === 'auto_graph_triangular' && !(res.instance.symbols ?? []).includes('ETH/BTC');
            if (res.instance.enabled !== autoEnable || missingCrossPair) {
              await adminApiFetch(apiConfig, '/api/admin/instances?mode=edit', {
                method: 'PUT',
                body: JSON.stringify({
                  ...res.instance,
                  enabled: autoEnable,
                  symbols: missingCrossPair ? symbols : res.instance.symbols,
                  loss_protection_action:
                    res.instance.loss_protection_action ?? 'stop_and_unwind',
                  expected_version: res.instance.version ?? 1,
                }),
              });
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('404') || msg.toLowerCase().includes('not found')) {
            await createViaUpsertEndpoint(arch, finalName, capital, symbols);
          } else {
            throw err;
          }
        }
      } else {
        await createViaUpsertEndpoint(arch, finalName, capital, symbols);
      }

      onToast(
        t(
          `已创建 ${getArchetypeLabel(arch, isEn)} 实例`,
          `Instantiated ${getArchetypeLabel(arch, isEn)}`
        )
      );
      onRefresh();
      onNavigateInstances();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyArch(null);
    }
  };

  return (
    <section id="view-adm-wizard" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel">
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('自定义实例名称前缀（可选）', 'Custom Instance Name (optional)')}</label>
            <input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={t('留空自动按策略原型生成', 'Auto-named if blank')}
            />
          </div>
          <div className="field">
            <label>{t('初始部署阶段（默认金丝雀安全灰度）', 'Initial Lifecycle Stage')}</label>
            <select
              value={selectedStage}
              onChange={(e) => {
                const nextStage = e.target.value as InstanceLifecycleStage;
                setSelectedStage(nextStage);
                const curCap = parseStrictFiniteNumber(allocatedUsd);
                if (nextStage === 'canary_live' && (curCap === null || curCap > CANARY_MAX_CAPITAL_USD)) {
                  setAllocatedUsd(String(CANARY_MAX_CAPITAL_USD));
                }
              }}
            >
              {WIZARD_STAGES.map((st) => (
                <option key={st} value={st}>
                  {getStageLabel(st, isEn)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>
              {selectedStage === 'canary_live'
                ? t(`分配总资金上限 (USD · 金丝雀上限 $${CANARY_MAX_CAPITAL_USD})`, `Allocated Capital (USD · Canary Max $${CANARY_MAX_CAPITAL_USD})`)
                : t('分配总资金上限 (USD)', 'Allocated Capital (USD)')}
            </label>
            <input
              className="mono"
              type="number"
              min={50}
              max={selectedStage === 'canary_live' ? CANARY_MAX_CAPITAL_USD : undefined}
              step="50"
              value={allocatedUsd}
              onChange={(e) => setAllocatedUsd(e.target.value)}
            />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input
                id="wizard-auto-enable-toggle"
                type="checkbox"
                checked={autoEnable}
                onChange={(e) => setAutoEnable(e.target.checked)}
              />
              {t('部署后立即启用（默认停用待核验）', 'Enable immediately (default paused for review)')}
            </label>
          </div>
        </div>
      </div>

      <div className="segmented">
        {GUIDE_CATEGORY_GROUPS.map((cat) => (
          <button
            key={cat.key}
            type="button"
            className={`seg-btn ${cat.key === catKey ? 'is-active' : ''}`}
            onClick={() => setCatKey(cat.key)}
          >
            {isEn ? cat.en : cat.zh} ({cat.archetypes.length})
          </button>
        ))}
        <button
          type="button"
          className={`seg-btn ${catKey === 'kline_verified' ? 'is-active' : ''}`}
          onClick={() => setCatKey('kline_verified')}
        >
          {t('K线信号优选模板', 'Verified Kline Templates')} ({klineTemplates.length || 24})
        </button>
      </div>

      {catKey === 'kline_verified' ? (
        <div className="strategy-cards-grid">
          {klineTemplates.map((tpl) => (
            <article key={tpl.strategy_id} className="live-strat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 'var(--text-headline)' }}>{tpl.title_zh}</h3>
                  <span className="mono muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                    {tpl.strategy_id} · {tpl.symbols.join('/')} · {fmtKlineTf(tpl.timeframe)}
                  </span>
                </div>
                <span className={`tag ${tpl.gate_tier === 'passed_6_gates' ? 'tag-positive' : 'tag-cyan'}`}>
                  {tpl.gate_tier === 'passed_6_gates' ? t('6关全过', '6 Gates') : t('过前5关', '5 Gates')}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 'var(--text-footnote)' }}>{tpl.param_summary_zh}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={!tpl.candidate}
                  onClick={async () => {
                    if (!tpl.candidate) return;
                    try {
                      await adminApiFetch(apiConfig, '/api/admin/kline-lab/trials/promote', {
                        method: 'POST',
                        body: JSON.stringify({ candidate: tpl.candidate, gate_tier: tpl.gate_tier }),
                      });
                      onToast(t(`已加入策略列表模拟试跑：${tpl.strategy_id}`, `Added ${tpl.strategy_id}`));
                      onRefresh();
                      onNavigateInstances();
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : String(err), true);
                    }
                  }}
                >
                  {t('+ 加入模拟试跑', 'Add Paper Trial')}
                </button>
                {tpl.symbols.length === 1 && tpl.candidate ? (
                  <button
                    type="button"
                    className="btn btn-xs btn-primary"
                    onClick={() =>
                      setDeployTarget({
                        strategy_id: tpl.strategy_id,
                        title_zh: tpl.title_zh,
                        family: tpl.family,
                        symbols: tpl.symbols,
                        timeframe: tpl.timeframe,
                        param_summary_zh: tpl.param_summary_zh,
                        candidate: tpl.candidate!,
                      })
                    }
                  >
                    {t('+ 部署实盘', 'Deploy Live')}
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : (
      <div className="strategy-cards-grid">
        {activeCat.archetypes.map((arch) => {
          const spec = STRATEGY_DEPLOY_SPECS[arch];
          const tplId = presetsByArch[arch];
          return (
            <article key={arch} className="live-strat-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 'var(--text-headline)' }}>
                    {getArchetypeLabel(arch, isEn)}
                  </h3>
                  <span className="mono muted" style={{ fontSize: 'var(--text-caption-2)' }}>
                    {tplId || arch}
                  </span>
                </div>
                <span className="tag tag-cyan mono">{spec.latencyTarget}</span>
              </div>

              <p style={{ margin: 0, fontSize: 'var(--text-footnote)' }}>
                {isEn ? spec.oneLinerEn : spec.oneLinerZh}
              </p>

              <div
                style={{
                  background: 'var(--bg-2)',
                  padding: 10,
                  borderRadius: 10,
                  fontSize: 'var(--text-caption-1)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div>
                  <strong className="pos">{t('适用：', 'Best-Fit: ')}</strong>
                  {isEn ? spec.bestFitEn : spec.bestFitZh}
                </div>
                <div>
                  <strong className="warn-text">{t('慎用：', 'Avoid: ')}</strong>
                  {isEn ? spec.avoidWhenEn : spec.avoidWhenZh}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
                <button type="button" className="btn btn-xs" onClick={() => onOpenGuide(arch)}>
                  {t('完整参数说明', 'Full Specs')}
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={busyArch === arch}
                  onClick={() => instantiatePreset(arch)}
                >
                  {busyArch === arch
                    ? t('部署中...', 'Deploying...')
                    : t('一键实例化部署', 'Instantiate Preset')}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      )}

      <KlineLiveDeployModal
        target={deployTarget}
        apiConfig={apiConfig}
        onToast={onToast}
        onRequestConfirm={onRequestConfirm}
        onDone={() => {
          onRefresh();
          onNavigateInstances();
        }}
        onClose={() => setDeployTarget(null)}
      />
    </section>
  );
}
