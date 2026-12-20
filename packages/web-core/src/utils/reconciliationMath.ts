/**
 * 共享纯量化对账与风险推导引擎（无任何管控写接口、无账户 ID 敏感依赖）：
 * 1. 基于 `BigInt` 18 位定点精度的双腿净基础币敞口计算（支持科学计数法，完全避免 IEEE-754 浮点误差）。
 * 2. 强平安全边际百分比推导。
 * 3. 在途双腿对冲组合与交易所实时持仓/现货余额的逐账户扣减交叉核验（消除同币种多策略重复计入同一笔现货余额的假阳性）。
 * 4. 30 天滚动主网永续现金账本净损益汇总。
 * 5. 策略运行态/暂停态/亏损保护停机态/同池冲突态统一状态机推导。
 */

import type {
  DeskPublicExchangeLedger,
  DeskPublicPosition,
  ExchangeWalletView,
  HedgedPosition,
  InstanceLiveMonitorView,
  SharedTelemetryStateView,
} from '../types/shared';
import {
  decimalToScaledBigInt,
  fmtDateTime,
  fmtNum,
  fmtSignedUsd,
  parseStrictFiniteNumber,
  scaledBigIntToDecimal,
  trimQuantityZeros,
} from './format';

const QUANTITY_SCALE = 18;

/**
 * 规范化币对符号以便跨所匹配（忽略斜杠、连字符、下划线与大小写）。
 */
export function normPairKey(symbol: unknown): string {
  return String(symbol || '')
    .toUpperCase()
    .replace(/[-_/]/g, '');
}

/**
 * 提取币对基础资产代号（如 `ETH/USDT` -> `ETH`）。
 */
export function baseAssetFromSymbol(symbol: unknown): string {
  const raw = String(symbol || '').toUpperCase();
  if (raw.includes('/')) return raw.split('/')[0];
  if (raw.includes('-')) return raw.split('-')[0];
  return raw.replace(/(USDT|USDC|FDUSD|USD)$/, '') || raw;
}

/**
 * 使用 `BigInt` 18 位定点算术计算多空双腿基础币数量净差值（`longQty - shortQty`），支持科学计数法展开。
 * 任一输入缺失或非法时闭合返回 `'—'`。
 */
export function netBaseQuantity(longQty: unknown, shortQty: unknown): string {
  const scaledLong = decimalToScaledBigInt(longQty, QUANTITY_SCALE);
  const scaledShort = decimalToScaledBigInt(shortQty, QUANTITY_SCALE);
  if (scaledLong === null || scaledShort === null) {
    return '—';
  }
  const diff = scaledLong - scaledShort;
  if (diff === 0n) return '0';
  const formatted = scaledBigIntToDecimal(diff, QUANTITY_SCALE);
  return diff > 0n ? `+${formatted}` : formatted;
}

/**
 * 计算单笔合约实仓距离强平价的带符号百分比安全边际。
 * 当标记价已触达或击穿强平价（`dist <= 0`）时原样返回负数/零值，绝不返回 `null` 掩盖正在爆仓的高危腿。
 */
export function liquidationDistance(
  pos: Pick<DeskPublicPosition, 'direction' | 'mark_price' | 'liquidation_price'> | null | undefined
): number | null {
  if (!pos) return null;
  const mark = parseStrictFiniteNumber(pos.mark_price);
  const liq = parseStrictFiniteNumber(pos.liquidation_price);
  if (mark === null || liq === null || mark <= 0 || liq <= 0) {
    return null;
  }
  const dir = String(pos.direction || '').toUpperCase();
  if (dir !== 'LONG' && dir !== 'SHORT') {
    return null;
  }
  const dist = dir === 'SHORT' ? ((liq - mark) / mark) * 100 : ((mark - liq) / mark) * 100;
  return Number.isFinite(dist) ? dist : null;
}

export interface ReconciledLeg {
  role: 'LONG' | 'SHORT';
  exchange: string;
  symbol: string;
  instrument: 'spot' | 'perp';
  expectedQty: string;
  actual: DeskPublicPosition | null;
  actualQty: string | null;
  notionalUsd: number | null;
  marginUsd: number | null;
  check: ['positive' | 'warning' | 'negative' | 'cyan', string];
}

export interface ReconciledHedgeGroup {
  position: HedgedPosition;
  legs: [ReconciledLeg, ReconciledLeg];
  groupCheck: ['positive' | 'warning' | 'negative' | 'cyan', string];
}

