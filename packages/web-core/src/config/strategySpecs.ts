/**
 * 25 大套利、震荡做市、中周期波段与量化策略完整中英双语生产部署规格、适用/不适用场景及 24 大机会算法分类元数据。
 */

import type { StrategyArchetype } from '../types/shared';

export const ALL_STRATEGY_ARCHETYPES: readonly StrategyArchetype[] = [
  'spatial_taker_taker',
  'spatial_maker_taker',
  'perp_spatial_taker',
  'perp_basis_mean_reversion',
  'derivatives_funding_lifecycle',
  'cross_perp_funding_arb',
  'auto_graph_triangular',
  'stablecoin_bridge_fx',
  'vip_volume_rebalance_assist',
  'dislocation_wick_sniper',
  'quant_xs_momentum',
  'quant_obi_reversal',
  'quant_vol_breakout',
  'quant_ml_gbdt',
  'quant_hl_cascade',
  'lead_lag_maker_basis_mr',
  'quant_funding_snapback',
  'quant_ofi_lead_lag',
  'quant_adaptive_grid',
  'quant_pair_mean_reversion',
  'quant_bollinger_limit_fade',
  'quant_as_market_maker',
  'quant_mtf_trend_trailing',
  'quant_oi_funding_squeeze',
  'quant_cvd_absorption_divergence',
] as const;

export const ARCH_LABELS_ZH: Record<StrategyArchetype, string> = {
  spatial_taker_taker: '跨所现货双边吃单套利',
  spatial_maker_taker: '主从被动挂单对冲套利',
  perp_spatial_taker: '跨所双永续极速价差套利',
  perp_basis_mean_reversion: '跨所永续基差均值回归',
  derivatives_funding_lifecycle: '同所期现对冲吃资金费率',
  cross_perp_funding_arb: '跨所双永续资金费率差套利',
  auto_graph_triangular: '单交易所三角循环套利',
  stablecoin_bridge_fx: '稳定币桥梁隐含汇率套利',
  vip_volume_rebalance_assist: 'VIP 刷量与零费率搬仓',
  dislocation_wick_sniper: '主从盘插针脱钩狙击套利',
  quant_xs_momentum: '量化多空截面强弱对冲',
  quant_obi_reversal: '量化微观盘口失衡反转',
  quant_vol_breakout: '量化波动率突破共振 CTA',
  quant_ml_gbdt: '量化机器学习自进化 GBDT',
  quant_hl_cascade: '量化链上强平瀑布与拥挤反转',
  lead_lag_maker_basis_mr: '主所领航-从所被动基差回归做市',
  quant_funding_snapback: '整点资金费结算瞬时回吐捕捉',
  quant_ofi_lead_lag: '开源 CKS 多档订单流与主从领航',
  quant_adaptive_grid: '震荡 ATR 动态波动率熔断网格',
  quant_pair_mean_reversion: '震荡同板块协整配对均值回归',
  quant_bollinger_limit_fade: '震荡通道极值挂单墙被动接针',
  quant_as_market_maker: '震荡 A-S 库存偏斜被动做市',
  quant_mtf_trend_trailing: '波段多周期趋势共振与追踪止盈 CTA',
  quant_oi_funding_squeeze: '波段 OI 持仓异动与资金费率逼空',
  quant_cvd_absorption_divergence: '波段 CVD 主动成交吸收背离 (Maker)',
};

export const ARCH_LABELS_EN: Record<StrategyArchetype, string> = {
  spatial_taker_taker: 'Cross-CEX Spot Taker-Taker',
  spatial_maker_taker: 'Lead-Lag Maker-Taker Rebate',
  perp_spatial_taker: 'Cross-Venue Dual-Perp Spatial',
  perp_basis_mean_reversion: 'Cross-Perp Spread Z-Score Mean-Rev',
  derivatives_funding_lifecycle: 'Single-Venue Spot-Perp Funding',
  cross_perp_funding_arb: 'Cross-Venue Dual-Perp Funding Diff',
  auto_graph_triangular: 'Single-Venue Triangular Cycle',
  stablecoin_bridge_fx: 'Stablecoin Bridge Implied FX',
  vip_volume_rebalance_assist: 'Zero-Fee Rebalance & VIP Assist',
  dislocation_wick_sniper: 'Anchor-Target Dislocation & Wick Sniper',
  quant_xs_momentum: 'Quant Cross-Sectional L/S Momentum',
  quant_obi_reversal: 'Quant Micro OBI & Z-Score Reversal',
  quant_vol_breakout: 'Quant Volatility Breakout CTA',
  quant_ml_gbdt: 'Quant Self-Evolving GBDT ML',
  quant_hl_cascade: 'Quant On-Chain OI Liquidation Cascade',
  lead_lag_maker_basis_mr: 'Lead-Lag Passive Maker Basis Mean-Reversion',
  quant_funding_snapback: 'Quant Post-Funding Settlement Snapback',
  quant_ofi_lead_lag: 'Quant CKS Multi-Level OFI & VAMP Lead-Lag',
  quant_adaptive_grid: 'Adaptive ATR Maker Grid w/ Trend Breaker',
  quant_pair_mean_reversion: 'Cointegrated Sector Pair Mean-Reversion',
  quant_bollinger_limit_fade: 'Bollinger & L2 Wall Passive Limit Fade',
  quant_as_market_maker: 'Avellaneda-Stoikov Inventory-Skewed MM',
  quant_mtf_trend_trailing: 'MTF Trend & Chandelier Trailing CTA',
  quant_oi_funding_squeeze: 'Medium-Horizon OI & Funding Squeeze',
  quant_cvd_absorption_divergence: 'CVD Absorption Divergence Maker Swing',
};

export function getArchetypeLabel(key: string, isEn = false): string {
  const dict = isEn ? ARCH_LABELS_EN : ARCH_LABELS_ZH;
  return (dict as Record<string, string>)[key] || key;
}

/** 策略交易品种与持仓生命周期边界，与后端 `StrategyArchetype` 判定保持 1:1 一致。 */
export interface StrategyInstrumentScope {
  usesSpot: boolean;
  usesPerp: boolean;
  unhedgedPerpOnly: boolean;
}

