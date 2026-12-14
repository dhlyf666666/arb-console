/**
 * 永续资金费率与跨所利差矩阵单页（`adm-funding`）：按交易所真实结算周期（Hyperliquid 1h / CEX 8h）精确换算年化 APR。
 */

import React from 'react';
import {
  computeAnnualizedFundingPct,
  fmtNum,
  fmtTime,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import type { DashboardStatePayload } from '../../types/domain';

export default function FundingPage({
  state,
}: {
  state: DashboardStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const rows = state?.funding ?? [];

  return (
    <section id="view-adm-funding" className="panel">
      <div className="panel-header">
        <h3 className="panel-title">{t('六所永续合约实时资金费率与折合年化收益率', 'Live Perpetual Funding Rates & Annualized APR')}</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('交易所', 'Exchange')}</th>
              <th>{t('合约币对', 'Symbol')}</th>
              <th>{t('单次资金费率', 'Funding Rate')}</th>
              <th>{t('折合年化 APR', 'Annualized APR')}</th>
              <th>{t('下次结算时间', 'Next Settlement')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length > 0 ? (
              rows.map((f) => {
                const rawRate = parseStrictFiniteNumber(f.funding_rate);
                const apr = computeAnnualizedFundingPct(f);
                return (
                  <tr key={`${f.exchange}-${f.symbol}`}>
                    <td className="mono">
                      <strong>{f.exchange.toUpperCase()}</strong>
                    </td>
                    <td className="mono">{f.symbol}</td>
                    <td className="mono">
                      {rawRate !== null ? `${fmtNum(rawRate * 100, 4)}%` : '—'}
                    </td>
                    <td className={`mono ${(apr ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                      {apr !== null ? `${fmtNum(apr, 2)}%` : '—'}
                    </td>
                    <td className="mono muted">{fmtTime(f.next_funding_time_ms)}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5} className="muted">
                  {t('等待永续资金费率推送...', 'Waiting for live funding rate ticks...')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