interface ScopedSpotBalancePool {
  scopedByAccount: Map<string, bigint>;
  venueAggregated: Map<string, bigint>;
  exchangesWithScopedAccounts: Set<string>;
}

/**
 * 构建支持 `account_id` 子账户隔离与交易所汇总双层隔离的可扣减现货可用余额池（18 位定点 `BigInt`）。
 * 当某交易所存在带 `account_id` 的子账户余额记录时，严格按子账户扣减，禁止跨子账户混算。
 */
function buildSpotBalancePool(wallets: readonly ExchangeWalletView[] | undefined): ScopedSpotBalancePool {
  const scopedByAccount = new Map<string, bigint>();
  const venueAggregated = new Map<string, bigint>();
  const exchangesWithScopedAccounts = new Set<string>();

  for (const w of wallets ?? []) {
    const ex = String(w.exchange || '').toLowerCase();
    const accountId = String(w.account_id || '').trim();
    if (accountId) {
      exchangesWithScopedAccounts.add(ex);
    }
    for (const [asset, amt] of Object.entries(w.spot_balances ?? {})) {
      const scaled = decimalToScaledBigInt(amt, QUANTITY_SCALE);
      if (scaled === null || scaled <= 0n) continue;
      const assetUpper = asset.toUpperCase();
      if (accountId) {
        const key = `${accountId}:${ex}:${assetUpper}`;
        scopedByAccount.set(key, (scopedByAccount.get(key) ?? 0n) + scaled);
      } else {
        const key = `${ex}:${assetUpper}`;
        venueAggregated.set(key, (venueAggregated.get(key) ?? 0n) + scaled);
      }
    }
  }
  return { scopedByAccount, venueAggregated, exchangesWithScopedAccounts };
}

/**
 * 解析对冲持仓单腿对应的目标账户 ID（优先读取多/空腿显式账户，其次读取组合级账户）。
 */
function resolveLegAccountId(pos: HedgedPosition, role: 'LONG' | 'SHORT'): string {
  const legSpecific = role === 'LONG' ? pos.long_account_id : pos.short_account_id;
  return String(legSpecific || pos.account_id || '').trim();
}

/**
 * 核验现货腿可用库存与预期持仓量的一致性（最大允许 0.5% 基础币买单扣费损耗，严禁容忍 3% 裸敞口）。
 */
function reconcileSpotLeg(params: {
  pos: HedgedPosition;
  role: 'LONG' | 'SHORT';
  exLower: string;
  expectedScaled: bigint;
  singleLegNotional: number | null;
  spotPool: ScopedSpotBalancePool;
  tr: (zh: string, en: string) => string;
}): ReconciledLeg {
  const { pos, role, exLower, expectedScaled, singleLegNotional, spotPool, tr } = params;
  const baseAsset = baseAssetFromSymbol(pos.symbol);
  const legAccountId = resolveLegAccountId(pos, role);
  const useScoped =
    Boolean(legAccountId) && spotPool.exchangesWithScopedAccounts.has(exLower);
  const targetMap = useScoped ? spotPool.scopedByAccount : spotPool.venueAggregated;
  const spotKey = useScoped ? `${legAccountId}:${exLower}:${baseAsset}` : `${exLower}:${baseAsset}`;

  const availableScaled = targetMap.get(spotKey) ?? 0n;
  // 仅允许最高 50 bps (0.5%) 的现货买单基础币手续费损耗；任何 >= 0.5% 缺口立即标黄预警
  const minRequired = (expectedScaled * 995n) / 1000n;
  const ok = expectedScaled > 0n && availableScaled >= minRequired;
  const consumedScaled = availableScaled >= expectedScaled ? expectedScaled : availableScaled;
  if (consumedScaled > 0n) {
    targetMap.set(spotKey, availableScaled - consumedScaled);
  }

  const spotPrice = parseStrictFiniteNumber(pos.current_spot_price ?? pos.entry_spot_price);
  const consumedQtyNum = Number(scaledBigIntToDecimal(consumedScaled, QUANTITY_SCALE));
  const expectedQtyNum = Number(scaledBigIntToDecimal(expectedScaled, QUANTITY_SCALE));
  const estUsd =
    spotPrice !== null && spotPrice > 0
      ? consumedQtyNum * spotPrice
      : singleLegNotional !== null && expectedQtyNum > 0
        ? singleLegNotional * (consumedQtyNum / expectedQtyNum)
        : null;

  return {
    role,
    exchange: exLower,
    symbol: pos.symbol,
    instrument: 'spot',
    expectedQty: trimQuantityZeros(pos.base_qty),
    actual: null,
    actualQty: scaledBigIntToDecimal(consumedScaled, QUANTITY_SCALE),
    notionalUsd: estUsd,
    marginUsd: estUsd,
    check: ok ? ['positive', tr('现货已核对', 'Spot verified')] : ['warning', tr('现货余额不足', 'Spot shortfall')],
  };
}

