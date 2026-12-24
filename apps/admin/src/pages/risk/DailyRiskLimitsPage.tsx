/**
 * 日常事前风控限额单页（`adm-risk`）：
 * 从 `GET /api/admin/config` 读取权威 `RiskConfig`，提交 `PUT /api/admin/config/risk`。
 * 安全红线（Fail-Closed）：配置拉取失败或尚未完成水合时展示明确错误告警横幅并硬锁禁用「保存」按钮，
 * 严禁静默吞错后用前端硬编码默认值覆写生产风控限额。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { DashboardStatePayload, RiskConfig } from '../../types/domain';

export default function DailyRiskLimitsPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const risk = state?.risk;

  const [loadedRiskCfg, setLoadedRiskCfg] = useState<RiskConfig | null>(null);
  const [configHydrated, setConfigHydrated] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [maxOrderUsd, setMaxOrderUsd] = useState(String(risk?.max_order_notional_usd ?? ''));
  const [maxExposureUsd, setMaxExposureUsd] = useState(
    String(risk?.max_total_exposure_usd ?? '')
  );
  const [maxDailyDrawdownUsd, setMaxDailyDrawdownUsd] = useState(
    String(risk?.max_daily_drawdown_usd ?? risk?.max_daily_loss_usd ?? '')
  );
  const [maxConsecFail, setMaxConsecFail] = useState(String(risk?.max_consecutive_failures ?? ''));
  const [maxStalenessMs, setMaxStalenessMs] = useState(
    String(risk?.max_book_staleness_ms ?? '')
  );
  const [maxInventorySkewPct, setMaxInventorySkewPct] = useState('');
  const [cooldownMs, setCooldownMs] = useState(String(risk?.cooldown_ms_per_route ?? ''));
  const [busy, setBusy] = useState(false);

  const loadFullRiskConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const bundle = await fetchAdminConfigBundle(apiConfig);
      if (!bundle.config?.risk) {
        setConfigHydrated(false);
        setLoadError(
          t(
            '服务端返回的风控配置缺失 risk 字段，已锁定保存以防默认参数覆写生产限额',
            'Risk config payload missing from server response; saving is locked'
          )
        );
        return;
      }
      const r = bundle.config.risk;
      setLoadedRiskCfg(r);
      setMaxOrderUsd(String(r.max_order_notional_usd));
      setMaxExposureUsd(String(r.max_total_exposure_usd));
      setMaxDailyDrawdownUsd(String(r.max_daily_drawdown_usd));
      setMaxConsecFail(String(r.max_consecutive_failures));
      setMaxStalenessMs(String(r.max_book_staleness_ms));
      setMaxInventorySkewPct(String(r.max_inventory_skew_pct));
      setCooldownMs(String(r.cooldown_ms_per_route));
      setConfigHydrated(true);
      setLoadError(null);
    } catch (err) {
      setConfigHydrated(false);
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingConfig(false);
    }
  }, [apiConfig, t]);

  useEffect(() => {
    void loadFullRiskConfig();
  }, [loadFullRiskConfig]);

  const saveLocked = busy || loadingConfig || !configHydrated || loadError !== null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configHydrated || loadError !== null) {
      onToast(
        t('当前风控配置尚未成功加载，禁止覆写保存', 'Cannot save before authoritative risk config is loaded'),
        true
      );
      return;
    }

    const ord = parseStrictFiniteNumber(maxOrderUsd);
    const exp = parseStrictFiniteNumber(maxExposureUsd);
    const drawdown = parseStrictFiniteNumber(maxDailyDrawdownUsd);
    const fail = parseStrictFiniteNumber(maxConsecFail);
    const stale = parseStrictFiniteNumber(maxStalenessMs);
    const skew = parseStrictFiniteNumber(maxInventorySkewPct);
    const cd = parseStrictFiniteNumber(cooldownMs);

    if (
      ord === null ||
      ord <= 0 ||
      exp === null ||
      exp <= 0 ||
      drawdown === null ||
      drawdown <= 0 ||
      fail === null ||
      fail < 1 ||
      stale === null ||
      stale < 50 ||
      skew === null ||
      skew <= 0 ||
      cd === null ||
      cd < 0
    ) {
      onToast(t('请填写有效的正数风控限额与超时阈值', 'Please enter valid positive risk limits'), true);
      return;
    }

    setBusy(true);
    try {
      const fullPayload: RiskConfig = {
        max_order_notional_usd: ord,
        max_total_exposure_usd: exp,
        max_daily_drawdown_usd: drawdown,
        max_inventory_skew_pct: skew,
        max_book_staleness_ms: Math.round(stale),
        max_consecutive_failures: Math.round(fail),
        cooldown_ms_per_route: Math.round(cd),
        simulated_leg_failure_rate: Number(
          loadedRiskCfg?.simulated_leg_failure_rate ?? risk?.simulated_leg_failure_rate ?? 0
        ),
      };
      await adminApiFetch(apiConfig, '/api/admin/config/risk', {
        method: 'PUT',
        body: JSON.stringify(fullPayload),
      });
      onToast(t('日常事前风控参数已热更新（不可突破天花板硬顶）', 'Pre-trade daily risk limits updated'));
      onRefresh();
      await loadFullRiskConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-risk" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {loadError ? (
        <div className="alert-banner tone-neg" role="alert">
          <span>
            <strong>{t('风控配置拉取失败（已硬锁禁止保存）：', 'Risk Config Fetch Failed (Save Locked): ')}</strong>
            {loadError}
          </span>
          <button type="button" className="btn btn-xs" onClick={() => void loadFullRiskConfig()}>
            {t('重试加载', 'Retry')}
          </button>
        </div>
      ) : null}

      <form className="panel" onSubmit={handleSave}>
        <div className="panel-header">
          <h3 className="panel-title">{t('日常交易员级事前风控阈值', 'Operator Pre-Trade Risk Limits')}</h3>
          <button type="submit" className="btn btn-xs btn-primary" disabled={saveLocked}>
            {busy ? t('保存中...', 'Saving...') : t('热更新风控限额', 'Apply Risk Limits')}
          </button>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('单笔最大委托金额 (USD)', 'Max Single Order Notional (USD)')}</label>
            <input className="mono" type="number" disabled={!configHydrated} value={maxOrderUsd} onChange={(e) => setMaxOrderUsd(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('全局最大在途总敞口 (USD)', 'Max Total Exposure (USD)')}</label>
            <input className="mono" type="number" disabled={!configHydrated} value={maxExposureUsd} onChange={(e) => setMaxExposureUsd(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('单日最大回撤自动熔断线 (USD)', 'Max Daily Drawdown Stop (USD)')}</label>
            <input
              className="mono"
              type="number"
              disabled={!configHydrated}
              value={maxDailyDrawdownUsd}
              onChange={(e) => setMaxDailyDrawdownUsd(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('连续单腿失败熔断次数', 'Max Consecutive Leg Failures')}</label>
            <input className="mono" type="number" disabled={!configHydrated} value={maxConsecFail} onChange={(e) => setMaxConsecFail(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('最大盘口陈旧容忍度 (ms)', 'Max Book Staleness (ms)')}</label>
            <input className="mono" type="number" disabled={!configHydrated} value={maxStalenessMs} onChange={(e) => setMaxStalenessMs(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('库存偏斜告警阈值 (%)', 'Max Inventory Skew (%)')}</label>
            <input
              className="mono"
              type="number"
              disabled={!configHydrated}
              value={maxInventorySkewPct}
              onChange={(e) => setMaxInventorySkewPct(e.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('单路由发单冷却间隔 (ms)', 'Per-Route Cooldown (ms)')}</label>
            <input className="mono" type="number" disabled={!configHydrated} value={cooldownMs} onChange={(e) => setCooldownMs(e.target.value)} />
          </div>
        </div>
      </form>
    </section>
  );
}