export const ARCHETYPE_INSTRUMENT_SCOPE: Record<StrategyArchetype, StrategyInstrumentScope> = {
  // 纯现货策略（无永续仓位与对冲平仓周期）
  spatial_taker_taker: { usesSpot: true, usesPerp: false, unhedgedPerpOnly: false },
  auto_graph_triangular: { usesSpot: true, usesPerp: false, unhedgedPerpOnly: false },
  stablecoin_bridge_fx: { usesSpot: true, usesPerp: false, unhedgedPerpOnly: false },
  vip_volume_rebalance_assist: { usesSpot: true, usesPerp: false, unhedgedPerpOnly: false },
  // 现货 + 永续双腿策略
  derivatives_funding_lifecycle: { usesSpot: true, usesPerp: true, unhedgedPerpOnly: false },
  dislocation_wick_sniper: { usesSpot: true, usesPerp: true, unhedgedPerpOnly: false },
  // 纯永续对冲套利策略
  spatial_maker_taker: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: false },
  perp_spatial_taker: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: false },
  perp_basis_mean_reversion: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: false },
  cross_perp_funding_arb: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: false },
  lead_lag_maker_basis_mr: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: false },
  // 单腿方向性/做市纯永续量化策略
  quant_xs_momentum: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_obi_reversal: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_vol_breakout: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_ml_gbdt: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_hl_cascade: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_funding_snapback: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_ofi_lead_lag: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_adaptive_grid: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_pair_mean_reversion: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_bollinger_limit_fade: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_as_market_maker: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_mtf_trend_trailing: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_oi_funding_squeeze: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
  quant_cvd_absorption_divergence: { usesSpot: false, usesPerp: true, unhedgedPerpOnly: true },
};

/**
 * 解析策略实例涉及的交易市场边界，优先采用服务端返回的 `uses_spot`/`uses_perp` 权威标记。
 * 运行时快照尚未到达前按 `archetype` 静态映射回退，缺省仅开放永续视图以避免误闪现货变现操作。
 */
export function resolveStrategyInstrumentScope(
  archetype?: string | null,
  runtimeFlags?: { uses_spot?: boolean; uses_perp?: boolean } | null
): StrategyInstrumentScope {
  const spec = archetype ? ARCHETYPE_INSTRUMENT_SCOPE[archetype as StrategyArchetype] : undefined;
  return {
    usesSpot: runtimeFlags?.uses_spot ?? spec?.usesSpot ?? false,
    usesPerp: runtimeFlags?.uses_perp ?? spec?.usesPerp ?? true,
    unhedgedPerpOnly: spec?.unhedgedPerpOnly ?? false,
  };
}

export function getStageLabel(stage: string, isEn = false): string {
  const zh: Record<string, string> = {
    backtest: '仅回测',
    shadow_paper: '模拟试跑 (不真下单)',
    canary_live: '小额验证 ($250上限)',
    production_live: '正式实盘',
  };
  const en: Record<string, string> = {
    backtest: 'Backtest Only',
    shadow_paper: 'Shadow Paper',
    canary_live: 'Canary Live ($250 Cap)',
    production_live: 'Production Live',
  };
  return (isEn ? en : zh)[stage] || stage;
}

export function getDepthLabel(depth: string, isEn = false): string {
  const zh: Record<string, string> = {
    bbo: '一档极速 (BBO)',
    l2_top5: '5档深度 (标准)',
    l2_top20: '20档深度 (防滑点)',
    l2_incremental50: '50档全深度',
  };
  const en: Record<string, string> = {
    bbo: 'BBO (Top-of-Book)',
    l2_top5: 'L2 Top-5 (Standard)',
    l2_top20: 'L2 Top-20 (Anti-Slip)',
    l2_incremental50: 'L2 50-Lvl Full Book',
  };
  return (isEn ? en : zh)[depth] || depth;
}

export interface StrategyScenarioInfo {
  bestFitZh: string;
  avoidWhenZh: string;
  bestFitEn: string;
  avoidWhenEn: string;
  oneLinerZh: string;
  oneLinerEn: string;
  prereqZh: string;
  prereqEn: string;
  latencyTarget: string;
  minCapitalUsd: string;
  recommendedSpreadBps: string;
}