/**
 * 核验单条多头或空头腿与外部同步账本/现货池的一致性，并扣减已匹配的实仓或现货份额。
 * 严守单边名义价值（`pos.notional_usd` 本身即为单腿名义金额，绝不除以 2）与 <= 0.5% 严苛数量容差。
 */
function reconcileSingleLeg(params: {
  pos: HedgedPosition;
  role: 'LONG' | 'SHORT';
  exchange: string;
  instrument: 'spot' | 'perp';
  ledgerSynced: boolean;
  perpPool: DeskPublicPosition[];
  usedPerpIndices: Set<number>;
  spotPool: ScopedSpotBalancePool;
  tr: (zh: string, en: string) => string;
}): ReconciledLeg {
  const { pos, role, exchange, instrument, ledgerSynced, perpPool, usedPerpIndices, spotPool, tr } = params;
  const exLower = String(exchange || '').toLowerCase();
  const pairNorm = normPairKey(pos.symbol);
  const expectedScaled = decimalToScaledBigInt(pos.base_qty, QUANTITY_SCALE) ?? 0n;
  const singleLegNotional = parseStrictFiniteNumber(pos.notional_usd);

  if (!ledgerSynced) {
    return {
      role,
      exchange: exLower,
      symbol: pos.symbol,
      instrument,
      expectedQty: trimQuantityZeros(pos.base_qty),
      actual: null,
      actualQty: null,
      notionalUsd: null,
      marginUsd: null,
      check: ['cyan', tr('账本同步中', 'Syncing ledger')],
    };
  }

  if (instrument === 'spot') {
    return reconcileSpotLeg({
      pos,
      role,
      exLower,
      expectedScaled,
      singleLegNotional,
      spotPool,
      tr,
    });
  }

  const legAccountId = resolveLegAccountId(pos, role);
  const foundIdx = perpPool.findIndex((lp, idx) => {
    if (usedPerpIndices.has(idx)) return false;
    if (String(lp.exchange || '').toLowerCase() !== exLower) return false;
    if (normPairKey(lp.symbol) !== pairNorm) return false;
    if (String(lp.direction || '').toUpperCase() !== role) return false;
    const lpAcc = String(lp.account_id || '').trim();
    if (legAccountId && lpAcc && lpAcc !== legAccountId) return false;
    return true;
  });

  if (foundIdx < 0) {
    return {
      role,
      exchange: exLower,
      symbol: pos.symbol,
      instrument: 'perp',
      expectedQty: trimQuantityZeros(pos.base_qty),
      actual: null,
      actualQty: null,
      notionalUsd: null,
      marginUsd: null,
      check: ['negative', tr('未匹配到交易所实仓', 'Missing on venue')],
    };
  }

  usedPerpIndices.add(foundIdx);
  const matched = perpPool[foundIdx];
  const matchedScaled = decimalToScaledBigInt(matched.quantity, QUANTITY_SCALE) ?? 0n;
  const qtyDiffAbs =
    matchedScaled >= expectedScaled ? matchedScaled - expectedScaled : expectedScaled - matchedScaled;
  // 严格限制在 50 bps (0.5%) 步长精度容差以内，严禁将 3% 或 50% 残腿放行标绿
  const qtyMatchesBase = expectedScaled > 0n && qtyDiffAbs * 1000n <= expectedScaled * 5n;

  const matchedNotional = parseStrictFiniteNumber(matched.notional_usd);
  const markPrice = parseStrictFiniteNumber(matched.mark_price);
  const expectedQtyNum = Number(scaledBigIntToDecimal(expectedScaled, QUANTITY_SCALE));
  const referenceLegNotional =
    markPrice !== null && markPrice > 0 && expectedQtyNum > 0
      ? expectedQtyNum * markPrice
      : singleLegNotional;
  // 针对 OKX 张数上报场景：按单边名义价值（绝不除以 2）做 <= 1% 对齐核验
  const okxCtValMatches =
    exLower === 'okx' &&
    matchedScaled > 0n &&
    referenceLegNotional !== null &&
    referenceLegNotional > 0 &&
    matchedNotional !== null &&
    Math.abs(matchedNotional - referenceLegNotional) / referenceLegNotional <= 0.01;

  const qtyOk = qtyMatchesBase || okxCtValMatches;
  return {
    role,
    exchange: exLower,
    symbol: pos.symbol,
    instrument: 'perp',
    expectedQty: trimQuantityZeros(pos.base_qty),
    actual: matched,
    actualQty: trimQuantityZeros(matched.quantity),
    notionalUsd: matchedNotional,
    marginUsd: parseStrictFiniteNumber(matched.margin_used_usd),
    check: qtyOk ? ['positive', tr('实仓吻合', 'Verified')] : ['warning', tr('数量偏差', 'Qty drift')],
  };
}

