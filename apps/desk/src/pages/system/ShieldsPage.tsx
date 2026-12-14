/**
 * 观测台稳定币脱锚护盾、单所隔离状态、风控拒单与告警流水只读单页（`desk-shields`）。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';
import { fmtDateTime } from '@arb/web-core';

/**
 * 推导观测台风控状态摘要：快照尚未同步完成时严禁误报健康或脱锚，已隔离交易所按实际名单返回。
 */
export function evaluateDeskShieldStatus(
  risk: DeskStatePayload['risk'],
  isEn = false
): {
  synced: boolean;
  pegLabel: string;
  pegTone: 'positive' | 'negative' | 'warning';
  isolatedVenues: string[];
} {
  const tr = (zh: string, en: string) => (isEn ? en : zh);
  if (!risk || typeof risk.stablecoin_peg_healthy !== 'boolean') {
    return {
      synced: false,
      pegLabel: tr('待同步', 'Pending Sync'),
      pegTone: 'warning',
      isolatedVenues: [],
    };
  }
  return {
    synced: true,
    pegLabel: risk.stablecoin_peg_healthy
      ? tr('锚定正常', 'Peg Healthy')
      : tr('脱锚告警', 'Depeg Alert'),
    pegTone: risk.stablecoin_peg_healthy ? 'positive' : 'negative',
    isolatedVenues: (risk.isolated_venues ?? []).map((v) => v.toUpperCase()),
  };
}

export default function ShieldsPage({
  initialTab,
  state,
}: {
  initialTab?: string;
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [tab, setTab] = useState<'alerts' | 'rejects' | 'status'>(
    (initialTab as 'alerts' | 'rejects' | 'status') || 'alerts'
  );

  useEffect(() => {
    if (initialTab === 'alerts' || initialTab === 'rejects' || initialTab === 'status') {
      setTab(initialTab);
    }
  }, [initialTab]);

  const shield = evaluateDeskShieldStatus(state?.risk, isEn);

  return (
    <section id="view-desk-shields" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="segmented" role="tablist">
        {(
          [
            ['alerts', `${t('告警历史', 'Alerts')} (${state?.alerts?.length ?? 0})`],
            ['rejects', `${t('风控拒单', 'Risk Rejections')} (${state?.risk?.recent_rejections?.length ?? 0})`],
            ['status', t('风控状态', 'Risk Status')],
          ] as const
        ).map(([k, labelTxt]) => (
          <button
            key={k}
            id={`desk-shields-tab-${k}`}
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

      {tab === 'alerts' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Time')}</th>
                  <th>{t('级别', 'Severity')}</th>
                  <th>{t('告警内容', 'Message')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.alerts ?? []).length > 0 ? (
                  (state?.alerts ?? []).map((a) => (
                    <tr key={a.id}>
                      <td className="mono muted">{fmtDateTime(a.timestamp_ms)}</td>
                      <td>
                        <span className="tag tag-warning">{a.severity}</span>
                      </td>
                      <td>{a.message}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
                      {t('暂无系统风控告警记录', 'No risk alerts recorded')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'rejects' ? (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('拦截时间', 'Time')}</th>
                  <th>{t('路径', 'Route')}</th>
                  <th>{t('风控拦截原因', 'Rejection Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {(state?.risk?.recent_rejections ?? []).length > 0 ? (
                  (state?.risk?.recent_rejections ?? []).map((r) => (
                    <tr key={`${r.timestamp_ms}-${r.route_key || r.symbol || ''}-${r.reason}`}>
                      <td className="mono muted">{fmtDateTime(r.timestamp_ms)}</td>
                      <td className="mono">{r.route_key || '—'}</td>
                      <td>{r.reason}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="muted">
                      {t('暂无风控拒单拦截记录', 'No risk rejections')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'status' ? (
        <div id="shields-grid" className="grid-2">
          <div className="kpi-card">
            <span className="kpi-label">{t('稳定币锚定健康护盾', 'Stablecoin Peg Shield')}</span>
            <div>
              <span className={`tag tag-${shield.pegTone}`}>{shield.pegLabel}</span>
            </div>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">{t('当前已风控隔离交易所', 'Isolated Exchanges')}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {!shield.synced ? (
                <span className="tag tag-warning">{t('待同步', 'Pending Sync')}</span>
              ) : shield.isolatedVenues.length > 0 ? (
                shield.isolatedVenues.map((ex) => (
                  <span key={ex} className="tag tag-negative mono">
                    {ex}
                  </span>
                ))
              ) : (
                <span className="tag tag-positive">{t('暂无隔离交易所', 'None Isolated')}</span>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