export const STRATEGY_DEPLOY_SPECS: Record<StrategyArchetype, StrategyScenarioInfo> = {
  spatial_taker_taker: {
    bestFitZh: '剧烈宏观波动行情 + VIP1 及以上低吃单费率或平台币抵扣/免手续费交易对（同区节点 ≤ 15ms）。',
    avoidWhenZh: 'VIP0 普通费率（双边吃单 20 bps）叠加窄幅震荡市，常规差价无法覆盖双边吃单手续费，建议改用主从挂单。',
    bestFitEn: 'High-volatility spikes with VIP1+ low Taker fees or fee-discounted pairs on colocated nodes (≤ 15 ms).',
    avoidWhenEn: 'Retail VIP0 fees (20 bps round-trip) in quiet range-bound markets — switch to Maker-Taker instead.',
    oneLinerZh: '同一毫秒在低价交易所买入现货、高价交易所卖出现货，零净敞口瞬时锁定跨所差价。',
    oneLinerEn: 'Simultaneous cross-venue Spot Buy & Sell locking instant spread with zero directional delta.',
    prereqZh: '双所均需预置 50% USDT + 50% 目标现货库存（可配合现货底仓对冲锁定币价波动）。',
    prereqEn: '50% USDT + 50% base spot inventory pre-funded on both exchanges.',
    latencyTarget: '≤ 15 ms',
    minCapitalUsd: '$2,000',
    recommendedSpreadBps: '5.0 bps',
  },
  spatial_maker_taker: {
    bestFitZh: 'VIP0 及低挂单费账户在活跃震荡市的主力价差引擎：被动 Post-Only 挂单省去一半手续费与滑点。',
    avoidWhenZh: '单边瀑布闪崩行情（被动挂单存在逆向选择风险）或跨洲高延迟链路（> 30ms）。',
    bestFitEn: 'Primary spread engine for VIP0 / low-Maker-fee accounts in active choppy markets via Post-Only entry.',
    avoidWhenEn: 'Violent one-way flash crashes or high-RTT (> 30 ms) cross-continent links.',
    oneLinerZh: '从盘交易所被动 Post-Only 挂单享受超低费率，成交瞬间在主盘交易所 IOC 闪电对冲。',
    oneLinerEn: 'Passive Post-Only Maker quote on target venue paired with instant IOC Taker hedge on primary venue.',
    prereqZh: '从盘低 Maker 费率账户 + 主盘高流动性对冲账户（分属不同交易所）。',
    prereqEn: 'Low-Maker-fee target account + deep-liquidity primary hedge account on separate exchanges.',
    latencyTarget: '≤ 15 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '4.5 bps',
  },
  perp_spatial_taker: {
    bestFitZh: '高弹性币种跨所永续合约领涨滞后脉冲 + VIP 合约费率账户（双边吃单总成本 ≤ 8 bps）。',
    avoidWhenZh: 'VIP0 合约吃单费率（~10 bps）叠加低波动横盘期，价差窄于双边吃单成本。',
    bestFitEn: 'Fast altcoin Perp lead-lag bursts backed by VIP Perp Taker tiers (≤ 8 bps round-trip) and ≤ 15 ms RTT.',
    avoidWhenEn: 'VIP0 Perp Taker fees (~10 bps) in low-volatility sideways markets.',
    oneLinerZh: '双所永续合约纯 USDT/USDC 保证金多空同步对锁，免囤现货库存。',
    oneLinerEn: 'Cross-venue dual-perpetual Taker long/short lock using pure stablecoin margin without spot inventory.',
    prereqZh: '至少两家交易所永续合约账户预置 USDT/USDC 保证金。',
    prereqEn: 'USDT/USDC perpetual margin funded on at least two exchanges.',
    latencyTarget: '≤ 12 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '5.0 bps',
  },
  perp_basis_mean_reversion: {
    bestFitZh: '区间震荡行情中跨所永续基差受散户情绪冲击偏离 Z-Score ≥ 2.2 后数分钟内回归均值的场景。',
    avoidWhenZh: '因交易所暂停充提、下架或极端逼空引发的结构性单边基差发散。',
    bestFitEn: 'Range-bound markets where cross-exchange Perp basis spikes to Z-Score ≥ 2.2 and reverts cleanly.',
    avoidWhenEn: 'Structural venue divergence caused by suspended withdrawals, delistings, or runaway squeezes.',
    oneLinerZh: '实时追踪跨所永续基差滚动均值与标准差，在极端偏离时反向建仓并于回归均值时自动平仓。',
    oneLinerEn: 'Statistical Z-Score entry on extreme cross-perp basis divergence with automatic mean-reversion exit.',
    prereqZh: '两家及以上永续合约账户，建议 3x 稳健杠杆。',
    prereqEn: 'Two or more perpetual accounts at 3x conservative leverage.',
    latencyTarget: '≤ 25 ms',
    minCapitalUsd: '$1,500',
    recommendedSpreadBps: '8.0 bps',
  },
  derivatives_funding_lifecycle: {
    bestFitZh: '持续多头牛市（正资金费率连续数日维持 ≥ 60% 年化）或 VIP 统一交易账户（UTA）大资金稳健吃息。',
    avoidWhenZh: 'VIP0 费率（期现进出约 25~30 bps）在震荡市频繁正负切换，尚未回本即触发平仓。',
    bestFitEn: 'Sustained bull rallies (funding ≥ 60% APR for days) or large capital on VIP Unified Accounts (UTA).',
    avoidWhenEn: 'VIP0 fees (25~30 bps round-trip) in choppy markets where funding flips before break-even.',
    oneLinerZh: '同所买入现货并开立等量 1~3x 永续空单完全对冲涨跌，持续收取正资金费利息。',
    oneLinerEn: 'Delta-neutral Spot Long + Perp Short within one unified account harvesting recurring positive funding.',
    prereqZh: '单所统一账户（OKX / Bybit / Binance）存入纯 USDT 即可。',
    prereqEn: 'Pure USDT in a single Unified Trading Account (OKX / Bybit / Binance).',
    latencyTarget: '≤ 50 ms',
    minCapitalUsd: '$2,500',
    recommendedSpreadBps: '6.0 bps',
  },
  cross_perp_funding_arb: {
    bestFitZh: '跨所合约情绪持续分化（净年化费率差 ≥ 60%~100% 持续 12~24h 以上）或 VIP/Maker 返佣账户；含 Hyperliquid 1h 高频结算通道。',
    avoidWhenZh: 'VIP0 费率（双边进出 15~20 bps）在横盘震荡市：短暂 1h 费率脉冲在 1~2 小时内衰减，不足以覆盖进出手续费。',
    bestFitEn: 'Sustained multi-day venue funding divergence (≥ 60% APR) or VIP/Maker accounts across 1h/8h perp venues.',
    avoidWhenEn: 'VIP0 fees (~15~20 bps round-trip) in sideways markets where 1h funding spikes fade before fee recovery.',
    oneLinerZh: '在低/负费率交易所做多永续、高正费率交易所等量做空永续，赚取跨所净资金费率差。',
    oneLinerEn: 'Long low-funding Perp + Short high-funding Perp across venues capturing net hourly/8h funding differential.',
    prereqZh: '两家及以上永续账户（如 Binance + Hyperliquid），建议 3x 杠杆。',
    prereqEn: 'Two or more Perp accounts (e.g. Binance + Hyperliquid) at 3x leverage.',
    latencyTarget: '≤ 40 ms',
    minCapitalUsd: '$1,500',
    recommendedSpreadBps: '6.0 bps',
  },
  auto_graph_triangular: {
    bestFitZh: '东京同区节点（≤ 2~5ms）+ BNB/VIP 手续费折扣，在 BTC/ETH 剧烈拉升交叉盘滞后时捕捉三腿汇率失衡。',
    avoidWhenZh: 'VIP0 零折扣费率（三腿共 30 bps）或网络延迟 > 15ms。',
    bestFitEn: 'Colocated Tokyo nodes (≤ 5 ms) + BNB/VIP fee discounts during BTC/ETH surges when cross-pairs lag.',
    avoidWhenEn: 'Retail VIP0 fees (30 bps across 3 legs) or > 15 ms network latency.',
    oneLinerZh: '单所内 USDT → 币A → 币B → USDT 毫秒级三步闭环换汇，结束仍持纯 USDT。',
    oneLinerEn: 'Single-venue 3-leg cyclic FX arbitrage (USDT → A → B → USDT) returning to pure USDT in sub-second execution.',
    prereqZh: '单所（推荐 Binance）现货账户纯 USDT + 开启平台币抵扣手续费。',
    prereqEn: 'Pure USDT in a single exchange Spot account (Binance recommended) with token fee discount enabled.',
    latencyTarget: '≤ 5 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '5.5 bps',
  },
  stablecoin_bridge_fx: {
    bestFitZh: '提供 USDC/USDT、FDUSD/USDT 零费率或 ≤ 1 bps 特惠费率的交易所汇率脉冲期。',
    avoidWhenZh: '稳定币对按常规 10 bps 收费或市场极度平静的时期。',
    bestFitEn: 'Venues offering zero-fee or ≤ 1 bps USDC/USDT & FDUSD/USDT pairs during implied FX lag bursts.',
    avoidWhenEn: 'Standard 10 bps fee tiers on stablecoin pairs or flat markets.',
    oneLinerZh: '利用稳定币零费率通道作为桥梁，捕捉 BTC/USDT 与 BTC/USDC 之间的隐含汇率偏离。',
    oneLinerEn: 'Exploits implied FX divergence across USDT/USDC/FDUSD quote books via zero-fee stablecoin bridges.',
    prereqZh: '单所或多所持有 USDT 与 USDC 流动性。',
    prereqEn: 'USDT and USDC balances on zero/low-fee stablecoin venues.',
    latencyTarget: '≤ 10 ms',
    minCapitalUsd: '$1,500',
    recommendedSpreadBps: '3.0 bps',
  },
  vip_volume_rebalance_assist: {
    bestFitZh: '跨所搬砖后库存偏斜 > 65% 需免提币费零损耗归位，或冲刺下一档 30 天 VIP 交易量门槛时按需开启。',
    avoidWhenZh: '库存已均衡的常规盈利期（建议保持停用以节省 API 限频配额）。',
    bestFitEn: 'On-demand utility when spatial inventory skews > 65% or when bridging 30-day VIP volume milestones.',
    avoidWhenEn: 'Normal profit-seeking operation — keep paused once inventory is balanced.',
    oneLinerZh: '仅在扣费后保本微利时触发反向对倒搬仓，零链上提币费修复双所库存平衡。',
    oneLinerEn: 'Executes strictly break-even/micro-positive rebalancing trades to restore cross-venue inventory without chain fees.',
    prereqZh: '双所现货或统一账户，设置每日手续费预算上限。',
    prereqEn: 'Dual-venue accounts with daily fee budget cap configured.',
    latencyTarget: '≤ 25 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '0.5 bps',
  },
  dislocation_wick_sniper: {
    bestFitZh: '二线薄盘交易所出现 1.6%~12% 瞬时流动性插针，同时 Binance + OKX 双铁锚价格一致且充提正常。',
    avoidWhenZh: '平静盘面（零触发属正常待命）或真实代币黑客增发/停提事件（风控自动拦截）。',
    bestFitEn: 'Sudden 1.6%~12% single-venue flash wicks while Binance + OKX anchors agree and wallets remain open.',
    avoidWhenEn: 'Calm markets (standby is normal) or genuine token exploits / frozen wallets.',
    oneLinerZh: '双大所铁锚确认单所假摔插针后毫秒级抄底针尖，同步在大所开立 1x 永续空单锁死下行风险。',
    oneLinerEn: 'Dual-anchor verified flash-wick sniping paired with instant 1x primary-venue Perp hedge.',
    prereqZh: '目标监测交易所预置 USDT + 主所（Binance/OKX）预置合约对冲保证金。',
    prereqEn: 'USDT on monitored target venues + Perp margin on primary anchor venue.',
    latencyTarget: '≤ 20 ms',
    minCapitalUsd: '$1,500',
    recommendedSpreadBps: '160.0 bps',
  },
  quant_xs_momentum: {
    bestFitZh: '板块轮动与山寨币强弱分化明显的行情（VIP0 友好：15 分钟以上持仓周期单笔波幅远大于手续费）。',
    avoidWhenZh: '全市场同涨同跌的宏观系统性冲击期（截面相关性趋近于 1）。',
    bestFitEn: 'Sector rotation & strong altcoin dispersion (VIP0-friendly 15m+ horizon clears retail fees easily).',
    avoidWhenEn: 'Macro shock waves where all assets move in lockstep.',
    oneLinerZh: '截面多因子排序做多领涨强势币、等市值做空领跌弱势币，剥离大盘 Beta 纯赚 Alpha 强弱差。',
    oneLinerEn: 'Market-neutral cross-sectional Long top-momentum / Short bottom-laggard basket stripping macro Beta.',
    prereqZh: '永续合约账户启用至少 4~8 个主流与活跃币对。',
    prereqEn: 'Perpetual account with 4~8+ liquid trading pairs enabled.',
    latencyTarget: '≤ 80 ms',
    minCapitalUsd: '$1,500',
    recommendedSpreadBps: '12.0 bps',
  },
  quant_obi_reversal: {
    bestFitZh: '高流动性币种区间洗盘：5 分钟 Z-Score ≥ 2.15 超跌/超买且 L2 被动大单墙出现显著吸收。',
    avoidWhenZh: '重大利空驱动的基本面单边崩盘瀑布。',
    bestFitEn: 'Liquid range-bound shakeouts where 5m Z-Score ≥ 2.15 overshoots meet L2 orderbook absorption.',
    avoidWhenEn: 'News-driven fundamental waterfalls with relentless one-way selling.',
    oneLinerZh: '结合 5 分钟价格极值 Z-Score 与 L2 订单簿买卖失衡度（OBI）捕捉短期流动性过度冲击后的均值回归。',
    oneLinerEn: 'Combines 5m price Z-Score extremes with L2 Order Book Imbalance (OBI) absorption for mean-reversion.',
    prereqZh: '高流动性永续账户，推荐开启 L2 Top-20 深度订阅。',
    prereqEn: 'Liquid Perp account with L2 Top-20 book depth enabled.',
    latencyTarget: '≤ 25 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '10.0 bps',
  },
  quant_vol_breakout: {
    bestFitZh: '窄幅缩量盘整后的趋势突破行情（VIP0 友好：大波段盈亏比高，轻松覆盖散户手续费）。',
    avoidWhenZh: '无方向窄幅来回扫损的假突破震荡期。',
    bestFitEn: 'Post-consolidation trend breakouts delivering high reward-to-fee directional swings (VIP0-friendly).',
    avoidWhenEn: 'Tight sideways whipsaw regimes prone to false breakouts.',
    oneLinerZh: '布林/肯特纳波动率压缩突破叠加多周期动量与盘口推力共振顺势建仓，移动止盈保护利润。',
    oneLinerEn: 'Volatility squeeze breakout confirmed by multi-horizon momentum and orderflow thrust with trailing stops.',
    prereqZh: '主流币永续合约账户，建议 2x 低杠杆控回撤。',
    prereqEn: 'Major-pair Perp account at 2x conservative leverage.',
    latencyTarget: '≤ 50 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '14.0 bps',
  },
  quant_ml_gbdt: {
    bestFitZh: '特征库积累 ≥ 1,200 条 Parquet 样本且通过 15 分钟隔离带样本外（OOS）扣费净收益 ≥ +0.50 bps 门禁后自动激活。',
    avoidWhenZh: '冷启动样本积累期或市场结构突变期（OOS 验真门禁会自动拦截未达标模型，不盲目发单）。',
    bestFitEn: 'Post-warmup regimes (≥ 1,200 Parquet rows) passing the 15m-purged OOS ≥ +0.50 bps net post-fee gate.',
    avoidWhenEn: 'Cold-start accumulation or abrupt regime shifts (OOS gate automatically blocks unverified models).',
    oneLinerZh: '基于 50 列 Snappy Parquet 微观结构特征库原位训练纯 Rust GBDT 梯度提升树，样本外验真晋级后自动推理执行。',
    oneLinerEn: 'Pure-Rust in-process GBDT trained on 50-column Snappy Parquet microstructure features with strict OOS gating.',
    prereqZh: '开启实盘/混合行情采集积累 Parquet 特征文件。',
    prereqEn: 'Live/Hybrid feed active to accumulate 50-column Parquet feature store samples.',
    latencyTarget: '≤ 30 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '9.0 bps',
  },
  quant_hl_cascade: {
    bestFitZh: 'Hyperliquid 链上高杠杆连环强平导致持仓量（OI）骤降、L2 买盘承接涌现的暴跌尾声反转窗口。',
    avoidWhenZh: '持仓量平稳、无强平清算脉冲的低波动阴跌期。',
    bestFitEn: 'Hyperliquid leveraged liquidation flushes where L1 Open Interest drops sharply into L2 passive absorption.',
    avoidWhenEn: 'Low-volatility drift with flat Open Interest and no liquidation cascades.',
    oneLinerZh: '实时解析 Hyperliquid L1 透明持仓量骤降与强平瀑布耗竭信号，捕捉拥挤清算后的弹性反抽。',
    oneLinerEn: 'Detects Hyperliquid L1 OI flush exhaustion and L2 absorption to capture post-liquidation snapbacks.',
    prereqZh: '绑定 Hyperliquid 主钱包 0x 地址与 API Agent 0x 私钥。',
    prereqEn: 'Hyperliquid 0x master wallet address and 0x API Agent private key configured.',
    latencyTarget: '≤ 30 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '15.0 bps',
  },
  lead_lag_maker_basis_mr: {
    bestFitZh: 'VIP0 账户最高胜率（~70%+）主力实盘策略：Hyperliquid 1.5 bps Alo 被动挂单免滑点 + Binance 4.5ms WS 闪电对冲锁 Delta，基差回归自动平仓循环周转。',
    avoidWhenZh: '交易所系统故障或极端脱锚黑天鹅导致跨所基差单边失真不回归。',
    bestFitEn: 'Top ~70%+ win-rate core live strategy for VIP0: passive 1.5 bps Alo Maker on Hyperliquid + 4.5 ms Binance WS hedge & basis-reversion exit.',
    avoidWhenEn: 'Structural exchange outages or extreme depeg black swans.',
    oneLinerZh: '以 Binance 极速行情为领航标尺，在从所在最优档外侧被动 Alo 挂单，成交即在 Binance 对冲并于基差回归时双边平仓。',
    oneLinerEn: 'Uses Binance lead pricing to quote passive Alo Maker orders on target venue, hedging fills instantly and exiting on basis reversion.',
    prereqZh: 'Binance 主账户（USDT 保证金）+ Hyperliquid 从账户（USDC 保证金），推荐 5x 杠杆。',
    prereqEn: 'Binance Primary Perp (USDT) + Hyperliquid Target Perp (USDC) at 5x leverage.',
    latencyTarget: '≤ 10 ms',
    minCapitalUsd: '$500',
    recommendedSpreadBps: '6.5 bps',
  },
  quant_funding_snapback: {
    bestFitZh: '高拥挤度合约（|8h 等效费率| ≥ 5 bps）在整点 1h/8h 资金费结算后 T+5s..T+210s 套息盘集中平仓引发的瞬时回吐窗口。',
    avoidWhenZh: '全市场资金费率平淡（接近 0.01% 基准线）、整点无套息盘集中进出的平静期（策略自动静默待命）。',
    bestFitEn: 'Top-of-hour 1h/8h settlement windows on crowded contracts (|8h equiv| ≥ 5 bps) during T+5s..T+210s unwind flow.',
    avoidWhenEn: 'Neutral baseline funding regimes (~1 bps/8h) — stays cleanly on standby.',
    oneLinerZh: '精准卡位整点资金费结算哨声后的套息盘集中抢跑平仓潮，捕捉分钟级价格瞬时回吐。',
    oneLinerEn: 'Captures predictable T+5s..T+210s price snapbacks immediately after crowded hourly/8h funding settlements.',
    prereqZh: '永续合约账户，校准服务器 NTP 时钟偏移 < 50ms。',
    prereqEn: 'Perpetual account with server NTP clock drift < 50 ms.',
    latencyTarget: '≤ 30 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '10.0 bps',
  },
  quant_ofi_lead_lag: {
    bestFitZh: '主流与高弹性币日内微观脉冲、Binance 领涨/领跌而从所短暂滞后 ≥ 6 bps 且 CKS 多档订单流（OFI）与 VAMP 微价格同向共振。',
    avoidWhenZh: '成交极度稀疏的冷门长尾小币，或 5 分钟已严重超买超卖（|Z-Score| > 2.4 自动过滤防追高）。',
    bestFitEn: 'Active intraday bursts where Binance leads target venue by ≥ 6 bps and CKS multi-level OFI + VAMP microprice align.',
    avoidWhenEn: 'Illiquid tail coins or overextended 5m spikes (|Z-Score| > 2.4 auto-filtered).',
    oneLinerZh: '融合 Cont-Kukanov-Stoikov 多档订单流不平衡（OFI）与成交量加权微价格（VAMP）捕捉跨所毫秒级领航滞后。',
    oneLinerEn: 'Fuses Cont-Kukanov-Stoikov multi-level Order Flow Imbalance (OFI) and VAMP microprice for lead-lag execution.',
    prereqZh: 'Binance 领航行情 + Hyperliquid / Bybit / OKX 永续执行账户。',
    prereqEn: 'Binance lead feed + Hyperliquid / Bybit / OKX perpetual account.',
    latencyTarget: '≤ 15 ms',
    minCapitalUsd: '$1,000',
    recommendedSpreadBps: '6.0 bps',
  },
  quant_adaptive_grid: {
    bestFitZh: '主流币或高流动性合约区间箱体震荡行情（VIP0 极友好：全程 Post-Only Maker 仅 1.5~2.0 bps 单边费率，吃 20~55 bps 箱体往返波幅）。',
    avoidWhenZh: '重大宏观事件引发的单边破位暴涨暴跌行情（内置 |Z| > 1.95、BTC 急变与 GBDT 毒流三重破位熔断，绝不死扛逆势单）。',
    bestFitEn: 'Range-bound oscillating majors where Post-Only Maker fees (1.5~2.0 bps) capture 20~55 bps adaptive ATR swings.',
    avoidWhenEn: 'Macro directional breakouts (built-in Z-score, BTC jump & GBDT toxic-flow circuit-breaker halts and stops out cleanly).',
    oneLinerZh: '按 5m 实现波动率动态伸缩网格间距并以 Post-Only 被动挂单低买高卖，趋势破位瞬间熔断撤单止损。',
    oneLinerEn: 'Dynamic ATR volatility Post-Only Maker range grid with instant trend-breakout circuit-breaker and stop-loss.',
    prereqZh: '任意单所永续合约账户（推荐 Hyperliquid 1.5bps 或 Binance 2.0bps Maker），建议 2~3x 杠杆。',
    prereqEn: 'Single Perp account (Hyperliquid 1.5 bps or Binance 2.0 bps Maker recommended) at 2~3x leverage.',
    latencyTarget: '≤ 25 ms',
    minCapitalUsd: '$500',
    recommendedSpreadBps: '5.5 bps',
  },
  quant_pair_mean_reversion: {
    bestFitZh: '大盘横盘震荡、同板块双币（如 OP/ARB、SOL/AVAX、ETH/BTC、UNI/AAVE）因局部资金扰动出现 Z-Score ≥ 2.05 短期价差劈叉的回归窗口。',
    avoidWhenZh: '配对中某一币种发生独立黑天鹅（大额解锁砸盘、协议被盗）导致历史协整相关性破裂（内置相关性门禁与止损屏障保护）。',
    bestFitEn: 'Sideways macro regimes where cointegrated sector pairs (OP/ARB, SOL/AVAX, ETH/BTC) diverge past Z-Score ≥ 2.05 and mean-revert.',
    avoidWhenEn: 'Idiosyncratic single-token black swans breaking historical cointegration (guarded by correlation floor & pair stop-loss).',
    oneLinerZh: '单所永续账户内按滚动 OLS Beta 配平做多低估币、做空同板块高估币，免疫 BTC 单边插针纯赚协整价差收敛。',
    oneLinerEn: 'Same-venue Beta-hedged Long undervalued / Short overvalued cointegrated sector Perp pair immune to macro BTC wicks.',
    prereqZh: '单个永续合约账户同时勾选至少一对同板块币种（如 OP/USDT + ARB/USDT 或 SOL/USDT + AVAX/USDT）。',
    prereqEn: 'Single Perp account with at least one cointegrated sector pair enabled (e.g. OP/USDT + ARB/USDT).',
    latencyTarget: '≤ 40 ms',
    minCapitalUsd: '$800',
    recommendedSpreadBps: '6.0 bps',
  },
  quant_bollinger_limit_fade: {
    bestFitZh: '震荡洗盘期的假突破插针行情：主流币 5m 价格刺穿 ±2.30σ 通道极值且 L2 十档盘口出现厚实被动吸收大单墙，配 30m 窗口、-50bps 防扫损止损与 +20bps 移动锁利。',
    avoidWhenZh: '伴随全市场连环爆仓、无买盘承接墙的真实趋势崩盘（内置十档 OBI 吸收墙与毒流跳变校验自动放弃接飞刀）。',
    bestFitEn: 'Range-bound stop-hunt wicks on liquid majors piercing ±2.30σ bands into deep 10-level L2 passive walls, with 30m horizon, -50bps anti-sweep stop, and +20bps trailing lock-in.',
    avoidWhenEn: 'Genuine unabsorbed trend waterfalls (L2 OBI10 wall & toxic-jump filters automatically stand aside).',
    oneLinerZh: '仅在通道外轨极值叠加十档挂单墙吸收确认时以 Post-Only 被动挂单接针，配宽止损与移动锁利博取 15m~30m 均值回归。',
    oneLinerEn: 'Quotes passive Post-Only limit fades at ±2.30σ channel extremes confirmed by 10-level L2 wall absorption, capturing 15m–30m mean reversion with trailing lock-in.',
    prereqZh: '高流动性永续合约账户，开启 L2 Top-20 深度行情以精确识别十档挂单墙。',
    prereqEn: 'Liquid Perp account with L2 Top-20 depth enabled for 10-level passive wall detection.',
    latencyTarget: '≤ 20 ms',
    minCapitalUsd: '$500',
    recommendedSpreadBps: '6.0 bps',
  },
  quant_as_market_maker: {
    bestFitZh: '低毒流平静横盘震荡市（|OFI| ≤ 0.36、BTC 1m 波幅温和）：高频赚取买卖点差与微观回归，并自动将净持仓偏斜收敛回零。',
    avoidWhenZh: '非农/CPI 数据发布或主所剧烈单边领涨领跌窗口（策略检测到 OFI/VAMP 毒流超标会毫秒级撤单静默避险）。',
    bestFitEn: 'Calm, low-toxic-flow oscillating markets (|OFI| ≤ 0.36) capturing bid-ask spread while auto-reverting net inventory to zero.',
    avoidWhenEn: 'Macro news releases or high-OFI directional sweeps (auto-cancels passive quotes on toxic orderflow).',
    oneLinerZh: '基于经典 Avellaneda-Stoikov 保留价模型按实时合约库存动态倾斜 Post-Only 报价，低费率吃震荡点差且不囤单边仓位。',
    oneLinerEn: 'Avellaneda-Stoikov reservation-price passive Post-Only market maker skewing quotes against live inventory.',
    prereqZh: '东京/同区低延迟节点 + 低 Maker 费率永续账户（Hyperliquid / Binance），建议 2x 杠杆。',
    prereqEn: 'Low-RTT worker node + low-Maker-fee Perp account (Hyperliquid / Binance) at 2x leverage.',
    latencyTarget: '≤ 12 ms',
    minCapitalUsd: '$500',
    recommendedSpreadBps: '4.5 bps',
  },
  quant_mtf_trend_trailing: {
    bestFitZh: '中周期（15m~2h）单边趋势主升/主跌波段：严格 15m/1h/4h EMA 同向排列 + Kaufman 效率比（ER ≥ 0.46）与 30m Donchian+15m/5m 联合突破，由 Chandelier 追踪止盈锁利。',
    avoidWhenZh: '窄幅无方向横盘震荡市（Kaufman 效率比 ER < 0.46 或均线缠绕时自动静默过滤假突破）。',
    bestFitEn: 'Medium-horizon (15m–2h) directional trends with strict 15m/1h/4h EMA alignment, Kaufman ER >= 0.46 chop filter, and Chandelier trailing stops.',
    avoidWhenEn: 'Low-efficiency choppy sideways markets (auto-filtered when Kaufman ER < 0.46 or EMAs are tangled).',
    oneLinerZh: '多周期（15m/1h/4h）趋势共振 + 30m Donchian 突破顺势入场，采用 Chandelier ATR 追踪止盈持仓 15m~2h 彻底摆脱高频手续费内耗。',
    oneLinerEn: 'Multi-timeframe (15m/1h/4h) EMA alignment + 30m Donchian breakout with Chandelier ATR trailing stop.',
    prereqZh: '高流动性永续合约账户（Hyperliquid / Binance），建议 3x 杠杆、单笔 ≥ $25。',
    prereqEn: 'Liquid Perp account (Hyperliquid / Binance) at 3x leverage, ≥ $25 per order.',
    latencyTarget: '≤ 80 ms',
    minCapitalUsd: '$50',
    recommendedSpreadBps: '12.0 bps',
  },
  quant_oi_funding_squeeze: {
    bestFitZh: '持仓量（OI）在 15m~1h 级别持续放大且资金费率/预言机溢价极度拥挤时的双向逼空或踩踏主浪，以及去杠杆暴跌后的反抽波段。',
    avoidWhenZh: 'OI 停滞且资金费率处于中性区间（±0.2bps/h 内）的平静行情。',
    bestFitEn: '15m–1h OI expansion combined with crowded funding/oracle premium squeezes and post-liquidation flush reversals.',
    avoidWhenEn: 'Flat OI and neutral funding markets.',
    oneLinerZh: '监控 15m/1h 链上持仓量异动与资金费率拥挤度，在对手盘被迫平仓启动时顺势切入并由 Chandelier 追踪止盈扩大盈亏比。',
    oneLinerEn: 'Tracks 15m/1h OI expansion and crowded funding/oracle divergence to ride forced-unwind squeezes with trailing stops.',
    prereqZh: '需开启 Hyperliquid 链上 OI/资金费遥测与低费率永续账户，建议 3x 杠杆。',
    prereqEn: 'Hyperliquid on-chain OI/funding telemetry + low-fee Perp account at 3x leverage.',
    latencyTarget: '≤ 80 ms',
    minCapitalUsd: '$50',
    recommendedSpreadBps: '12.0 bps',
  },
  quant_cvd_absorption_divergence: {
    bestFitZh: '价格创 15m 阶段新低/新高但逐笔主动成交量差（CVD）与十档挂单墙出现明显反向吸收背离的波段拐点，使用 Post-Only Maker（1.5 bps）低成本入场。',
    avoidWhenZh: '伴随极端毒流瀑布且无挂单墙承接的流动性真空插针（内置毒流跳变熔断）。',
    bestFitEn: '15m swing turning points where active taker CVD diverges from price extremes alongside 10-level L2 wall absorption, entered via Post-Only Maker.',
    avoidWhenEn: 'Unabsorbed waterfall cascades without L2 wall support (protected by toxic jump filter).',
    oneLinerZh: '融合真实逐笔主动成交 CVD 吸收背离与十档挂单墙，Post-Only 低费挂单潜伏并配合 Chandelier 追踪止盈。',
    oneLinerEn: 'Combines live taker CVD absorption divergence with 10-level L2 walls using Post-Only Maker entry and trailing stop.',
    prereqZh: '高流动性永续合约账户（Hyperliquid Maker 1.5bps 最佳），开启 L2 Top-20 深度与逐笔成交订阅。',
    prereqEn: 'Liquid Perp account (Hyperliquid 1.5bps Maker ideal) with L2 Top-20 depth and live trades feed.',
    latencyTarget: '≤ 50 ms',
    minCapitalUsd: '$50',
    recommendedSpreadBps: '8.0 bps',
  },
};

