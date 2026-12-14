/**
 * 最高风控天花板、单所紧急隔离、稳定币脱锚护盾与拒单审计单页（`adm-ceiling`）：
 * 对齐 `GET/PUT /api/admin/risk/ceiling`（全量 `MasterRiskCeiling` + `expected_version`）、`POST /api/admin/risk/isolate-venue` 与 `POST /api/admin/alerts/ack`。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
  type MasterRiskCeiling,
} from '../../types/domain';

export default function RiskCeilingIsolationPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onResetCircuitBreaker,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onResetCircuitBreaker: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const risk = state?.risk;
  const snapCeiling = risk?.master_ceiling;

  const [ceilOrder, setCeilOrder] = useState(String(snapCeiling?.ceiling_max_order_usd ?? 5000));
  const [ceilExp, setCeilExp] = useState(String(snapCeiling?.ceiling_max_exposure_usd ?? 50000));
  const [ceilDrawdown, setCeilDrawdown] = useState(
    String(snapCeiling?.ceiling_max_daily_drawdown_usd ?? 2500)
  );
  const [maxRationalSpread, setMaxRationalSpread] = useState(
    String(snapCeiling?.max_rational_spread_bps ?? 500)
  );
  const [depegBps, setDepegBps] = useState(
    String(snapCeiling?.max_stablecoin_depeg_bps ?? 60)
  );
  const [volBreakerBps, setVolBreakerBps] = useState(
    String(
      snapCeiling?.volatility_breaker_bps_per_sec ??
        snapCeiling?.max_volatility_bps_per_sec ??
        120
    )
  );
  const [expectedVersion, setExpectedVersion] = useState<number>(
    snapCeiling?.expected_version ?? state?.stats?.config_version ?? 1
  );
  const [busy, setBusy] = useState(false);

  const loadCeiling = useCallback(async () => {
    try {
      const res = await adminApiFetch<{
        ceiling?: MasterRiskCeiling;
        master_ceiling?: MasterRiskCeiling;
      } & Partial<MasterRiskCeiling>>(apiConfig, '/api/admin/risk/ceiling');
      const c = res.ceiling ?? res.master_ceiling ?? (res.ceiling_max_order_usd != null ? (res as MasterRiskCeiling) : null);
      if (!c) return;
      setCeilOrder(String(c.ceiling_max_order_usd));
      setCeilExp(String(c.ceiling_max_exposure_usd));
      setCeilDrawdown(String(c.ceiling_max_daily_drawdown_usd));
      setMaxRationalSpread(String(c.max_rational_spread_bps));
      setDepegBps(String(c.max_stablecoin_depeg_bps));
      setVolBreakerBps(
        String(c.volatility_breaker_bps_per_sec ?? c.max_volatility_bps_per_sec ?? 120)
      );
      if (typeof c.expected_version === 'number') {
        setExpectedVersion(c.expected_version);
      }
    } catch {
      // 回退至实时快照中的 risk.master_ceiling
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadCeiling();
  }, [loadCeiling]);

  const isolated = new Set((risk?.isolated_venues ?? []).map((v) => v.toLowerCase()));

  const saveCeiling = async (e: React.FormEvent) => {
    e.preventDefault();
    const ord = parseStrictFiniteNumber(ceilOrder);
    const exp = parseStrictFiniteNumber(ceilExp);
    const dd = parseStrictFiniteNumber(ceilDrawdown);
    const spread = parseStrictFiniteNumber(maxRationalSpread);
    const depeg = parseStrictFiniteNumber(depegBps);
    const vol = parseStrictFiniteNumber(volBreakerBps);

    if (
      ord === null ||
      ord <= 0 ||
      exp === null ||
      exp <= 0 ||
      dd === null ||
      dd <= 0 ||
      spread === null ||
      spread <= 0 ||
      depeg === null ||
      depeg <= 0 ||
      vol === null ||
      vol <= 0
    ) {
      onToast(t('最高风控天花板所有阈值均须为正数', 'All master risk ceiling limits must be positive numbers'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/risk/ceiling', {
        method: 'PUT',
        body: JSON.stringify({
          ceiling_max_order_usd: ord,
          ceiling_max_exposure_usd: exp,
          ceiling_max_daily_drawdown_usd: dd,
          max_rational_spread_bps: spread,
          max_stablecoin_depeg_bps: depeg,
          volatility_breaker_bps_per_sec: vol,
          max_volatility_bps_per_sec: vol,
          expected_version: expectedVersion,
        }),
      });
      onToast(t('SuperAdmin 最高风控硬顶天花板已更新', 'Master risk ceiling updated'));
      onRefresh();
      await loadCeiling();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const toggleIsolateVenue = async (ex: ExchangeId, shouldIsolate: boolean) => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/risk/isolate-venue', {
        method: 'POST',
        body: JSON.stringify({ exchange: ex, isolated: shouldIsolate }),
      });
      onToast(
        shouldIsolate
          ? t(`已紧急隔离交易所 ${ex.toUpperCase()}（阻断新发单）`, `Isolated ${ex.toUpperCase()}`)
          : t(`已解除 ${ex.toUpperCase()} 风控隔离`, `Restored ${ex.toUpperCase()}`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const ackAllAlerts = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/alerts/ack', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已确认未读风控告警', 'Risk alerts acknowledged'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-adm-ceiling" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {risk?.circuit_breaker_active ? (
        <div className="alert-banner tone-neg" role="alert">
          <span>
            <strong>{t('紧急熔断生效中：', 'Kill-Switch Active: ')}</strong>
            {risk.circuit_breaker_reason || t('新委托已冻结', 'New orders frozen')}
          </span>
          <button type="button" className="btn btn-xs btn-tinted" onClick={onResetCircuitBreaker}>
            {t('解除紧急熔断', 'Reset Kill-Switch')}
          </button>
        </div>
      ) : null}

      <form className="panel" onSubmit={saveCeiling}>
        <div className="panel-header">
          <h3 className="panel-title">{t('SuperAdmin 不可逾越最高风控天花板', 'SuperAdmin Immutable Master Risk Ceiling')}</h3>
          <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
            {busy ? t('更新中...', 'Updating...') : t('保存硬顶上限', 'Save Master Ceiling')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('单笔硬顶上限 (USD)', 'Hard Max Order (USD)')}</label>
            <input className="mono" type="number" value={ceilOrder} onChange={(e) => setCeilOrder(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('总敞口硬顶上限 (USD)', 'Hard Max Exposure (USD)')}</label>
            <input className="mono" type="number" value={ceilExp} onChange={(e) => setCeilExp(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('单日回撤硬顶上限 (USD)', 'Hard Max Daily Drawdown (USD)')}</label>
            <input className="mono" type="number" value={ceilDrawdown} onChange={(e) => setCeilDrawdown(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('反钓鱼理性差价上限 (bps)', 'Max Rational Spread (bps)')}</label>
            <input
              className="mono"
              type="number"
              value={maxRationalSpread}
              onChange={(e) => setMaxRationalSpread(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('稳定币脱锚熔断阈值 (bps)', 'Stablecoin Depeg Guard (bps)')}</label>
            <input className="mono" type="number" value={depegBps} onChange={(e) => setDepegBps(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('剧烈波动率断路阈值 (bps/s)', 'Volatility Breaker (bps/s)')}</label>
            <input
              className="mono"
              type="number"
              value={volBreakerBps}
              onChange={(e) => setVolBreakerBps(e.target.value)}
            />
          </div>
        </div>
      </form>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('单交易所故障紧急隔离舱壁', 'Per-Exchange Fault Isolation Bulkhead')}</h3>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {ALL_EXCHANGES.map((ex) => {
            const isIso = isolated.has(ex);
            return (
              <button
                key={ex}
                type="button"
                className={`btn ${isIso ? 'btn-danger' : ''}`}
                onClick={() => toggleIsolateVenue(ex, !isIso)}
              >
                {ex.toUpperCase()} · {isIso ? t('已隔离 (点击恢复)', 'Isolated (Restore)') : t('正常联通 (点击隔离)', 'Healthy (Isolate)')}
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('最近事前风控拦截审计记录', 'Recent Pre-Trade Risk Rejections')}</h3>
          <button type="button" className="btn btn-xs" onClick={ackAllAlerts}>
            {t('确认风控告警', 'Acknowledge Alerts')}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Time')}</th>
                <th>{t('币对 / 路径', 'Route')}</th>
                <th>{t('拦截原因', 'Rejection Reason')}</th>
              </tr>
            </thead>
            <tbody>
              {(risk?.recent_rejections ?? []).length > 0 ? (
                (risk?.recent_rejections ?? []).map((rej) => (
                  <tr key={`${rej.timestamp_ms}-${rej.route_key || rej.symbol || ''}-${rej.reason}`}>
                    <td className="mono muted">{fmtDateTime(rej.timestamp_ms)}</td>
                    <td className="mono">{rej.route_key || rej.symbol || '—'}</td>
                    <td>{rej.reason}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={3} className="muted">
                    {t('暂无事前风控拒单记录', 'No pre-trade risk rejections')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