/**
 * 将引擎内部在途双腿对冲持仓与交易所同步实仓及钱包现货池做逐笔扣减交叉对账。
 */
export function reconcileLivePositions(
  positions: readonly HedgedPosition[] | undefined,
  wallets: readonly ExchangeWalletView[] | undefined,
  exchangeLedger: DeskPublicExchangeLedger | undefined,
  isEn = false
): {
  ledgerSynced: boolean;
  groups: ReconciledHedgeGroup[];
  unmatched: DeskPublicPosition[];
} {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  const ledgerSynced = Number(exchangeLedger?.last_synced_at_ms || 0) > 0;
  const perpPool = [...(exchangeLedger?.positions ?? [])];
  const usedPerpIndices = new Set<number>();
  const spotPool = buildSpotBalancePool(wallets);

  const openHedges = (positions ?? []).filter((p) => p.status === 'open');
  const groups: ReconciledHedgeGroup[] = [];

  for (const pos of openHedges) {
    const longInst: 'spot' | 'perp' =
      pos.long_instrument || (pos.short_exchange && pos.short_exchange !== pos.exchange ? 'perp' : 'spot');
    const shortEx = pos.short_exchange || pos.exchange;

    const legA = reconcileSingleLeg({
      pos,
      role: 'LONG',
      exchange: pos.exchange,
      instrument: longInst,
      ledgerSynced,
      perpPool,
      usedPerpIndices,
      spotPool,
      tr,
    });
    const legB = reconcileSingleLeg({
      pos,
      role: 'SHORT',
      exchange: shortEx,
      instrument: 'perp',
      ledgerSynced,
      perpPool,
      usedPerpIndices,
      spotPool,
      tr,
    });

    const tones = [legA.check[0], legB.check[0]];
    const groupCheck: ReconciledHedgeGroup['groupCheck'] = tones.includes('negative')
      ? ['negative', tr('单腿缺失告警', 'Orphaned leg alert')]
      : tones.includes('warning')
        ? ['warning', tr('存在对账偏差', 'Drift warning')]
        : tones.includes('cyan')
          ? ['cyan', tr('等待账本同步', 'Syncing')]
          : ['positive', tr('双腿实盘吻合', 'Both legs verified')];

    groups.push({ position: pos, legs: [legA, legB], groupCheck });
  }

  const unmatched = perpPool.filter((_, idx) => !usedPerpIndices.has(idx));
  return { ledgerSynced, groups, unmatched };
}

/**
 * 汇总一组双腿的总名义价值、占用保证金与净基础币敞口。
 */
export function hedgeTotals(legs: readonly [ReconciledLeg, ReconciledLeg]): {
  gross: string;
  margin: string;
  net: string | null;
} {
  const n0 = legs[0].notionalUsd;
  const n1 = legs[1].notionalUsd;
  const m0 = legs[0].marginUsd;
  const m1 = legs[1].marginUsd;

  const grossVal = (n0 ?? 0) + (n1 ?? 0);
  const marginVal = (m0 ?? 0) + (m1 ?? 0);
  const hasNotional = n0 !== null || n1 !== null;
  const hasMargin = m0 !== null || m1 !== null;

  const q0 = legs[0].actualQty ?? legs[0].expectedQty;
  const q1 = legs[1].actualQty ?? legs[1].expectedQty;
  const bothBaseComparable =
    legs[0].actual !== null &&
    legs[1].actual !== null &&
    legs[0].exchange !== 'okx' &&
    legs[1].exchange !== 'okx';

  return {
    gross: hasNotional ? `$${fmtNum(grossVal, 2)}` : '—',
    margin: hasMargin ? `$${fmtNum(marginVal, 2)}` : '—',
    net: bothBaseComparable ? netBaseQuantity(q0, q1) : null,
  };
}