export interface GuideCategoryGroup {
  key: string;
  zh: string;
  en: string;
  archetypes: readonly StrategyArchetype[];
}

export const GUIDE_CATEGORY_GROUPS: readonly GuideCategoryGroup[] = [
  {
    key: 'spread',
    zh: '跨所价差与做市',
    en: 'Cross-Venue Spread & Maker',
    archetypes: [
      'lead_lag_maker_basis_mr',
      'spatial_maker_taker',
      'perp_spatial_taker',
      'perp_basis_mean_reversion',
      'spatial_taker_taker',
    ],
  },
  {
    key: 'funding',
    zh: '资金费率套息',
    en: 'Funding Carry',
    archetypes: ['cross_perp_funding_arb', 'derivatives_funding_lifecycle'],
  },
  {
    key: 'cycle',
    zh: '环路、汇率与插针',
    en: 'Cycle, FX & Wick Sniper',
    archetypes: [
      'auto_graph_triangular',
      'stablecoin_bridge_fx',
      'dislocation_wick_sniper',
      'vip_volume_rebalance_assist',
    ],
  },
  {
    key: 'ranging',
    zh: '震荡区间与被动做市',
    en: 'Ranging & Passive MM',
    archetypes: [
      'quant_adaptive_grid',
      'quant_pair_mean_reversion',
      'quant_bollinger_limit_fade',
      'quant_as_market_maker',
    ],
  },
  {
    key: 'swing',
    zh: '中周期波段信号',
    en: 'Medium-Horizon Swing Signals',
    archetypes: [
      'quant_mtf_trend_trailing',
      'quant_oi_funding_squeeze',
      'quant_cvd_absorption_divergence',
    ],
  },
  {
    key: 'quant',
    zh: '量化因子与自进化 AI',
    en: 'Quant Alpha & Auto-ML',
    archetypes: [
      'quant_ofi_lead_lag',
      'quant_hl_cascade',
      'quant_funding_snapback',
      'quant_obi_reversal',
      'quant_xs_momentum',
      'quant_vol_breakout',
      'quant_ml_gbdt',
    ],
  },
] as const;

