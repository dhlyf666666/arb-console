/**
 * 观测台毛利、基差收敛、返佣、资金费与摩擦成本净损益瀑布拆解只读单页（`desk-waterfall`）：
 * 严格使用 18 位定点 `BigInt` 精确十进制算术汇总 `gross_spread_usd`、`basis_convergence_usd`、
 * `funding_income_usd`、`maker_rebates_usd` 及 4 项摩擦成本，彻底消除漏算 `basis_convergence_usd` 与 IEEE-754 浮点累加漂移。
 */

import React, { useMemo } from 'react';
import {
  decimalToScaledBigInt,
  PnlAmount,
  scaledBigIntToDecimal,
  useI18n,
  type PnlWaterfallSnapshot,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';
import { AttributionTable } from './AttributionTable';

const WATERFALL_SCALE = 18;

function absBigInt(val: bigint): bigint {
  return val < 0n ? -val : val;
}

/**
 * 以 18 位定点 `BigInt` 精确计算损益瀑布各项归因小计；未水合缺失字段保持 `null`（渲染为 `'—'`，绝不伪造 `$0.0000`）。
 */
export function computeWaterfallTotals(wf?: PnlWaterfallSnapshot | null): {
  spreadAndBasisUsd: string | null;
  basisConvergenceUsd: string | null;
  fundingAndRebatesUsd: string | null;
  frictionCostsUsd: string | null;
  netRealizedUsd: string | null;
} {
  if (!wf) {
    return {
      spreadAndBasisUsd: null,
      basisConvergenceUsd: null,
      fundingAndRebatesUsd: null,
      frictionCostsUsd: null,
      netRealizedUsd: null,
    };
  }

  const grossSpread = decimalToScaledBigInt(wf.gross_spread_usd, WATERFALL_SCALE);
  const basisConv =
    wf.basis_convergence_usd !== undefined && wf.basis_convergence_usd !== null
      ? decimalToScaledBigInt(wf.basis_convergence_usd, WATERFALL_SCALE)
      : null;

  let spreadAndBasisScaled: bigint | null = null;
  if (grossSpread !== null && basisConv !== null) {
    spreadAndBasisScaled = grossSpread + basisConv;
  } else if (grossSpread !== null && wf.basis_convergence_usd === undefined) {
    spreadAndBasisScaled = grossSpread;
  } else if (basisConv !== null && wf.gross_spread_usd === undefined) {
    spreadAndBasisScaled = basisConv;
  }

  const funding = decimalToScaledBigInt(wf.funding_income_usd, WATERFALL_SCALE);
  const rebates = decimalToScaledBigInt(wf.maker_rebates_usd, WATERFALL_SCALE);
  const fundingAndRebatesScaled =
    funding !== null && rebates !== null ? funding + rebates : null;

  const costFields = [
    wf.taker_fees_usd,
    wf.slippage_cost_usd,
    wf.rollback_friction_usd,
    wf.borrow_interest_usd,
  ].map((v) => decimalToScaledBigInt(v, WATERFALL_SCALE));
  const allCostsHydrated = costFields.every((v): v is bigint => v !== null);
  let frictionCostsScaled: bigint | null = null;
  if (allCostsHydrated) {
    let magnitudeSum = 0n;
    for (const c of costFields) {
      magnitudeSum += absBigInt(c);
    }
    frictionCostsScaled = magnitudeSum === 0n ? 0n : -magnitudeSum;
  }

  const explicitNet = decimalToScaledBigInt(wf.net_realized_pnl_usd, WATERFALL_SCALE);
  const derivedNet =
    spreadAndBasisScaled !== null &&
    fundingAndRebatesScaled !== null &&
    frictionCostsScaled !== null
      ? spreadAndBasisScaled + fundingAndRebatesScaled + frictionCostsScaled
      : null;
  const netScaled = explicitNet ?? derivedNet;

  return {
    spreadAndBasisUsd:
      spreadAndBasisScaled !== null
        ? scaledBigIntToDecimal(spreadAndBasisScaled, WATERFALL_SCALE)
        : null,
    basisConvergenceUsd:
      basisConv !== null ? scaledBigIntToDecimal(basisConv, WATERFALL_SCALE) : null,
    fundingAndRebatesUsd:
      fundingAndRebatesScaled !== null
        ? scaledBigIntToDecimal(fundingAndRebatesScaled, WATERFALL_SCALE)
        : null,
    frictionCostsUsd:
      frictionCostsScaled !== null
        ? scaledBigIntToDecimal(frictionCostsScaled, WATERFALL_SCALE)
        : null,
    netRealizedUsd:
      netScaled !== null ? scaledBigIntToDecimal(netScaled, WATERFALL_SCALE) : null,
  };
}

export default function WaterfallPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const wf = state?.waterfall;
  const totals = useMemo(() => computeWaterfallTotals(wf), [wf]);

  return (
    <section id="view-desk-waterfall" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">
            {t('毛价差与基差收敛收益', 'Gross Spread & Basis Alpha')}
          </span>
          <div className="kpi-value">
            <PnlAmount value={totals.spreadAndBasisUsd} />
          </div>
          {totals.basisConvergenceUsd !== null ? (
            <div className="kpi-sub">
              {t('价差 ', 'Spread ')}
              <PnlAmount value={wf?.gross_spread_usd} /> · {t('基差收敛 ', 'Basis ')}
              <PnlAmount value={totals.basisConvergenceUsd} />
            </div>
          ) : null}
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {t('永续资金费与做市返佣', 'Funding & Maker Rebates')}
          </span>
          <div className="kpi-value">
            <PnlAmount value={totals.fundingAndRebatesUsd} />
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {t('手续费、滑点与回滚摩擦', 'Fees, Slippage & Rollback')}
          </span>
          <div className="kpi-value">
            <PnlAmount value={totals.frictionCostsUsd} />
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {t('归因净实现损益合计', 'Attributed Net Realized PnL')}
          </span>
          <div className="kpi-value">
            <PnlAmount value={totals.netRealizedUsd} />
          </div>
        </div>
      </div>
      <AttributionTable snapshot={wf} />
    </section>
  );
}