export interface RealizedCashLedgerSummary {
  ready: boolean;
  netTone: 'pos' | 'neg' | '';
  netText: string;
  breakdownText: string;
  windowText: string;
}

/**
 * 解析 30 天滚动主网永续现金账本实现损益（成交盈亏 + 资金费 − 真实手续费）。
 */
export function computeRealizedCashLedger(
  exchangeLedger: DeskPublicExchangeLedger | undefined,
  isEn = false
): RealizedCashLedgerSummary {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  const rp = exchangeLedger?.realized_pnl;
  if (!rp) {
    return {
      ready: false,
      netTone: '',
      netText: '—',
      breakdownText: tr('等待主网成交与资金费账本同步...', 'Waiting for live venue settlement sync...'),
      windowText: '—',
    };
  }
  const net = parseStrictFiniteNumber(rp.net_usd);
  const trading = parseStrictFiniteNumber(rp.trading_usd);
  const funding = parseStrictFiniteNumber(rp.funding_usd);
  const fees = parseStrictFiniteNumber(rp.fees_usd);
  if (net === null || trading === null || funding === null || fees === null) {
    return {
      ready: false,
      netTone: '',
      netText: '—',
      breakdownText: tr('账本字段格式异常', 'Malformed settlement ledger payload'),
      windowText: '—',
    };
  }
  const venues = (rp.venues ?? []).map((v) => String(v).toUpperCase()).join(' + ') || '—';
  return {
    ready: true,
    netTone: net > 0 ? 'pos' : net < 0 ? 'neg' : '',
    netText: fmtSignedUsd(net, 4),
    breakdownText: isEn
      ? `Trading ${fmtSignedUsd(trading, 4)} · Funding ${fmtSignedUsd(funding, 4)} · Fees −$${fmtNum(Math.abs(fees), 4)}`
      : `平仓盈亏 ${fmtSignedUsd(trading, 4)} · 资金费 ${fmtSignedUsd(funding, 4)} · 手续费 −$${fmtNum(Math.abs(fees), 4)}`,
    windowText: `${venues} · ${fmtDateTime(rp.start_ms)} → ${fmtDateTime(rp.through_ms)}`,
  };
}

export interface StrategyStatusPresentation {
  code:
    | 'running'
    | 'running_guarded'
    | 'unconfirmed'
    | 'draining'
    | 'paused'
    | 'loss_tripped'
    | 'node_offline'
    | 'pool_blocked'
    | 'risk_suspended'
    | 'paper_mode';
  tone: 'pos' | 'warn' | 'neg' | 'muted';
  label: string;
  reason: string;
  resolution?: string | null;
  globalRestrictions: string;
}

/** 汇总当前快照中作用于该实例的全局限制和交易所隔离原因。 */
function strategyRestrictions(
  item: InstanceLiveMonitorView,
  state: SharedTelemetryStateView | undefined,
  isEn: boolean
) {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  const risk = state?.risk;
  const isolated = new Set((risk?.isolated_venues ?? []).map((v) => v.toLowerCase()));
  const boundEx = (item.bound_exchanges ?? []).map((v) => v.toLowerCase());
  const hitIsolated = boundEx.filter((v) => isolated.has(v));

  const restrictions: string[] = [];
  if (risk?.circuit_breaker_active) {
    restrictions.push(tr('全局紧急熔断生效中', 'Global circuit breaker active'));
  }
  if (state?.stats?.engine_paused) {
    restrictions.push(tr('全局引擎已暂停', 'Global engine paused'));
  }
  if (hitIsolated.length > 0) {
    restrictions.push(
      tr(
        `关联交易所已隔离 (${hitIsolated.join(', ').toUpperCase()})`,
        `Bound venue isolated (${hitIsolated.join(', ').toUpperCase()})`
      )
    );
  }
  return { globalRestrictions: restrictions.join(' · '), hasRestriction: restrictions.length > 0 };
}

