/**
 * K 线模拟试跑策略参数编辑弹窗（显示名称、模拟账本本金与最大回撤硬熔断线 CAS 更新）。
 * Pine Script 源码查看与升级主 OMS 实盘托管已按单一职责拆分至独立弹窗模块并在此统一导出。
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { StrategyInstance } from '../../types/domain';

import { fmtKlineTf } from './KlinePineScriptModal';

export { fmtKlineTf, KlinePineScriptModal } from './KlinePineScriptModal';
export { KlinePromoteLiveModal } from './KlinePromoteLiveModal';

export function KlineTrialEditModal({
  editingInstance,
  apiConfig,
  onToast,
  onDone,
  onClose,
}: {
  editingInstance: StrategyInstance | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const kp = editingInstance?.kline_profile;

  const [capital, setCapital] = useState('100');
  const [cbPct, setCbPct] = useState('15');
  const [customName, setCustomName] = useState('');
  const [enableNow, setEnableNow] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editingInstance || !kp) return;
    setCustomName(editingInstance.name);
    setCapital(String(editingInstance.allocated_capital_usd || '100'));
    setCbPct(String(kp.max_drawdown_circuit_breaker_pct || '15'));
    setEnableNow(editingInstance.enabled);
  }, [editingInstance, kp]);

  if (!editingInstance || !kp) return null;

  const handleSubmit = async () => {
    const capNum = Number(capital);
    const cbNum = Number(cbPct);
    if (!Number.isFinite(capNum) || capNum < 10) {
      onToast(t('模拟本金至少为 10 USDT', 'Capital must be at least 10 USDT'), true);
      return;
    }
    if (!Number.isFinite(cbNum) || cbNum < 1 || cbNum > 80) {
      onToast(t('回撤熔断线必须在 1%–80% 之间', 'Drawdown breaker must be 1%–80%'), true);
      return;
    }

    setBusy(true);
    try {
      const { kline_profile: _ignoredProfile, ...instPayload } = editingInstance;
      await adminApiFetch(apiConfig, '/api/admin/instances?mode=edit', {
        method: 'PUT',
        body: JSON.stringify({
          ...instPayload,
          name: customName.trim() || editingInstance.name,
          stage: editingInstance.stage,
          enabled: enableNow,
          allocated_capital_usd: String(capNum),
          max_drawdown_demotion_pct: String(cbNum),
          expected_version: editingInstance.version ?? 1,
        }),
      });
      onToast(t(`已更新策略：${customName.trim() || editingInstance.name}`, 'Updated strategy'));
      onDone();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="panel-title">
              {t('编辑 K 线信号策略参数', 'Edit Kline Strategy Settings')}
            </h3>
            <div className="muted mono" style={{ fontSize: 12 }}>
              {`${editingInstance.instance_id} · ${editingInstance.symbols.join('/')} · ${fmtKlineTf(
                kp.timeframe
              )}`}
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, padding: 10, borderRadius: 8, background: 'var(--bg-2)' }}>
            {kp.param_summary_zh}
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>{t('策略显示名称', 'Display Name')}</span>
            <input value={customName} onChange={(e) => setCustomName(e.target.value)} />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('模拟账本本金 (USDT)', 'Paper Capital (USDT)')}</span>
              <input
                className="mono"
                type="number"
                min={10}
                step={10}
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span>{t('最大回撤硬熔断 (%)', 'Max Drawdown Breaker (%)')}</span>
              <input
                className="mono"
                type="number"
                min={1}
                max={80}
                step={1}
                value={cbPct}
                onChange={(e) => setCbPct(e.target.value)}
              />
            </label>
          </div>

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={enableNow}
              onChange={(e) => setEnableNow(e.target.checked)}
            />
            <span>{t('保持模拟试跑启用运行', 'Keep paper trial enabled')}</span>
          </label>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose}>
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void handleSubmit()}
            >
              {busy ? t('提交中...', 'Saving...') : t('保存参数', 'Save Settings')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
