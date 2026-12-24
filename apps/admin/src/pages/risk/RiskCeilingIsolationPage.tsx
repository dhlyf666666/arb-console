/**
 * 最高风控天花板、单所紧急隔离、稳定币脱锚护盾与拒单审计单页（`adm-ceiling`）：
 * 对齐 `GET/PUT /api/admin/risk/ceiling`（全量 `MasterRiskCeiling` + `expected_version`）、`POST /api/admin/risk/isolate-venue` 与 `POST /api/admin/alerts/ack`。
 * 安全红线（Fail-Closed）：天花板配置拉取失败或尚未水合完成时展示明确错误告警横幅并硬锁禁用「保存硬顶上限」按钮，
 * 严禁用前端默认数字覆写 SuperAdmin 最高风控天花板。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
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
  onRequestConfirm,
  onResetCircuitBreaker,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onResetCircuitBreaker: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const risk = state?.risk;
  const snapCeiling = risk?.master_ceiling;

  const [ceilingHydrated, setCeilingHydrated] = useState(false);
  const [loadingCeiling, setLoadingCeiling] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [ceilOrder, setCeilOrder] = useState(String(snapCeiling?.ceiling_max_order_usd ?? ''));
  const [ceilExp, setCeilExp] = useState(String(snapCeiling?.ceiling_max_exposure_usd ?? ''));
  const [ceilDrawdown, setCeilDrawdown] = useState(
    String(snapCeiling?.ceiling_max_daily_drawdown_usd ?? '')
  );
  const [maxRationalSpread, setMaxRationalSpread] = useState(
    String(snapCeiling?.max_rational_spread_bps ?? '')
  );
  const [depegBps, setDepegBps] = useState(
    String(snapCeiling?.max_stablecoin_depeg_bps ?? '')
  );
  const [volBreakerBps, setVolBreakerBps] = useState(
    String(
      snapCeiling?.volatility_breaker_bps_per_sec ??
        snapCeiling?.max_volatility_bps_per_sec ??
        ''
    )
  );
  const [expectedVersion, setExpectedVersion] = useState<number>(
    snapCeiling?.expected_version ?? state?.stats?.config_version ?? 1
  );
  const [busy, setBusy] = useState(false);
  const [busyVenue, setBusyVenue] = useState<string | null>(null);

  const loadCeiling = useCallback(async () => {
    setLoadingCeiling(true);
    try {
      const res = await adminApiFetch<
        {
          ceiling?: MasterRiskCeiling;
          master_ceiling?: MasterRiskCeiling;
        } & Partial<MasterRiskCeiling>
      >(apiConfig, '/api/admin/risk/ceiling');
      const c =
        res.ceiling ??
        res.master_ceiling ??
        (res.ceiling_max_order_usd != null ? (res as MasterRiskCeiling) : null);
      if (!c) {
        setCeilingHydrated(false);
        setLoadError(
          t(
            '服务端返回的最高风控天花板字段为空，已锁定保存按钮',
            'Master risk ceiling payload missing from server response; saving is locked'
          )
        );
        return;
      }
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
      setCeilingHydrated(true);
      setLoadError(null);
    } catch (err) {
      setCeilingHydrated(false);
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCeiling(false);
    }
  }, [apiConfig, t]);

  useEffect(() => {
    void loadCeiling();
  }, [loadCeiling]);

  const isolated = new Set((risk?.isolated_venues ?? []).map((v) => v.toLowerCase()));
  const saveLocked = busy || loadingCeiling || !ceilingHydrated || loadError !== null;

  const saveCeiling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ceilingHydrated || loadError !== null) {
      onToast(
        t('最高风控天花板尚未成功加载，禁止覆写保存', 'Cannot save before master risk ceiling is loaded'),
        true
      );
      return;
    }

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
      onToast(
        t('最高风控天花板所有阈值均须为正数', 'All master risk ceiling limits must be positive numbers'),
        true
      );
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

  /**
   * 单交易所故障紧急隔离或恢复（`POST /api/admin/risk/isolate-venue`），强制二次确认与 `busyVenue` 互斥防连点锁。
   */
  const toggleIsolateVenue = async (ex: ExchangeId, shouldIsolate: boolean) => {
    if (busyVenue !== null) return;
    const exUpper = ex.toUpperCase();
    const ok = await onRequestConfirm(
      shouldIsolate
        ? {
            title: t(`确认紧急隔离交易所 ${exUpper}`, `Confirm Isolating Venue ${exUpper}`),
            subject: {
              label: t('目标隔离场所', 'Target Venue'),
              value: exUpper,
            },
            message: t(
              `隔离后事前风控将立即阻断所有发往 ${exUpper} 的新开仓委托（减仓与撤单逃生通道仍保留）。确定隔离吗？`,
              `Pre-trade risk will immediately block all new entry orders routed to ${exUpper} while keeping close/cancel escape channels open. Proceed?`
            ),
            consequence: t(
              '绑定该交易所的活跃策略将进入风控挂起态，请同步核查是否存在单边残腿敞口。',
              'Active strategies bound to this venue will be suspended by pre-trade risk guard.'
            ),
            confirmLabel: t(`确认隔离 ${exUpper}`, `Isolate ${exUpper}`),
            danger: true,
          }
        : {
            title: t(`确认解除 ${exUpper} 故障隔离`, `Confirm Restoring Venue ${exUpper}`),
            subject: {
              label: t('目标恢复场所', 'Target Venue'),
              value: exUpper,
            },
            message: t(
              `解除隔离后，绑定 ${exUpper} 且处于启用状态的策略实例将立即恢复正常路由评估与发单。请确认该所行情与接口已恢复正常。`,
              `Restoring ${exUpper} allows enabled strategies bound to it to resume normal order routing. Confirm venue health before proceeding.`
            ),
            confirmLabel: t(`确认恢复 ${exUpper}`, `Restore ${exUpper}`),
            danger: state?.stats?.execution_mode === 'live',
          }
    );
    if (!ok) return;

    setBusyVenue(ex);
    try {
      await adminApiFetch(apiConfig, '/api/admin/risk/isolate-venue', {
        method: 'POST',
        body: JSON.stringify({ exchange: ex, isolated: shouldIsolate }),
      });
      onToast(
        shouldIsolate
          ? t(`已紧急隔离交易所 ${exUpper}（阻断新发单）`, `Isolated ${exUpper}`)
          : t(`已解除 ${exUpper} 风控隔离`, `Restored ${exUpper}`)
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyVenue(null);
    }
  };

  const ackAllAlerts = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/alerts/ack', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已确认未读风控告警', 'Risk alerts acknowledged'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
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

      {loadError ? (
        <div className="alert-banner tone-neg" role="alert">
          <span>
            <strong>{t('风控天花板拉取失败（已硬锁禁止保存）：', 'Master Ceiling Fetch Failed (Save Locked): ')}</strong>
            {loadError}
          </span>
          <button type="button" className="btn btn-xs" onClick={() => void loadCeiling()}>
            {t('重试加载', 'Retry')}
          </button>
        </div>
      ) : null}

      <form className="panel" onSubmit={saveCeiling}>
        <div className="panel-header">
          <h3 className="panel-title">{t('SuperAdmin 不可逾越最高风控天花板', 'SuperAdmin Immutable Master Risk Ceiling')}</h3>
          <button type="submit" className="btn btn-xs btn-primary" disabled={saveLocked}>
            {busy ? t('更新中...', 'Updating...') : t('保存硬顶上限', 'Save Master Ceiling')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('单笔硬顶上限 (USD)', 'Hard Max Order (USD)')}</label>
            <input className="mono" type="number" disabled={!ceilingHydrated} value={ceilOrder} onChange={(e) => setCeilOrder(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('总敞口硬顶上限 (USD)', 'Hard Max Exposure (USD)')}</label>
            <input className="mono" type="number" disabled={!ceilingHydrated} value={ceilExp} onChange={(e) => setCeilExp(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('单日回撤硬顶上限 (USD)', 'Hard Max Daily Drawdown (USD)')}</label>
            <input className="mono" type="number" disabled={!ceilingHydrated} value={ceilDrawdown} onChange={(e) => setCeilDrawdown(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('反钓鱼理性差价上限 (bps)', 'Max Rational Spread (bps)')}</label>
            <input
              className="mono"
              type="number"
              disabled={!ceilingHydrated}
              value={maxRationalSpread}
              onChange={(e) => setMaxRationalSpread(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('稳定币脱锚熔断阈值 (bps)', 'Stablecoin Depeg Guard (bps)')}</label>
            <input className="mono" type="number" disabled={!ceilingHydrated} value={depegBps} onChange={(e) => setDepegBps(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('剧烈波动率断路阈值 (bps/s)', 'Volatility Breaker (bps/s)')}</label>
            <input
              className="mono"
              type="number"
              disabled={!ceilingHydrated}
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
                disabled={busyVenue !== null}
                className={`btn ${isIso ? 'btn-danger' : ''}`}
                onClick={() => toggleIsolateVenue(ex, !isIso)}
              >
                {ex.toUpperCase()} ·{' '}
                {isIso
                  ? t('已隔离 (点击恢复)', 'Isolated (Restore)')
                  : t('正常联通 (点击隔离)', 'Healthy (Isolate)')}
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('最近事前风控拦截审计记录', 'Recent Pre-Trade Risk Rejections')}</h3>
          <button type="button" className="btn btn-xs" disabled={busy} onClick={ackAllAlerts}>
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
