/**
 * 观测台合约强平距离、保证金占用与双腿价差/资金费敞口只读单页（`desk-derivatives`）：
 * 对齐 `HedgedPosition`（`base_qty`, `notional_usd`, `entry_spot_price`, `current_spot_price`, `entry_perp_price`, `current_perp_price`, `net_pnl_usd`, `current_apr_pct`, `distance_to_liq_pct`）。
 */

import React, { useMemo } from 'react';
import {
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  hedgeTotals,
  liquidationDistance,
  reconcileLivePositions,
  trimQuantityZeros,
  useI18n,
} from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function DerivativesRiskPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const reconciled = useMemo(
    () =>
      reconcileLivePositions(state?.positions, state?.wallets, state?.exchange_ledger, isEn),
    [state?.positions, state?.wallets, state?.exchange_ledger, isEn]
  );

  const labelMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of state?.strategy_labels ?? []) {
      m.set(s.instance_id, s.name);
    }
    return m;
  }, [state?.strategy_labels]);

  const sortedRows = useMemo(() => {
    const decorated = reconciled.groups.map((grp) => {
      const legDists = grp.legs
        .map((l) => liquidationDistance(l.actual))
        .filter((d): d is number => d !== null);
      const fallbackDist =
        grp.position.distance_to_liq_pct != null
          ? Number(grp.position.distance_to_liq_pct)
          : null;
      const minVenueDist = legDists.length
        ? Math.min(...legDists)
        : fallbackDist !== null && Number.isFinite(fallbackDist)
          ? fallbackDist
          : null;
      return { grp, minVenueDist };
    });

    return decorated.sort((a, b) => {
      const aBreach = a.minVenueDist !== null && a.minVenueDist <= 0;
      const bBreach = b.minVenueDist !== null && b.minVenueDist <= 0;
      if (aBreach !== bBreach) return aBreach ? -1 : 1;
      if (a.minVenueDist !== null && b.minVenueDist !== null) {
        return a.minVenueDist - b.minVenueDist;
      }
      if (a.minVenueDist !== null) return -1;
      if (b.minVenueDist !== null) return 1;
      return 0;
    });
  }, [reconciled.groups]);

  const breachedUnmatched = useMemo(
    () =>
      reconciled.unmatched.filter((p) => {
        const d = liquidationDistance(p);
        return d !== null && d <= 0;
      }),
    [reconciled.unmatched]
  );

  const breachedCount =
    sortedRows.filter((r) => r.minVenueDist !== null && r.minVenueDist <= 0).length +
    breachedUnmatched.length;

  return (
    <section id="view-desk-derivatives" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {breachedCount > 0 ? (
        <div id="derivatives-liq-breach-banner" className="alert-banner tone-neg" role="alert">
          <div>
            <strong>{t('严重强平击穿告警：', 'CRITICAL LIQUIDATION BREACH: ')}</strong>
            <span>
              {t(
                `检测到 ${breachedCount} 笔永续合约仓位标记价格已触及或击穿强平线（强平距离 <= 0%），已置顶高亮告警！`,
                `${breachedCount} perpetual leg(s) have reached or breached liquidation price (distance <= 0%) and are pinned to the top!`
              )}
            </span>
          </div>
        </div>
      ) : null}

      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">
            {t('在途对冲组合强平安全边际与未关联实仓核对', 'Hedged Portfolio Liquidation Margin & Reconciliation')}
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('币对 / 建仓策略', 'Pair / Strategy')}</th>
                <th>{t('数量 / 名义总值 / 保证金 / 净敞口', 'Qty / Gross / Margin / Net')}</th>
                <th>{t('双腿进场 → 当前价格 / 净盈亏', 'Entry → Current / Net PnL')}</th>
                <th>{t('最小强平距离 / 年化 APR', 'Min Liq Dist / APR')}</th>
                <th>{t('账本核对', 'Verification')}</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map(({ grp, minVenueDist }) => {
                const totals = hedgeTotals(grp.legs);
                const isBreached = minVenueDist !== null && minVenueDist <= 0;
                const isDangerNear = minVenueDist !== null && minVenueDist > 0 && minVenueDist < 5;
                const ownerLabel = (grp.position.opening_strategy_ids ?? [])
                  .map((id) => labelMap.get(id) || id)
                  .join(', ');

                return (
                  <tr
                    key={grp.position.id}
                    data-liq-breached={isBreached ? 'true' : undefined}
                    style={
                      isBreached
                        ? { background: 'var(--accent-red-soft)' }
                        : undefined
                    }
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{grp.position.symbol}</strong>
                        {isBreached ? (
                          <span className="tag tag-negative">
                            {t('强平击穿告警', 'LIQUIDATION BREACH')}
                          </span>
                        ) : null}
                      </div>
                      <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                        {ownerLabel || t('未归属', 'Unassigned')}
                      </div>
                    </td>
                    <td className="mono">
                      {trimQuantityZeros(grp.position.base_qty)} · {totals.gross} · {totals.margin} ·{' '}
                      {totals.net ?? '—'}
                    </td>
                    <td className="mono">
                      L:{fmtUsd(grp.position.entry_spot_price, 4)}→{fmtUsd(grp.position.current_spot_price, 4)} ·{' '}
                      S:{fmtUsd(grp.position.entry_perp_price, 4)}→{fmtUsd(grp.position.current_perp_price, 4)} ·{' '}
                      <span className={Number(grp.position.net_pnl_usd ?? 0) >= 0 ? 'pos' : 'neg'}>
                        {fmtSignedUsd(grp.position.net_pnl_usd, 4)}
                      </span>
                    </td>
                    <td className="mono">
                      <span className={isBreached ? 'neg' : isDangerNear ? 'warn-text' : ''}>
                        {minVenueDist !== null ? `${fmtNum(minVenueDist, 2)}%` : '—'}
                      </span>
                      {grp.position.current_apr_pct != null
                        ? ` · ${fmtNum(grp.position.current_apr_pct, 2)}% APR`
                        : ''}
                    </td>
                    <td>
                      <span className={`tag tag-${isBreached ? 'negative' : grp.groupCheck[0]}`}>
                        {isBreached
                          ? t('强平线已击穿', 'Liq Breached')
                          : grp.groupCheck[1]}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {reconciled.unmatched.length > 0 ? (
                <tr>
                  <td colSpan={5} className={breachedUnmatched.length > 0 ? 'neg' : 'warn-text'}>
                    {t(`未关联实仓 · ${reconciled.unmatched.length} 笔`, `Unmatched live positions · ${reconciled.unmatched.length}`)}
                  </td>
                </tr>
              ) : null}
              {sortedRows.length === 0 && reconciled.unmatched.length === 0 ? (
                <tr>
                  <td colSpan={5} className="muted">
                    {t('当前暂无在途对冲持仓', 'No open hedged positions')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
