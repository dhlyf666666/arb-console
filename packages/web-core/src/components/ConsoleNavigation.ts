import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import type { DeskPublicPosition } from '../types/shared';

interface StrategyLocation {
  instanceId: string;
  position?: DeskPublicPosition;
}

interface ConsoleLocation<V extends string> {
  view: V;
  tab?: string;
  detail: StrategyLocation | null;
  detailTab?: string;
}

interface NavigationOptions<V extends string> {
  signedIn: boolean;
  pages: ReadonlyMap<V, unknown>;
  home: V;
  detailViews: readonly V[];
}

/** 列表和策略详情各自拥有独立的标签选择。 */
export const PageTabContext = createContext<{
  selected?: string;
  select: (tab: string) => void;
} | null>(null);

/** 从当前页面实际提供的标签中选择，旧版本已撤下的标签回到第一项。 */
export function usePageTab<T extends string>(tabs: readonly (readonly [T, ...unknown[]])[]) {
  const context = useContext(PageTabContext);
  const [local, setLocal] = useState(tabs[0][0]);
  const selected = context ? context.selected : local;
  const active = tabs.find(([key]) => key === selected)?.[0] ?? tabs[0][0];
  return [active, context?.select ?? setLocal] as const;
}

/** 首次渲染前按当前端的菜单校验浏览器记录，使首个实时订阅直接指向恢复的页面。 */
function readLocation<V extends string>({ signedIn, pages, home, detailViews }: NavigationOptions<V>): ConsoleLocation<V> {
  const saved = window.history.state?.arbConsole;
  if (!signedIn || !pages.has(saved?.view)) return { view: home, detail: null };

  const view: V = saved.view;
  const hasStrategy = typeof saved.instanceId === 'string' && saved.instanceId.trim().length > 0;
  const detail = hasStrategy && detailViews.includes(view) ? { instanceId: saved.instanceId } : null;
  return {
    view,
    tab: typeof saved.tab === 'string' ? saved.tab : undefined,
    detail,
    detailTab: detail && typeof saved.detailTab === 'string' ? saved.detailTab : undefined,
  };
}

/** 只更新当前浏览记录中的导航标识，仓位快照和表单只留在内存。 */
function saveLocation(location: ConsoleLocation<string> | null) {
  const state = { ...window.history.state };
  if (location) {
    state.arbConsole = {
      view: location.view,
      tab: location.tab,
      instanceId: location.detail?.instanceId,
      detailTab: location.detailTab,
    };
  } else {
    delete state.arbConsole;
  }
  try {
    window.history.replaceState(state, '');
  } catch (error) {
    // 浏览器可能限制短时间内更新历史记录的次数，当前页面仍可正常切换。
    if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
    console.warn('浏览器限制了导航记录更新，刷新后可能回到上一个页面。');
  }
}

/** 管理当前页面及其策略详情，刷新恢复导航，退出登录时清除当前记录。 */
export function useConsoleNavigation<V extends string>(options: NavigationOptions<V>) {
  const [location, setLocation] = useState(() => readLocation(options));
  const { signedIn } = options;
  useLayoutEffect(() => {
    saveLocation(signedIn ? location : null);
  }, [signedIn, location]);

  const handleSelectView = useCallback((view: V, tab?: string) => {
    setLocation({ view, tab, detail: null });
  }, []);
  const setDetail = useCallback((detail: StrategyLocation | null) => {
    setLocation(current => ({ ...current, detail, detailTab: undefined }));
  }, []);

  return {
    activeView: location.view,
    detail: location.detail,
    handleSelectView,
    setDetail,
    pageTabs: {
      selected: location.tab,
      select: (tab: string) => setLocation(current => ({ ...current, tab })),
    },
    detailTabs: {
      selected: location.detailTab,
      select: (detailTab: string) => setLocation(current => ({ ...current, detailTab })),
    },
  };
}
