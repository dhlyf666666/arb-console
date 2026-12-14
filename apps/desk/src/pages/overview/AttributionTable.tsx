import { useMemo, useState } from 'react';
import { PnlAmount, parseStrictFiniteNumber, useI18n, type PnlWaterfallSnapshot } from '@arb/web-core';

type Dimension = 'strategy' | 'symbol' | 'exchange';

/** 分别排列每个维度的净盈亏，保持原始金额，未同步项放在末尾。 */
function rankedRows(dimension: Dimension, values?: Record<string, string | number>) {
  return Object.entries(values ?? {})
    .map(([name, value]) => ({ name, dimension, net: parseStrictFiniteNumber(value) }))
    .sort((a, b) => (b.net ?? -Infinity) - (a.net ?? -Infinity));
}

/** 展示已选维度的归因明细。全部视图按维度分组，各分组共享同一批损益。 */
export function AttributionTable({ snapshot }: { snapshot?: PnlWaterfallSnapshot }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<Dimension | 'all'>('all');
  const dimensions = [
    ['all', t('全部维度', 'All')],
    ['strategy', t('按策略', 'Strategy')],
    ['symbol', t('按币对', 'Pair')],
    ['exchange', t('按交易所', 'Exchange')],
  ] as const;
  const labels = {
    strategy: t('按套利策略', 'Strategy'),
    symbol: t('按交易币对', 'Trading pair'),
    exchange: t('按交易所', 'Exchange'),
  };
  const rows = useMemo(() => [
    ...rankedRows('strategy', snapshot?.by_strategy),
    ...rankedRows('symbol', snapshot?.by_symbol),
    ...rankedRows('exchange', snapshot?.by_exchange),
  ], [snapshot?.by_strategy, snapshot?.by_symbol, snapshot?.by_exchange]);
  const visible = selected === 'all' ? rows : rows.filter(row => row.dimension === selected);
  return (
    <section className="panel">
      <div className="panel-header">
        <h2 className="panel-title">{t('多维净利润归因榜', 'Net PnL Attribution')}</h2>
        <div id="seg-attr-dim" className="segmented" role="group" aria-label={t('统计维度', 'Dimension')}>
          {dimensions.map(([dimension, label]) => (
            <button type="button" key={dimension} aria-pressed={selected === dimension}
              className={selected === dimension ? 'seg-btn is-active' : 'seg-btn'}
              onClick={() => setSelected(dimension)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="attribution-table">
          <thead>
            <tr>
              <th>{t('统计维度', 'Dimension')}</th>
              <th>{t('名称', 'Name')}</th>
              <th className="amount">{t('累计净盈亏 (USD)', 'Net PnL (USD)')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ name, dimension, net }) => (
              <tr key={`${dimension}:${name}`}>
                <td><span className="tag">{labels[dimension]}</span></td>
                <td><strong>{name}</strong></td>
                <td className="mono amount">
                  <strong><PnlAmount value={net} /></strong>
                </td>
              </tr>
            ))}
            {!visible.length && (
              <tr><td colSpan={3} className="muted">{t('暂无该维度的归因数据', 'No attribution data yet')}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
