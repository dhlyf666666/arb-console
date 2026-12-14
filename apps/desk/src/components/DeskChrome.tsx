import type { ReactNode } from 'react';
import { ConsoleFrame, ConsoleToolbar, fmtUptime, useI18n } from '@arb/web-core';
import type { DeskWsStatus } from '../api/deskWsClient';
import { DESK_MENU_GROUPS, findDeskMenuMatches, type DeskNavPageDefinition, type DeskViewId } from '../config/deskNavigation';
import type { DeskSession, DeskStatePayload } from '../types/deskDomain';

/** 观察端只提供只读页面和本端的运行信息。 */
export function DeskFrame(props: {
  current: DeskNavPageDefinition;
  navigate: (view: DeskViewId, tab?: string) => void;
  state: DeskStatePayload | null;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { state } = props;
  return (
    <ConsoleFrame<DeskViewId> product="Desk" current={props.current}
      groups={DESK_MENU_GROUPS} search={findDeskMenuMatches} navigate={props.navigate}
      counts={{ 'desk-live-monitor': state?.live_strategies?.length }}
      shortcuts={[
        { view: 'desk-overview', icon: 'chart', label: t('收益', 'Returns') },
        { view: 'desk-live-monitor', icon: 'live', label: t('实盘', 'Live') },
        { view: 'desk-exchange-ledger', icon: 'wallet', label: t('账本', 'Ledger') },
        { view: 'desk-shields', icon: 'shield', label: t('风险', 'Risk') },
      ]}
      systemInfo={
        <dl>
          <dt>{t('网关模式', 'Access')}</dt><dd>{t('只读', 'Read-Only')}</dd>
          <dt>{t('在线执行节点', 'Workers')}</dt><dd>{state?.fleet?.online_workers_count ?? '—'}</dd>
          <dt>{t('运行时长', 'Uptime')}</dt><dd>{fmtUptime(state?.stats?.uptime_secs)}</dd>
        </dl>
      }
      toolbar={props.toolbar}
    >
      {props.children}
    </ConsoleFrame>
  );
}

/** 展示只读连接、策略说明和观察账户设置。 */
export function DeskTopToolbar(props: {
  session: DeskSession;
  wsStatus: DeskWsStatus;
  state: DeskStatePayload | null;
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onOpenGuide: () => void;
  onOpenPasskeys: () => void;
  onLogout: () => void;
}) {
  const { t } = useI18n();
  return (
    <ConsoleToolbar status={props.wsStatus} mode={props.state?.stats?.execution_mode}
      modeId="desk-mode-pill" wsId="desk-ws-pill" name={props.session.display_name || props.session.username}
      originLabel="Desk API" originTitle={t('观察端服务地址', 'Desk API Origin')} placeholder="https://desk-api.example.com"
      apiOrigin={props.apiOrigin} onChangeApiOrigin={props.onChangeApiOrigin}
      onOpenPasskeys={props.onOpenPasskeys} onLogout={props.onLogout}>
      <span className="readonly-indicator">{t('只读', 'Read-only')}</span>
      <div className="toolbar-actions">
        <button type="button" className="btn btn-xs btn-tinted" onClick={props.onOpenGuide}>
          {t('策略指南', 'Guide')}
        </button>
      </div>
    </ConsoleToolbar>
  );
}
