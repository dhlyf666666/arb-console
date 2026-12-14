/**
 * 观测台 OMS 碎币余额观测、三角套利发现路径与成交 CSV 只读导出单页（`desk-oms`）：
 * 对齐顶层 `state.dust`（`DustItemView`）与 `state.discovered_triangles`（`TriangularCycleConfig`）。
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  RecordStatus,
  fmtDateTime,
  PnlAmount,
  fmtUsd,
  trimQuantityZeros,
  useI18n,
} from '@arb/web-core';
import { deskApiFetch, type DeskApiClientConfig } from '../../api/deskHttpClient';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function OmsExportPage({
  initialTab,
  state,
  apiConfig,
  onToast,
}: {
  initialTab?: string;
  state: DeskStatePayload | null;
  apiConfig: DeskApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [tab, setTab] = useState<'executions' | 'dust' | 'triangles'>(
    (initialTab as 'executions' | 'dust' | 'triangles') || 'executions'
  );
  const [execFilter, setExecFilter] = useState('all');

  useEffect(() => {
    if (initialTab === 'executions' || initialTab === 'dust' || initialTab === 'triangles') {
      setTab(initialTab);
    }
  }, [initialTab]);

  const filteredExecs = useMemo(() => {
    const list = state?.recent_executions ?? [];
    if (execFilter === 'all') return list;
    return list.filter((e) => e.status === execFilter);
  }, [state?.recent_executions, execFilter]);

  const exportCsv = async () => {
    try {
      const csvText = await deskApiFetch<string>(
        apiConfig,
        '/api/desk/export/executions.csv'
      );
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `arbitrageos-executions-${Date.now()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      onToast(t('成交流水 CSV 对账单已导出', 'Executions CSV exported'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-desk-oms" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="segmented" role="tablist">
          {(
            [
              ['executions', t('成交流水', 'Executions')],
              ['dust', `${t('碎币余额', 'Dust Balances')} (${state?.dust?.length ?? 0})`],
              ['triangles', `${t('三角套利路径', 'Triangular Routes')} (${state?.discovered_triangles?.length ?? 0})`],
            ] as const
          ).map(([k, labelTxt]) => (
            <button
              key={k}
              id={`desk-oms-tab-${k}`}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`seg-btn ${tab === k ? 'is-active' : ''}`}
              onClick={() => setTab(k)}
            >
              {labelTxt}
            </button>
          ))}
        </div>

        <button type="button" className="btn btn-xs btn-primary" onClick={exportCsv}>
          {t('导出 CSV 对账单', 'Export CSV')}
        </button>
      </div>

      {tab === 'executions' ? (
        <div className="panel">
          <div className="panel-header">
            <div id="seg-exec-filter" className="segmented">
              {[
                ['all', t('全部状态', 'All')],
                ['filled', t('已成交', 'Filled')],
                ['rolled_back', t('回滚成功', 'Rolled Back')],
                ['rollback_failed', t('回滚失败', 'Rollback Failed')],
                ['rejected_by_risk', t('风控拒绝', 'Risk Rejected')],
              ].map(([k, labelTxt]) => (
                <button
                  key={k}
                  type="button"
                  className={`seg-btn ${execFilter === k ? 'is-active' : ''}`}
                  onClick={() => setExecFilter(k)}
                >
                  {labelTxt}
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('执行结果', 'Outcome')}</th>
                  <th>{t('摘要', 'Summary')}</th>
                  <th>{t('净盈亏', 'Realized PnL')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredExecs.length > 0 ? (
                  filteredExecs.map((ex) => (
                    <tr key={ex.execution_id}>
                      <td className="mono muted">{fmtDateTime(ex.timestamp_ms)}</td>
                      <td>
                        <RecordStatus value={ex.status} />
                      </td>
                      <td>{ex.summary || ex.strategy}</td>
                      <td className="mono"><PnlAmount value={ex.realized_pnl_usd} /></td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('暂无匹配状态的执行流水', 'No matching execution rows')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'dust' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('交易所', 'Venue')}</th>
                  <th>{t('币种', 'Asset')}</th>
                  <th>{t('残余碎币数量', 'Dust Qty')}</th>
                  <th>{t('估算金额', 'Estimated USD')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.dust ?? []).length > 0 ? (
                  (state?.dust ?? []).map((d) => (
                    <tr key={`${d.exchange}-${d.asset}`}>
                      <td className="mono">{d.exchange.toUpperCase()}</td>
                      <td>{d.asset}</td>
                      <td className="mono">{trimQuantityZeros(d.dust_qty)}</td>
                      <td className="mono">{fmtUsd(d.estimated_usd ?? 0, 4)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('当前无残余现货碎币记录', 'No spot dust balances')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'triangles' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('环路标识', 'Cycle Name')}</th>
                  <th>{t('计价锚定币', 'Anchor Quote')}</th>
                  <th>{t('三腿闭环交易对', '3-Leg Trading Pairs')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.discovered_triangles ?? []).length > 0 ? (
                  (state?.discovered_triangles ?? []).map((tr) => (
                    <tr key={`${tr.name}-${tr.leg1_symbol}-${tr.leg2_symbol}-${tr.leg3_symbol}`}>
                      <td className="mono">
                        <strong>{tr.name}</strong>
                      </td>
                      <td className="mono">{tr.quote_asset}</td>
                      <td className="mono">
                        {tr.leg1_symbol} → {tr.leg2_symbol} → {tr.leg3_symbol}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
                      {t('等待自动发现三角闭环路径...', 'No triangular cycles discovered yet')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
