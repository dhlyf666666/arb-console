import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { PageTabContext, useConsoleNavigation, useI18n } from '@arb/web-core';
import { deskApiFetch, type DeskApiClientConfig } from './api/deskHttpClient';
import { useScopedDeskWebSocket } from './api/deskWsClient';
import { DeskAuthGate } from './components/DeskAuthGate';
import { DeskFrame, DeskTopToolbar } from './components/DeskChrome';
import { onDeskBootEpochReset, useDeskTelemetryStore } from './store/deskTelemetryStore';
import {
  computeDefaultDeskApiOrigin,
  DESK_API_ORIGIN_STORAGE_KEY,
  DESK_SESSION_STORAGE_KEY,
  validateDeskApiOriginInput,
} from './config/deskApiOrigin';
import {
  DESK_MENU_GROUPS,
  DESK_PAGE_INDEX,
  type DeskViewId,
} from './config/deskNavigation';
import type { DeskSession, DeskStatePayload } from './types/deskDomain';

// 18 个物理只读观测单页按路由异步懒加载分包（1 页面 = 1 独立只读模块）
const OverviewPage = lazy(() => import('./pages/overview/OverviewPage'));
const WaterfallPage = lazy(() => import('./pages/overview/WaterfallPage'));
const LiveMonitorPage = lazy(() => import('./pages/overview/LiveMonitorPage'));
const StrategyRecordsPage = lazy(() => import('./pages/overview/StrategyRecordsPage'));
const StrategyDetailPage = lazy(() => import('./pages/overview/StrategyDetailPage'));

const ExchangeLedgerPage = lazy(() => import('./pages/portfolio/ExchangeLedgerPage'));
const DerivativesRiskPage = lazy(() => import('./pages/portfolio/DerivativesRiskPage'));
const OmsExportPage = lazy(() => import('./pages/portfolio/OmsExportPage'));

const OpportunitiesPage = lazy(() => import('./pages/signals/OpportunitiesPage'));
const LeaderboardPage = lazy(() => import('./pages/signals/LeaderboardPage'));
const DecayPage = lazy(() => import('./pages/signals/DecayPage'));
const QuantPage = lazy(() => import('./pages/signals/QuantPage'));

const MarketBooksPage = lazy(() => import('./pages/markets/MarketBooksPage'));
const FundingPage = lazy(() => import('./pages/markets/FundingPage'));
const WsConnectionsPage = lazy(() => import('./pages/markets/WsConnectionsPage'));

const ShieldsPage = lazy(() => import('./pages/system/ShieldsPage'));
const FleetReadOnlyPage = lazy(() => import('./pages/system/FleetReadOnlyPage'));
const ClusterReadOnlyPage = lazy(() => import('./pages/system/ClusterReadOnlyPage'));

const DeskPasskeyModal = lazy(() =>
  import('./components/DeskModals').then((m) => ({ default: m.DeskPasskeyModal }))
);
const DeskStrategyGuideModal = lazy(() =>
  import('./components/DeskModals').then((m) => ({ default: m.DeskStrategyGuideModal }))
);

interface DeskAuthMeResponse {
  ok?: boolean;
  authenticated?: boolean;
  session_id?: string;
  username?: string;
  display_name?: string;
  role?: string;
  portal?: 'desk';
}