export interface AlgoMetaItem {
  zh: string;
  en: string;
  tag: string;
  category: 'cat_spread' | 'cat_funding' | 'cat_cycle' | 'cat_quant';
}

/**
 * 24 大实时机会与排行榜细分算法元数据（与后端 `AlgorithmId::leaderboard_key()` 严格一一对应）。
 */
export const STRATEGY_ALGO_META: Record<string, AlgoMetaItem> = {
  lead_basis_mr: { zh: '领航被动基差做市', en: 'Lead-Lag Maker MR', tag: 'tag-positive', category: 'cat_spread' },
  maker_taker: { zh: '主从被动挂单对冲', en: 'Maker-Taker Rebate', tag: 'tag-cyan', category: 'cat_spread' },
  perp_spatial: { zh: '双永续极速价差', en: 'Dual-Perp Spatial', tag: 'tag-cyan', category: 'cat_spread' },
  basis_mr: { zh: '跨所永续基差回归', en: 'Cross-Perp Z-Score MR', tag: 'tag-cyan', category: 'cat_spread' },
  spatial_spot: { zh: '跨所现货吃单', en: 'Cross-Spot Taker', tag: 'tag-cyan', category: 'cat_spread' },
  cross_funding: { zh: '跨所双永续费率差', en: 'Cross-Perp Funding', tag: 'tag-positive', category: 'cat_funding' },
  spot_funding: { zh: '同所期现吃资金费', en: 'Spot-Perp Carry', tag: 'tag-positive', category: 'cat_funding' },
  triangular: { zh: '单所三角循环', en: 'Triangular Cycle', tag: 'tag-warning', category: 'cat_cycle' },
  stable_bridge: { zh: '稳定币桥梁汇率', en: 'Stablecoin FX Bridge', tag: 'tag-cyan', category: 'cat_cycle' },
  dislocation: { zh: '主从插针脱钩狙击', en: 'Flash Wick Sniper', tag: 'tag-warning', category: 'cat_cycle' },
  quant_xs: { zh: '量化-截面多空动量', en: 'Quant XS Momentum', tag: 'tag-positive', category: 'cat_quant' },
  quant_obi: { zh: '量化-微观盘口反转', en: 'Quant OBI Reversal', tag: 'tag-cyan', category: 'cat_quant' },
  quant_breakout: { zh: '量化-波动率突破 CTA', en: 'Quant Vol Breakout', tag: 'tag-warning', category: 'cat_quant' },
  quant_ml: { zh: '量化-机器学习自进化 GBDT', en: 'Quant Self-Evolving GBDT', tag: 'tag-positive', category: 'cat_quant' },
  quant_hl_cascade: { zh: '量化-链上强平瀑布反转', en: 'Quant On-Chain OI Cascade', tag: 'tag-warning', category: 'cat_quant' },
  quant_snapback: { zh: '量化-整点费率结算回吐', en: 'Quant Post-Funding Snapback', tag: 'tag-cyan', category: 'cat_quant' },
  quant_ofi: { zh: '量化-CKS多档OFI领航', en: 'Quant CKS Multi-Level OFI', tag: 'tag-positive', category: 'cat_quant' },
  quant_grid: { zh: '震荡-ATR动态波动率网格', en: 'Quant Adaptive ATR Grid', tag: 'tag-positive', category: 'cat_quant' },
  quant_pair_mr: { zh: '震荡-同板块协整配对回归', en: 'Quant Cointegrated Pair MR', tag: 'tag-positive', category: 'cat_quant' },
  quant_bb_fade: { zh: '震荡-通道极值挂单墙接针', en: 'Quant Bollinger Limit Fade', tag: 'tag-cyan', category: 'cat_quant' },
  quant_as_mm: { zh: '震荡-A-S库存偏斜做市', en: 'Quant A-S Inventory MM', tag: 'tag-cyan', category: 'cat_quant' },
  quant_mtf_cta: { zh: '波段-多周期趋势追踪CTA', en: 'Quant MTF Trend Trailing', tag: 'tag-positive', category: 'cat_quant' },
  quant_oi_squeeze: { zh: '波段-OI持仓资金费逼空', en: 'Quant OI Funding Squeeze', tag: 'tag-warning', category: 'cat_quant' },
  quant_cvd_div: { zh: '波段-CVD吸收背离(Maker)', en: 'Quant CVD Absorption Div', tag: 'tag-positive', category: 'cat_quant' },
};

