import React, { useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { ConsoleIcon } from './ConsoleFrame';

type Connection = 'connecting' | 'live' | 'reconnecting' | 'stale' | 'disconnected';

interface ProfileProps {
  name: string;
  originLabel: string;
  originTitle: string;
  placeholder: string;
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onOpenPasskeys: () => void;
  onLogout: () => void;
}

/** 账户菜单集中语言、通行密钥、服务地址和退出入口，取消编辑时丢弃草稿。 */
function ProfileMenu(props: ProfileProps) {
  const { lang, t, toggleLanguage } = useI18n();
  const menu = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const close = () => menu.current?.hidePopover?.();

  return (
    <>
      <button className="profile-trigger" type="button" popoverTarget="profile-menu"
        aria-label={t('账户设置', 'Account settings') + ' · ' + props.name}>
        <ConsoleIcon name="profile" />
        <span>{props.name}</span>
        <i className="disclosure-arrow" aria-hidden="true" />
      </button>
      <div id="profile-menu" className="profile-menu" popover="auto" ref={menu}
        onToggle={event => { if (event.newState === 'closed') setDraft(null); }}>
        <strong>{props.name}</strong>
        <button type="button" onClick={toggleLanguage}>
          {t('界面语言', 'Language')} <span>{lang === 'zh' ? 'English' : '中文'}</span>
        </button>
        <button type="button" onClick={() => { close(); props.onOpenPasskeys(); }}>
          {t('管理通行密钥', 'Manage Passkeys')}
        </button>
        {draft == null ? (
          <button type="button" className="origin-editor" title={props.originTitle} onClick={() => setDraft(props.apiOrigin)}>
            {props.originLabel}: {props.apiOrigin || 'same-origin'}
          </button>
        ) : (
          <form onSubmit={event => {
            event.preventDefault();
            close();
            props.onChangeApiOrigin(draft);
          }}>
            <label className="field">
              {props.originTitle}
              <input className="nav-search-input" autoFocus value={draft} placeholder={props.placeholder}
                onChange={event => setDraft(event.target.value)} />
            </label>
            <div className="modal-actions">
              <button className="btn btn-xs" type="button" onClick={() => setDraft(null)}>{t('取消', 'Cancel')}</button>
              <button className="btn btn-xs btn-primary" type="submit">{t('应用', 'Apply')}</button>
            </div>
          </form>
        )}
        <button type="button" className="neg" onClick={props.onLogout}>{t('退出登录', 'Sign Out')}</button>
      </div>
    </>
  );
}

/** 连接和运行模式始终取自外部快照，工具栏中的业务按钮由各端提供。 */
export function ConsoleToolbar(props: ProfileProps & {
  status: Connection;
  mode?: 'live' | 'paper';
  modeId: string;
  wsId: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const connection = {
    live: t('已连接', 'Connected'),
    connecting: t('连接中', 'Connecting'),
    disconnected: t('已断开', 'Disconnected'),
    stale: t('数据已过期', 'Stale data'),
    reconnecting: t('重连中', 'Reconnecting'),
  };
  const modes = {
    live: t('LIVE 实盘', 'LIVE'),
    paper: t('PAPER 仿真', 'PAPER'),
    pending: t('同步中 (UNSYNCED)', 'Syncing (UNSYNCED)'),
  };
  return (
    <>
      <span className="connection" data-status={props.status} id={props.wsId} role="status">{connection[props.status]}</span>
      <span id={props.modeId} className="tag" data-mode={props.mode}>{modes[props.mode ?? 'pending']}</span>
      {props.children}
      <ProfileMenu {...props} />
    </>
  );
}
