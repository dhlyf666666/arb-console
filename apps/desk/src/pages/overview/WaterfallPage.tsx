/**
 * 观测台毛利、返佣、资金费与手续费净损益瀑布拆解只读单页（`desk-waterfall`）：
 * 严格读取 `state.waterfall`（`PnlWaterfallSnapshot`）及其 `by_strategy`/`by_exchange`/`by_symbol` 键值归因字典。
 */

import { AttributionTable } from './AttributionTable';
import React from 'react';
import { PnlAmount, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function WaterfallPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const wf = state?.waterfall;

  const funding = parseStrictFiniteNumber(wf?.funding_income_usd);
  const rebates = parseStrictFiniteNumber(wf?.maker_rebates_usd);
  const fees = [
    wf?.taker_fees_usd,
    wf?.slippage_cost_usd,
    wf?.rollback_friction_usd,
    wf?.borrow_interest_usd,
  ].map(parseStrictFiniteNumber);
  // 仅在拆分项齐全时显示合计，避免把尚未同步的金额显示为零。
  const income = funding === null || rebates === null ? null : funding + rebates;
  const costs = fees.every(value => value !== null) ? -Math.abs(fees.reduce((sum, value) => sum + value, 0)) : null;

  return (
    <section id="view-desk-waterfall" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('毛价差捕获收益', 'Gross Spread Alpha')}</span>
          <div className="kpi-value"><PnlAmount value={wf?.gross_spread_usd} /></div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('永续资金费与做市返佣', 'Funding & Maker Rebates')}</span>
          <div className="kpi-value"><PnlAmount value={income} /></div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('手续费、滑点与回滚摩擦', 'Fees, Slippage & Rollback')}</span>
          <div className="kpi-value"><PnlAmount value={costs} /></div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('归因净实现损益合计', 'Attributed Net Realized PnL')}</span>
          <div className="kpi-value"><PnlAmount value={wf?.net_realized_pnl_usd} /></div>
        </div>
      </div>
      <AttributionTable snapshot={wf} />
    </section>
  );
}
