/**
 * 观测台跨所永续合约资金费率与年化基差对比只读单页（`desk-funding`）：按真实结算周期推导年化 APR。
 */

import React from 'react';
import {
  computeAnnualizedFundingPct,
  fmtNum,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function FundingPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const rows = state?.funding ?? [];

  return (
    <section id="view-desk-funding" className="panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('交易所', 'Exchange')}</th>
              <th>{t('永续合约', 'Symbol')}</th>
              <th>{t('当前资金费率', 'Funding Rate')}</th>
              <th>{t('折合年化 APR', 'Annualized APR')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const rate = parseStrictFiniteNumber(f.funding_rate);
              const apr = computeAnnualizedFundingPct(f);
              return (
                <tr key={`${f.exchange}-${f.symbol}`}>
                  <td className="mono">
                    <strong>{f.exchange.toUpperCase()}</strong>
                  </td>
                  <td className="mono">{f.symbol}</td>
                  <td className="mono">{rate !== null ? `${fmtNum(rate * 100, 4)}%` : '—'}</td>
                  <td className={`mono ${(apr ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                    {apr !== null ? `${fmtNum(apr, 2)}%` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