const ALGO_ID_TO_LEADERBOARD_KEY: Record<string, string> = {
  spatial_taker_taker: 'spatial_spot',
  vip_volume_rebalance_assist: 'spatial_spot',
  spatial_maker_taker: 'maker_taker',
  perp_spatial_taker: 'perp_spatial',
  perp_basis_mean_reversion: 'basis_mr',
  lead_lag_maker_basis_mr: 'lead_basis_mr',
  derivatives_funding_lifecycle: 'spot_funding',
  cross_perp_funding_arb: 'cross_funding',
  auto_graph_triangular: 'triangular',
  stablecoin_bridge_fx: 'stable_bridge',
  dislocation_wick_sniper: 'dislocation',
  quant_xs_momentum: 'quant_xs',
  quant_obi_reversal: 'quant_obi',
  quant_vol_breakout: 'quant_breakout',
  quant_ml_gbdt: 'quant_ml',
  quant_hl_cascade: 'quant_hl_cascade',
  quant_funding_snapback: 'quant_snapback',
  quant_ofi_lead_lag: 'quant_ofi',
  quant_adaptive_grid: 'quant_grid',
  quant_pair_mean_reversion: 'quant_pair_mr',
  quant_bollinger_limit_fade: 'quant_bb_fade',
  quant_as_market_maker: 'quant_as_mm',
  quant_mtf_trend_trailing: 'quant_mtf_cta',
  quant_oi_funding_squeeze: 'quant_oi_squeeze',
  quant_cvd_absorption_divergence: 'quant_cvd_div',
};

