/**
 * 全局交易模式、引擎启停与紧急制动单页（`adm-global-status`）：
 * 对齐 `state.stats.execution_mode`、`state.stats.engine_paused` 与 `POST /api/control/circuit-breaker` 触发/解除双动作。
 */

import React, { useState } from 'react';
import { useI18n } from '@arb/web-core';
import { buildUpdateExchangesPayload, fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload } from '../../types/domain';

export default function GlobalStatusPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onTripCircuitBreaker,
  onResetCircuitBreaker,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onTripCircuitBreaker: () => void;
  onResetCircuitBreaker: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const rawMode = state?.stats?.execution_mode;
  const paused = Boolean(state?.stats?.engine_paused);
  const breakerActive = Boolean(state?.risk?.circuit_breaker_active);

  /**
   * 切换全局发单模式（`LIVE <-> PAPER`），强制二次确认与 `busy` 互斥锁防止连点并发覆写。
   */
  const switchMode = async (next: 'paper' | 'live') => {
    if (busy || next === rawMode) return;
    const ok = await onRequestConfirm(
      next === 'live'
        ? {
            title: t('确认切换至 LIVE 真实实盘发单模式', 'Confirm Switching to LIVE Trading Mode'),
            subject: {
              label: t('目标全局发单模式', 'Target Execution Mode'),
              value: 'LIVE (Real Exchange Order Dispatch)',
            },
            message: t(
              '切换至 LIVE 模式后，所有处于 Canary / Production Live 且已启用的策略实例将向绑定交易所发送真实委托。确定立即切换吗？',
              'Enabled Canary and Production Live strategies will submit real exchange orders immediately. Proceed?'
            ),
            consequence: t(
              '真实委托将占用交易所保证金并产生真实成交、手续费与敞口风险，请确认风控限额与零提币凭据已核验。',
              'Live orders consume real exchange margin and incur real market exposure and fees.'
            ),
            confirmLabel: t('确认切换至实盘', 'Switch to LIVE Mode'),
            danger: true,
          }
        : {
            title: t('确认切换至 PAPER 影子仿真撮合模式', 'Confirm Switching to PAPER Simulation Mode'),
            subject: {
              label: t('目标全局发单模式', 'Target Execution Mode'),
              value: 'PAPER (Simulated Shadow Matching)',
            },
            message: t(
              '切换至 PAPER 模式后，引擎将停止向交易所下发真实新开仓委托，转为影子仿真撮合（既有交易所实盘持仓不会自动平仓）。确定切换吗？',
              'Switching to PAPER mode stops real exchange order dispatch and switches to shadow simulation (existing live venue positions remain open). Proceed?'
            ),
            consequence: t(
              '若有在途实盘双腿持仓，切换至仿真模式前请确认已完成对冲收敛或风控托管。',
              'Ensure any open live positions are hedged or unwound before leaving LIVE mode.'
            ),
            confirmLabel: t('确认切换至仿真', 'Switch to PAPER Mode'),
            danger: rawMode === 'live',
          }
    );
    if (!ok) return;

    setBusy(true);
    try {
      const bundle = await fetchAdminConfigBundle(apiConfig);
      const payload = buildUpdateExchangesPayload(bundle.config, {
        execution_mode: next,
        fallbackFeedMode: state?.stats?.feed_mode,
      });
      await adminApiFetch(apiConfig, '/api/admin/config/exchanges', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onToast(
        next === 'live'
          ? t('已切换至 LIVE 真实实盘发单模式', 'Switched to LIVE execution mode')
          : t('已切换至 PAPER 影子仿真撮合模式', 'Switched to PAPER execution mode')
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  /**
   * 全局暂停或恢复套利调度发单（`POST /api/control/pause`），强制二次确认与 `busy` 互斥防连点锁。
   */
  const togglePause = async () => {
    if (busy) return;
    const nextPaused = !paused;
    const ok = await onRequestConfirm(
      nextPaused
        ? {
            title: t('确认暂停全局套利调度发单', 'Confirm Pausing Global Engine Order Dispatch'),
            subject: {
              label: t('全局调度器动作', 'Scheduler Action'),
              value: t('暂停全局新机会发单 (paused = true)', 'Pause New Order Dispatch (paused = true)'),
            },
            message: t(
              '暂停后所有套利与量化策略将停止触发新开仓委托（不影响紧急强平与手动平仓）。确定暂停吗？',
              'Pausing stops new opportunity order dispatch across strategies while keeping manual/risk close channels available. Proceed?'
            ),
            confirmLabel: t('确认暂停发单', 'Pause Global Engine'),
            danger: rawMode === 'live',
          }
        : {
            title: t('确认恢复全局套利调度与发单', 'Confirm Resuming Global Engine Order Dispatch'),
            subject: {
              label: t('全局调度器动作', 'Scheduler Action'),
              value: t('恢复全局评估与发单 (paused = false)', 'Resume Order Dispatch (paused = false)'),
            },
            message: t(
              '恢复后所有已启用的策略实例将按当前执行模式立即恢复实时信号评估与委托下发。确定恢复运行吗？',
              'Resuming immediately re-enables live signal evaluation and order dispatch for enabled strategies. Proceed?'
            ),
            confirmLabel: t('确认恢复运行', 'Resume Global Engine'),
            danger: rawMode === 'live',
          }
    );
    if (!ok) return;

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/control/pause', {
        method: 'POST',
        body: JSON.stringify({ paused: nextPaused }),
      });
      onToast(
        paused
          ? t('全局套利调度引擎已恢复运行', 'Global engine resumed')
          : t('全局套利调度引擎已暂停发单', 'Global engine paused')
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-global-status" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="grid-3">
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('执行发单模式', 'Execution Mode')}</h3>
            {!rawMode ? (
              <span className="tag tag-warning">{t('同步中 (UNSYNCED)', 'UNSYNCED')}</span>
            ) : null}
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="segmented">
              <button
                type="button"
                disabled={busy}
                className={`seg-btn ${rawMode === 'paper' ? 'is-active' : ''}`}
                onClick={() => switchMode('paper')}
              >
                {t('PAPER 仿真撮合', 'PAPER Sim')}
              </button>
              <button
                type="button"
                disabled={busy}
                className={`seg-btn ${rawMode === 'live' ? 'is-active' : ''}`}
                onClick={() => switchMode('live')}
              >
                {t('LIVE 真实实盘', 'LIVE Trading')}
              </button>
            </div>
            <span className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {t(
                '实盘模式下仅处于 Canary / Production Live 阶段且已启用的策略才会向交易所发送真实委托。',
                'Only Canary / Production Live enabled strategies submit real orders in LIVE mode.'
              )}
            </span>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('全局调度器暂停开关', 'Engine Scheduler Pause')}</h3>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button
              type="button"
              disabled={busy}
              className={`btn ${paused ? 'btn-primary' : ''}`}
              onClick={togglePause}
            >
              {paused
                ? t('▶ 恢复全局策略评估与发单', '▶ Resume Global Engine')
                : t('⏸ 暂停全局新机会发单', '⏸ Pause Global Engine')}
            </button>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('硬件级紧急熔断 (Kill-Switch)', 'Emergency Kill-Switch')}</h3>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {breakerActive ? (
              <button
                type="button"
                className="btn btn-tinted"
                onClick={onResetCircuitBreaker}
              >
                {t('✓ 解除紧急熔断恢复运行', '✓ Reset Kill-Switch')}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger"
                onClick={onTripCircuitBreaker}
              >
                {t('⚠ 立即触发全局紧急熔断', '⚠ Trip Emergency Kill-Switch')}
              </button>
            )}
            <span className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {breakerActive
                ? state?.risk?.circuit_breaker_reason ||
                  t('当前处于全局熔断锁定态', 'Global circuit breaker is currently tripped')
                : t('触发后所有工作节点立即阻断新委托', 'Blocks all new orders across every worker')}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