/** 依据实例状态码展示执行结果，状态码缺失时仅从快照识别限制，不把节点在线当作策略正在运行。 */
export function resolveStrategyStatusPresentation(
  item: InstanceLiveMonitorView,
  state: SharedTelemetryStateView | undefined,
  isEn = false
): StrategyStatusPresentation {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  const { globalRestrictions, hasRestriction } = strategyRestrictions(item, state, isEn);
  const code = item.status_code;
  const reason = isEn ? item.status_reason_en : item.status_reason_zh;
  const resolution = isEn ? item.status_resolution_en : item.status_resolution_zh;

  if (item.loss_guard_tripped || code === 'loss_guard_tripped') {
    return {
      code: 'loss_tripped', tone: 'neg', label: tr('亏损保护已停机', 'Loss Guard Tripped'),
      reason: reason || item.loss_guard_reason || tr('触达策略最大亏损红线，已自动停机保护', 'Max loss cap breached'),
      resolution:
        resolution ||
        tr(
          '核对「已平仓历史」确认亏损原因；要恢复运行请点击「启用策略」（会自动重置本轮止损基线）',
          'Review Closed History; click Start Strategy to re-enable and reset loss-guard baseline'
        ),
      globalRestrictions,
    };
  }
  if (!item.enabled || code === 'manually_stopped') {
    return {
      code: 'paused', tone: 'muted', label: tr('已停用', 'Stopped'),
      reason: reason || tr('策略处于停用状态，不会发送新订单', 'Strategy is disabled'),
      resolution:
        resolution ||
        tr(
          '需要恢复运行请点击「启用策略」；不再使用可在策略列表中点击「删除」',
          'Click Start Strategy to resume, or delete it from the Strategies list if unused'
        ),
      globalRestrictions,
    };
  }
  if (code === 'risk_suspended' || (!code && hasRestriction)) {
    return {
      code: 'risk_suspended', tone: 'neg', label: tr('风控挂起', 'Risk Suspended'),
      reason: reason || globalRestrictions || tr('已暂停开仓', 'New entries suspended'),
      resolution:
        resolution ||
        tr(
          '请先解除全局熔断/交易所隔离，或停用冲突策略后系统会自动恢复',
          'Resolve global kill-switch, venue isolation, or account conflict to resume automatically'
        ),
      globalRestrictions,
    };
  }
  if (item.node_online === false) {
    return {
      code: 'node_offline', tone: 'warn', label: tr('节点离线待接管', 'Worker Offline'),
      reason: reason || tr('执行节点未在线，等待接管', 'Waiting for an online worker'),
      resolution:
        resolution ||
        tr(
          '前往「集群节点」检查对应 Worker 服务状态并等待在线节点接管租约',
          'Check worker health on Fleet Nodes page and wait for lease failover'
        ),
      globalRestrictions,
    };
  }
  if (item.pause_new_orders || code === 'paused_new_orders') {
    return {
      code: 'draining', tone: 'warn', label: tr('暂停新单', 'Close-Only'),
      reason: reason || tr('禁止开立新仓，仅监控并收敛既有对冲持仓', 'New entries paused, managing exits only'),
      resolution:
        resolution ||
        tr(
          '确认持仓清空后：继续运行请点击「恢复开新单」；不再运行请点击「仅停用策略」',
          'Once flat, click Resume New Orders to continue or Stop Only to shut down'
        ),
      globalRestrictions,
    };
  }
  if (item.stage === 'shadow_paper' || item.stage === 'backtest') {
    return {
      code: 'paper_mode', tone: 'warn', label: tr('影子模拟运行', 'Shadow Paper'),
      reason: tr('实时行情演算与虚拟撮合，不向交易所发送真实订单', 'Live market feed with simulated fills'),
      resolution: tr(
        '仅用于观测验证，如需实盘请先完成样本外校准并切换至小额验证阶段',
        'Observation only; complete OOS calibration before switching to CanaryLive'
      ),
      globalRestrictions,
    };
  }
  if (code === 'running_guarded') {
    return {
      code, tone: 'warn', label: tr('运行受限', 'Running (Guarded)'),
      reason: reason || tr('运行中，受风控或配额限制', 'Running under risk or quota limits'),
      resolution:
        resolution ||
        tr(
          '核对币对重叠、深度或延迟提示；冲突解除且无新拦截后自动恢复绿灯',
          'Check pair overlap, liquidity, or RTT notice; clears automatically once resolved'
        ),
      globalRestrictions,
    };
  }
  if (code === 'running') {
    return {
      code: 'running', tone: 'pos', label: tr('实盘运行中', 'Live Running'),
      reason: tr('正实时扫描价差并受事前风控保护执行', 'Scanning live books under pre-trade risk guards'),
      resolution: null,
      globalRestrictions,
    };
  }
  return {
    code: 'unconfirmed', tone: 'muted', label: tr('状态待确认', 'Unconfirmed'),
    reason: reason || tr('已启用，等待确认执行状态', 'Enabled, awaiting execution status'),
    resolution: tr('请稍候刷新或检查 Worker 节点心跳状态', 'Refresh shortly or check worker heartbeats'),
    globalRestrictions,
  };
}