function loadPersistedDeskSession(): DeskSession | null {
  try {
    // 物理清理遗留于 localStorage 的原始会话凭据，仅允许在当前标签页 sessionStorage 维护观测会话
    localStorage.removeItem(DESK_SESSION_STORAGE_KEY);
    const raw = sessionStorage.getItem(DESK_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeskSession;
    if (
      typeof parsed?.username === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.expires_at_ms === 'number' &&
      parsed.expires_at_ms > Date.now()
    ) {
      return parsed;
    }
  } catch {
    // 清理损坏缓存
  }
  return null;
}

/**
 * ArbitrageOS Observation Desk 只读观测台根组件：物理隔离任何写模型，严格校验 Origin 与会话状态。
 */
export function App(): React.ReactElement {
  const { t } = useI18n();
  const [apiOrigin, setApiOrigin] = useState<string>(() => computeDefaultDeskApiOrigin());
  const [session, setSession] = useState<DeskSession | null>(() => loadPersistedDeskSession());

  const isAuthenticated = Boolean(session);
  const { activeView, handleSelectView, detail, setDetail, pageTabs, detailTabs } = useConsoleNavigation<DeskViewId>({
    signedIn: isAuthenticated,
    pages: DESK_PAGE_INDEX,
    home: 'desk-overview',
    detailViews: ['desk-live-monitor'],
  });
  const deskState = useDeskTelemetryStore((s) => s.snapshot);
  const applyFullSnapshot = useDeskTelemetryStore((s) => s.applyFullSnapshot);
  const resetTelemetry = useDeskTelemetryStore((s) => s.resetTelemetry);

  const [passkeyModalOpen, setPasskeyModalOpen] = useState(false);
  const [guideArch, setGuideArch] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Array<{ id: number; text: string; isError: boolean }>>([]);

  const pushToast = useCallback((text: string, isError = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, text, isError }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((m) => m.id !== id));
    }, 4000);
  }, []);

  const clearLocalSession = useCallback(() => {
    handleSelectView('desk-overview');
    setSession(null);
    resetTelemetry();
    try {
      sessionStorage.removeItem(DESK_SESSION_STORAGE_KEY);
      localStorage.removeItem(DESK_SESSION_STORAGE_KEY);
    } catch {
      // 忽略
    }
  }, [handleSelectView, resetTelemetry]);

  const handleUnauthorized = useCallback(() => {
    clearLocalSession();
  }, [clearLocalSession]);

  const apiConfig: DeskApiClientConfig = useMemo(
    () => ({
      apiOrigin,
      token: session?.token ?? null,
      onUnauthorized: handleUnauthorized,
    }),
    [apiOrigin, session?.token, handleUnauthorized]
  );

  /**
   * 校验并切换观测网关 API Origin；一旦目标源发生变更，立即销毁本地活跃 Bearer 会话，杜绝令牌跨源外泄。
   */
  const handleChangeApiOrigin = useCallback(
    (raw: string) => {
      const check = validateDeskApiOriginInput(raw);
      if (!check.ok) {
        pushToast(check.error, true);
        return;
      }
      const nextOrigin = check.origin;
      const changed = nextOrigin !== apiOrigin;
      if (changed && session) {
        clearLocalSession();
      }
      setApiOrigin(nextOrigin);
      try {
        if (nextOrigin) {
          localStorage.setItem(DESK_API_ORIGIN_STORAGE_KEY, nextOrigin);
        } else {
          localStorage.removeItem(DESK_API_ORIGIN_STORAGE_KEY);
        }
      } catch {
        // 忽略
      }
      pushToast(
        changed
          ? t(
              `观测源已切换为 ${nextOrigin || '同源'} 并清空旧会话`,
              `Desk API origin switched to ${nextOrigin || 'same-origin'} and session cleared`
            )
          : t(`观测源保持为 ${nextOrigin || '同源'}`, `Desk API origin set to ${nextOrigin || 'same-origin'}`)
      );
    },
    [apiOrigin, clearLocalSession, pushToast, session, t]
  );

  const handleAuthenticated = useCallback((nextSession: DeskSession) => {
    setSession(nextSession);
    try {
      localStorage.removeItem(DESK_SESSION_STORAGE_KEY);
      sessionStorage.setItem(DESK_SESSION_STORAGE_KEY, JSON.stringify(nextSession));
    } catch {
      // 忽略
    }
  }, []);

  const activeSessionId = session?.session_id ?? null;

  const handleLogout = useCallback(async () => {
    try {
      if (isAuthenticated) {
        await deskApiFetch(apiConfig, '/api/desk/auth/logout', {
          method: 'POST',
          body: '{}',
        });
      }
    } catch {
      // 忽略网络错误，始终清除本地会话
    } finally {
      clearLocalSession();
    }
  }, [apiConfig, clearLocalSession, isAuthenticated]);

  const refreshDeskState = useCallback(async () => {
    if (!isAuthenticated) return;
    const requestWsSeq = useDeskTelemetryStore.getState().wsSeq;
    const requestStartedAtMs = Date.now();
    try {
      const snap = await deskApiFetch<DeskStatePayload>(apiConfig, '/api/desk/state');
      applyFullSnapshot(snap, { requestWsSeq, requestStartedAtMs });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, applyFullSnapshot, isAuthenticated, pushToast]);

  // 检测到后端进程重启（boot_epoch_id 变更）时立即拉取全量状态快照完成跨视图重水合
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    return onDeskBootEpochReset(() => {
      void refreshDeskState();
    });
  }, [isAuthenticated, refreshDeskState]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void (async () => {
      try {
        const me = await deskApiFetch<DeskAuthMeResponse>(apiConfig, '/api/desk/auth/me');
        if (!active) return;
        if (me.authenticated === false) {
          clearLocalSession();
          return;
        }
      } catch {
        // 401 已由 onUnauthorized 处理
      }

      if (active) {
        await refreshDeskState();
      }
    })();
    return () => {
      active = false;
    };
  }, [activeSessionId, apiConfig, clearLocalSession, isAuthenticated, refreshDeskState]);

  const { wsStatus } = useScopedDeskWebSocket({
    enabled: isAuthenticated,
    apiConfig,
    activeView: detail ? 'desk-live-monitor' : activeView,
  });

  if (!session) {
    return (
      <>
        <DeskAuthGate
          apiOrigin={apiOrigin}
          onChangeApiOrigin={handleChangeApiOrigin}
          onAuthenticated={handleAuthenticated}
        />
        <div className="toast-stack">
          {toasts.map((item) => (
            <div key={item.id} className={`toast-item ${item.isError ? 'is-error' : ''}`}>
              {item.text}
            </div>
          ))}
        </div>
      </>
    );
  }

  const pageMeta = DESK_PAGE_INDEX.get(activeView) || DESK_MENU_GROUPS[0].pages[0];

  const renderPage = (): React.ReactElement => {
    switch (activeView) {
      case 'desk-overview':
        return <OverviewPage state={deskState} />;
      case 'desk-waterfall':
        return <WaterfallPage state={deskState} />;
      case 'desk-live-monitor':
        return (
          <LiveMonitorPage
            state={deskState}
            onOpenStrategyDetail={instanceId => setDetail({ instanceId })}
          />
        );
      case 'desk-strategy-records':
        return (
          <StrategyRecordsPage
            apiConfig={apiConfig}
            state={deskState}
            onOpenStrategyDetail={(instanceId) => setDetail({ instanceId })}
          />
        );
      case 'desk-exchange-ledger':
        return <ExchangeLedgerPage state={deskState} />;
      case 'desk-derivatives':
        return <DerivativesRiskPage state={deskState} />;
      case 'desk-oms':
        return (
          <OmsExportPage
            state={deskState}
            apiConfig={apiConfig}
            onToast={pushToast}
          />
        );
      case 'desk-opportunities':
        return <OpportunitiesPage state={deskState} />;
      case 'desk-leaderboard':
        return <LeaderboardPage state={deskState} />;
      case 'desk-decay':
        return <DecayPage state={deskState} />;
      case 'desk-quant':
        return <QuantPage state={deskState} />;
      case 'desk-market':
        return <MarketBooksPage state={deskState} />;
      case 'desk-funding':
        return <FundingPage state={deskState} />;
      case 'desk-ws':
        return <WsConnectionsPage state={deskState} />;
      case 'desk-shields':
        return <ShieldsPage state={deskState} />;
      case 'desk-fleet':
        return <FleetReadOnlyPage state={deskState} />;
      case 'desk-cluster':
        return <ClusterReadOnlyPage state={deskState} />;
      default:
        return <OverviewPage state={deskState} />;
    }
  };

  return (
    <>
      <DeskFrame current={pageMeta} pageTab={detail ? null : pageTabs.selected} navigate={handleSelectView} state={deskState}
        toolbar={
          <DeskTopToolbar
            session={session}
            wsStatus={wsStatus}
            state={deskState}
            apiOrigin={apiOrigin}
            onChangeApiOrigin={handleChangeApiOrigin}
            onOpenGuide={() => setGuideArch('lead_lag_maker_basis_mr')}
            onOpenPasskeys={() => setPasskeyModalOpen(true)}
            onLogout={handleLogout}
          />
        }
      >
        <Suspense
          fallback={
            <div className="panel">
              <div className="panel-body muted">
                {t('正在加载只读视图...', 'Loading read-only view...')}
              </div>
            </div>
          }
        >
          {/* 进入详情时保留原列表的筛选条件、页码和选中标签。 */}
          <React.Activity mode={detail ? 'hidden' : 'visible'}>
            <PageTabContext value={pageTabs}>{renderPage()}</PageTabContext>
          </React.Activity>
          {detail && (
            <PageTabContext value={detailTabs}>
              <StrategyDetailPage
                instanceId={detail.instanceId}
                apiConfig={apiConfig}
                state={deskState}
                onBack={() => setDetail(null)}
                onOpenGuide={(arch) => setGuideArch(arch)}
              />
            </PageTabContext>
          )}
        </Suspense>
      </DeskFrame>

      <Suspense fallback={null}>
        {passkeyModalOpen ? (
          <DeskPasskeyModal
            open={passkeyModalOpen}
            apiConfig={apiConfig}
            onToast={pushToast}
            onClose={() => setPasskeyModalOpen(false)}
          />
        ) : null}

        {guideArch ? (
          <DeskStrategyGuideModal
            open={Boolean(guideArch)}
            initialArchetype={guideArch}
            onClose={() => setGuideArch(null)}
          />
        ) : null}
      </Suspense>

      <div className="toast-stack" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast-item ${item.isError ? 'is-error' : ''}`}>
            {item.text}
          </div>
        ))}
      </div>
    </>
  );
}
