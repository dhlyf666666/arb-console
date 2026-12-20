import React, { useEffect, useRef, useState } from 'react';
import type { RecordViews } from '../config/tradeRecords';
import { RecordFiltersProvider, RecordSourceSwitch } from './TradeRecords';
import { useI18n } from '../i18n/I18nContext';

// 同一组线性图标用于侧栏、移动导航和工具栏。
const paths = {
  live: 'M2 12h5l3-9 4 18 3-9h5',
  chart: 'M3 3v18h18M7 15l5-5 4 3 5-7',
  wallet: 'M3 8h18M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z',
  signal: 'M2 18l7-7 4 4 9-10m-7 0h7v7',
  market: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16 8l-6 2-2 6 6-2Z',
  shield: 'M12 2 3 5v6q0 6 9 11 9-5 9-11V5Z',
  bolt: 'M13 2 3 14h8l-1 8 11-13h-9Z',
  swap: 'M3 7h17l-4-4M21 17H4l4 4',
  nodes: 'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h.2M7 17.5h.2',
  settings: 'M3 6h5m5 0h8M3 12h11m5 0h2M3 18h3m5 0h10M8 4v4m6 2v4M6 16v4',
  sidebar: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM9 4v16',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 1 1 16 0',
  menu: 'M3 5h18M3 12h18M3 19h18',
  close: 'M5 5l14 14M5 19 19 5',
};

export type NavIcon = keyof typeof paths;

/** 图标由相邻文本或按钮的无障碍名称描述。 */
export function ConsoleIcon({ name }: { name: NavIcon }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

interface Caption {
  zh: readonly [string, string];
  en: readonly [string, string];
}

interface Page<V extends string> extends Caption {
  view: V;
  records?: RecordViews<V>;
}

interface Section<V extends string> extends Caption {
  id: string;
  icon: NavIcon;
  pages: readonly Page<V>[];
}

interface Match<V> {
  view: V;
  tab: string;
  titleZh: string;
  titleEn: string;
  tabLabelZh?: string;
  tabLabelEn?: string;
}

interface Navigation<V extends string> {
  product: string;
  groups: readonly Section<V>[];
  current: Page<V> & { groupId: string };
  search: (query: string) => Match<V>[];
  navigate: (view: V, tab?: string) => void;
  counts: Partial<Record<V, number | undefined>>;
  systemInfo: React.ReactNode;
}

interface FrameProps<V extends string> extends Navigation<V> {
  shortcuts: { view: V; icon: NavIcon; label: string }[];
  /** 查看详情时传 null，收起列表的来源切换。 */
  pageTab?: string | null;
  toolbar: React.ReactNode;
  children: React.ReactNode;
}

/** 按当前页面定位分组，点击分组标题可以收起或切换。 */
function GroupMenu<V extends string>({ current, groups, navigate, counts }: Navigation<V>) {
  const { lang } = useI18n();
  const active = current.records?.strategy ?? current.view;
  const [expanded, setExpanded] = useState(current.groupId);
  useEffect(() => setExpanded(current.groupId), [current.view, current.groupId]);

  return groups.map(group => {
    const open = expanded === group.id;
    return (
      <div key={group.id} className="nav-group">
        <button className="nav-group-label" type="button" aria-expanded={open}
          aria-controls={group.id} onClick={() => setExpanded(open ? '' : group.id)}>
          <ConsoleIcon name={group.icon} />
          {group[lang][0]}
          <span className="disclosure-arrow" aria-hidden="true" />
        </button>
        <div id={group.id} hidden={!open}>
          {group.pages.filter(item => item.view !== item.records?.ledger).map(item => (
            <button type="button" className="nav-item-btn" data-view={item.view} key={item.view}
              aria-current={active === item.view ? 'page' : undefined}
              onClick={() => navigate(active === item.view ? current.view : item.view)}>
              {item[lang][0]}
              {counts[item.view] != null && <span className="nav-count">{counts[item.view]}</span>}
            </button>
          ))}
        </div>
      </div>
    );
  });
}

/** 搜索结果保留标签信息，鼠标点击和回车使用相同的跳转目标。 */
function Sidebar<V extends string>(props: Navigation<V> & { close?: () => void }) {
  const { isEn, t } = useI18n();
  const [query, setQuery] = useState('');
  const matches = props.search(query);
  const select = (match: Match<V>) => {
    setQuery('');
    props.navigate(match.view, match.tab || undefined);
  };

  return (
    <aside className="sidebar" aria-label={t('页面导航', 'Navigation')}>
      <div className="brand-header">
        <span className="brand-mark"><ConsoleIcon name="swap" /></span>
        <strong>ArbitrageOS <span>{props.product}</span></strong>
        {props.close && (
          <button className="icon-btn" type="button" autoFocus onClick={props.close} aria-label={t('关闭菜单', 'Close menu')}>
            <ConsoleIcon name="close" />
          </button>
        )}
      </div>
      <label className="nav-search">
        <ConsoleIcon name="search" />
        <input type="search" className="nav-search-input" value={query}
          placeholder={t('搜索页面，如盈亏、回滚', 'Search pages or tabs')}
          aria-label={t('搜索页面和标签', 'Search pages and tabs')}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length) select(matches[0]);
          }} />
      </label>
      <nav className="nav-sections">
        {!query.trim() && <GroupMenu {...props} />}
        {matches.map(match => (
          <button type="button" className="nav-item-btn search-result" key={`${match.view}-${match.tab}`}
            onClick={() => select(match)}>
            {isEn ? match.titleEn : match.titleZh}
            {match.tab && <small>{isEn ? match.tabLabelEn : match.tabLabelZh}</small>}
          </button>
        ))}
        {query.trim() && !matches.length && <p className="muted">{t('没有匹配的页面', 'No matching pages')}</p>}
      </nav>
      <details className="sidebar-status">
        <summary>{t('系统状态', 'System status')}<span className="disclosure-arrow" aria-hidden="true" /></summary>
        {props.systemInfo}
      </details>
    </aside>
  );
}