/**
 * 根据机会回报的 `algorithm` 强类型字段（优先）或 `route_key` 前缀归类至 21 大细分算法键。
 */
export function classifyOpportunityAlgoKey(opp: {
  algorithm?: string | null;
  route_key?: string;
  strategy?: string;
}): string {
  const explicit = String(opp.algorithm || '').trim().toLowerCase();
  if (explicit && ALGO_ID_TO_LEADERBOARD_KEY[explicit]) {
    return ALGO_ID_TO_LEADERBOARD_KEY[explicit];
  }
  const rk = String(opp.route_key || '');
  const st = String(opp.strategy || '').toLowerCase();
  if (rk.startsWith('quant_xs:')) return 'quant_xs';
  if (rk.startsWith('quant_obi:')) return 'quant_obi';
  if (rk.startsWith('quant_breakout:')) return 'quant_breakout';
  if (rk.startsWith('quant_ml:')) return 'quant_ml';
  if (rk.startsWith('quant_hl_cascade:')) return 'quant_hl_cascade';
  if (rk.startsWith('quant_snapback:')) return 'quant_snapback';
  if (rk.startsWith('quant_ofi:')) return 'quant_ofi';
  if (rk.startsWith('quant_grid:')) return 'quant_grid';
  if (rk.startsWith('quant_pair_mr:')) return 'quant_pair_mr';
  if (rk.startsWith('quant_bb_fade:')) return 'quant_bb_fade';
  if (rk.startsWith('quant_as_mm:')) return 'quant_as_mm';
  if (rk.startsWith('quant_mtf_cta:')) return 'quant_mtf_cta';
  if (rk.startsWith('quant_oi_squeeze:')) return 'quant_oi_squeeze';
  if (rk.startsWith('quant_cvd_div:')) return 'quant_cvd_div';
  if (rk.startsWith('lead_basis_mr:')) return 'lead_basis_mr';
  if (rk.startsWith('maker_taker:')) return 'maker_taker';
  if (rk.startsWith('perp_spatial:')) return 'perp_spatial';
  if (rk.startsWith('basis_mr:')) return 'basis_mr';
  if (rk.startsWith('cross_funding:')) return 'cross_funding';
  if (rk.startsWith('stable_bridge:')) return 'stable_bridge';
  if (rk.startsWith('dislocation:') || st.includes('dislocation')) return 'dislocation';
  if (rk.startsWith('tri:') || st.includes('triangular')) return 'triangular';
  if (rk.startsWith('funding:') || st.includes('funding')) return 'spot_funding';
  return 'spatial_spot';
}
