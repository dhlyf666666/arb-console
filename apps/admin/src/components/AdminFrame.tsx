import type { ReactNode } from 'react';
import { ConsoleFrame, fmtUptime, useI18n } from '@arb/web-core';
import { ADMIN_MENU_GROUPS, findMenuMatches, type AdminViewId, type NavPageDefinition } from '../config/navigation';
import type { DashboardStatePayload } from '../types/domain';

/** 从管控快照读取存储和执行节点状态，移动入口与桌面目录共用同一页面标识。 */
export function AdminFrame(props: {
  current: NavPageDefinition;
  navigate: (view: AdminViewId, tab?: string) => void;
  state: DashboardStatePayload | null;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { state } = props;
  const version = state?.stats?.config_version;
  const storage = state?.persistent_sql ? 'PostgreSQL (Aiven TLS)' : state?.storage_backend;
  return (
    <ConsoleFrame<AdminViewId> product="Admin" current={props.current}
      groups={ADMIN_MENU_GROUPS} search={findMenuMatches} navigate={props.navigate}
      counts={{ 'adm-live-monitor': state?.live_strategies?.length }}
      shortcuts={[
        { view: 'adm-live-monitor', icon: 'live', label: t('实盘', 'Live') },
        { view: 'adm-accounts', icon: 'wallet', label: t('账户', 'Accounts') },
        { view: 'adm-risk', icon: 'shield', label: t('风控', 'Risk') },
        { view: 'adm-fleet', icon: 'nodes', label: t('节点', 'Nodes') },
      ]}
      systemInfo={
        <dl>
          <dt>{t('持久化存储', 'Storage')}</dt>
          <dd id="side-db-badge"><span id="sys-storage-badge">{storage ?? '—'}</span></dd>
          <dt>{t('在线执行节点', 'Workers')}</dt><dd>{state?.fleet?.online_workers_count ?? '—'}</dd>
          <dt>{t('运行时长', 'Uptime')}</dt><dd>{fmtUptime(state?.stats?.uptime_secs)}</dd>
          <dt>{t('配置版本', 'Version')}</dt><dd>{version ?? '—'}</dd>
        </dl>
      }
      toolbar={props.toolbar}
    >
      {props.children}
    </ConsoleFrame>
  );
}