/** 桌面侧栏可收起，窄屏用原生对话框管理抽屉焦点和退出键。 */
export function ConsoleFrame<V extends string>(props: FrameProps<V>) {
  const { t, lang } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLElement>(null);
  const group = props.groups.find(item => item.id === props.current.groupId)!;
  const { current, pageTab } = props;
  const menuView = current.records?.strategy ?? current.view;
  const title = group.pages.find(page => page.view === menuView)![lang][0];
  const openDrawer = () => setMobileOpen(true);
  const close = () => drawer.current?.close();
  const navigate = (view: V, tab?: string) => {
    if (mobileOpen) close();
    props.navigate(view, tab);
  };

  useEffect(() => {
    content.current?.scrollTo?.(0, 0);
  }, [props.current.view]);

  useEffect(() => {
    if (!mobileOpen) return;
    drawer.current?.showModal();
    const desktop = window.matchMedia('(min-width: 900px)');
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [mobileOpen]);

  return (
    <div className={collapsed ? 'app-shell collapsed' : 'app-shell'}>
      {!collapsed && !mobileOpen && <Sidebar {...props} />}
      <dialog ref={drawer} className="nav-drawer" aria-label={t('全部菜单', 'All pages')}
        onClose={() => setMobileOpen(false)} onClick={event => { if (event.target === drawer.current) close(); }}>
        {mobileOpen && <Sidebar {...props} navigate={navigate} close={close} />}
      </dialog>
      <div className="main-column">
        <header className="top-toolbar">
          <button type="button" className="icon-btn desktop-toggle" onClick={() => setCollapsed(!collapsed)}
            aria-expanded={!collapsed} aria-label={t('切换侧栏', 'Toggle sidebar')}>
            <ConsoleIcon name="sidebar" />
          </button>
          <button type="button" className="icon-btn mobile-toggle" onClick={openDrawer} aria-label={t('打开菜单', 'Open menu')}>
            <ConsoleIcon name="sidebar" />
          </button>
          {props.toolbar}
        </header>
        <main className="workspace" ref={content}>
          <div className={current.records ? 'page-heading records-heading' : 'page-heading'}>
            <span>{group[lang][0]}</span><span aria-hidden="true">/</span>
            <h1 title={current[lang][1]}>{title}</h1>
            {current.records && pageTab !== null && (
              <RecordSourceSwitch views={current.records} active={current.view} tab={pageTab}
                hint={current[lang][1]} navigate={navigate} />
            )}
          </div>
          {current.records ? <RecordFiltersProvider>{props.children}</RecordFiltersProvider> : props.children}
        </main>
      </div>
      <nav className="mobile-nav" aria-label={t('常用页面', 'Shortcuts')}>
        {props.shortcuts.map(item => (
          <button type="button" key={item.view} onClick={() => navigate(menuView === item.view ? current.view : item.view)}
            aria-current={menuView === item.view ? 'page' : undefined}>
            <ConsoleIcon name={item.icon} />{item.label}
          </button>
        ))}
        <button type="button" onClick={openDrawer}><ConsoleIcon name="menu" />{t('全部菜单', 'Menu')}</button>
      </nav>
    </div>
  );
}
