import { ConsoleToolbar, useI18n } from '@arb/web-core';
import type { WsConnectionStatus } from '../api/wsClient';
import type { AdminUserSession, DashboardStatePayload, RolePermissionsView } from '../types/domain';

export interface TopToolbarProps {
  session: AdminUserSession;
  permissions: RolePermissionsView | null;
  wsStatus: WsConnectionStatus;
  state: DashboardStatePayload | null;
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onOpenGlobalStatus: () => void;
  onTripCircuitBreaker: () => void;
  onResetCircuitBreaker: () => void;
  onOpenPasskeys: () => void;
  onLogout: () => void;
}

/** 全局熔断状态保持可见，根据角色权限提供对应操作入口。 */
export function TopToolbar(props: TopToolbarProps) {
  const { t } = useI18n();
  const { session, permissions, state } = props;
  const roles = {
    viewer: t('只读观察员', 'Viewer'),
    super_admin: t('超级管理员', 'Super Admin'),
    risk_officer: t('风控官', 'Risk Officer'),
    quant_operator: t('量化交易员', 'Quant Operator'),
  };
  const paused = state?.stats?.engine_paused;
  let globalLabel = t('全局状态', 'Global status');
  if (paused === true) globalLabel = t('全局已暂停', 'Engine paused');
  if (paused === false) globalLabel = t('全局未暂停', 'Engine unpaused');
  const active = Boolean(state?.risk?.circuit_breaker_active);
  const canTrip = permissions ? permissions.can_mutate_anything : session.role !== 'viewer';
  const canReset = permissions
    ? permissions.can_edit_risk_ceilings
    : session.role === 'risk_officer' || session.role === 'super_admin';

  return (
    <ConsoleToolbar status={props.wsStatus} mode={state?.stats?.execution_mode} modeId="mode-pill" wsId="ws-pill"
      name={`${session.display_name || session.username} · ${roles[session.role]}`}
      originLabel="API" originTitle={t('配置管控面后端 Origin', 'Configure Control-Plane Origin')}
      placeholder="https://control.example.com" apiOrigin={props.apiOrigin} onChangeApiOrigin={props.onChangeApiOrigin}
      onOpenPasskeys={props.onOpenPasskeys} onLogout={props.onLogout}>
      <button className="global-status" type="button" onClick={props.onOpenGlobalStatus}>
        {active ? (
          <span id="breaker-active-badge" className="tag tag-negative">{t('全局熔断生效中', 'Kill-switch active')}</span>
        ) : (
          <span className={paused ? 'warn-text' : 'cyan-text'}>{globalLabel} ›</span>
        )}
      </button>
      <div className="toolbar-actions">
        {active && canReset && (
          <button id="btn-reset-breaker" type="button" className="btn btn-xs btn-tinted" onClick={props.onResetCircuitBreaker}>
            {t('解除紧急熔断', 'Reset Kill-Switch')}
          </button>
        )}
        {!active && canTrip && (
          <button id="btn-kill-switch" type="button" className="btn btn-xs btn-danger" onClick={props.onTripCircuitBreaker}>
            {t('紧急熔断', 'Emergency Stop')}
          </button>
        )}
      </div>
    </ConsoleToolbar>
  );
}
