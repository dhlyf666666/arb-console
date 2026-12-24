import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageTabContext, useConsoleNavigation, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from './api/httpClient';
import { useScopedAdminWebSocket } from './api/wsClient';
import { AuthGate } from './components/AuthGate';
import { ConfirmDialog, type ConfirmDialogState } from './components/ConfirmDialog';
import { AdminFrame } from './components/AdminFrame';
import { ToastStack, type ToastMessage } from './components/ToastStack';
import { TopToolbar } from './components/TopToolbar';
// 回测表单随入口加载，长时间打开的标签页切换到回测时无需再请求旧版本的页面脚本。
import BacktestPage from './pages/strategy/BacktestPage';
import { onAdminBootEpochReset, useAdminTelemetryStore } from './store/telemetryStore';
import {
  ADMIN_API_ORIGIN_STORAGE_KEY,
  ADMIN_SESSION_STORAGE_KEY,
  computeDefaultAdminApiOrigin,
  validateAdminApiOriginInput,
} from './config/apiOrigin';
import {
  ADMIN_MENU_GROUPS,
  ADMIN_PAGE_INDEX,
  type AdminViewId,
} from './config/navigation';
import type {
  AdminUserSession,
  DashboardStatePayload,
  ExchangeAccount,
  RolePermissionsView,
  StrategyInstance,
  SymbolRoutingRule,
} from './types/domain';

// 其余管理页面按路由加载。
const OverviewPage = lazy(() => import('./pages/monitor/OverviewPage'));
const LiveMonitorPage = lazy(() => import('./pages/monitor/LiveMonitorPage'));
const StrategyRecordsPage = lazy(() => import('./pages/monitor/StrategyRecordsPage'));
const ExchangeLedgerPage = lazy(() => import('./pages/monitor/ExchangeLedgerPage'));
const StrategyDetailPage = lazy(() => import('./pages/monitor/StrategyDetailPage'));
const OpportunitiesPage = lazy(() => import('./pages/monitor/OpportunitiesPage'));
const MarketBooksPage = lazy(() => import('./pages/monitor/MarketBooksPage'));
const FundingPage = lazy(() => import('./pages/monitor/FundingPage'));

const AccountsPage = lazy(() => import('./pages/exchange/AccountsPage'));
const CatalogPage = lazy(() => import('./pages/exchange/CatalogPage'));
const PrecisionPage = lazy(() => import('./pages/exchange/PrecisionPage'));
const RulesPage = lazy(() => import('./pages/exchange/RulesPage'));
const SubscriptionsPage = lazy(() => import('./pages/exchange/SubscriptionsPage'));

const WizardPage = lazy(() => import('./pages/strategy/WizardPage'));
const InstancesPage = lazy(() => import('./pages/strategy/InstancesPage'));
const LeaderboardPage = lazy(() => import('./pages/strategy/LeaderboardPage'));
const QuantMlPage = lazy(() => import('./pages/strategy/QuantMlPage'));

const WalletsPage = lazy(() => import('./pages/capital/WalletsPage'));
const TreasuryPage = lazy(() => import('./pages/capital/TreasuryPage'));
const MacroHedgePage = lazy(() => import('./pages/capital/MacroHedgePage'));

const GlobalStatusPage = lazy(() => import('./pages/risk/GlobalStatusPage'));
const DailyRiskLimitsPage = lazy(() => import('./pages/risk/DailyRiskLimitsPage'));
const RiskCeilingIsolationPage = lazy(() => import('./pages/risk/RiskCeilingIsolationPage'));
const AlertsWebhookPage = lazy(() => import('./pages/risk/AlertsWebhookPage'));

const FleetNodesPage = lazy(() => import('./pages/cluster/FleetNodesPage'));
const PlacementPage = lazy(() => import('./pages/cluster/PlacementPage'));
const ClusterShardsPage = lazy(() => import('./pages/cluster/ClusterShardsPage'));

const UsersSessionsPage = lazy(() => import('./pages/system/UsersSessionsPage'));
const ConfigAuditPage = lazy(() => import('./pages/system/ConfigAuditPage'));

// 独立弹窗组件按需懒加载
const AccountModal = lazy(() =>
  import('./components/modals/AccountModal').then((m) => ({ default: m.AccountModal }))
);
const RuleModal = lazy(() =>
  import('./components/modals/RuleModal').then((m) => ({ default: m.RuleModal }))
);
const InstanceModal = lazy(() =>
  import('./components/modals/InstanceModal').then((m) => ({ default: m.InstanceModal }))
);
const StrategyGuideModal = lazy(() =>
  import('./components/modals/StrategyGuideModal').then((m) => ({
    default: m.StrategyGuideModal,
  }))
);
const PasskeyManagerModal = lazy(() =>
  import('./components/modals/UserModals').then((m) => ({ default: m.PasskeyManagerModal }))
);

interface AuthMeResponse {
  ok?: boolean;
  authenticated?: boolean;
  session?: AdminUserSession;
  session_id?: string;
  username?: string;
  display_name?: string;
  role?: AdminUserSession['role'];
  portal?: 'admin' | 'desk';
  expires_at_ms?: number;
  permissions?: RolePermissionsView;
}

function loadPersistedSession(): {
  session: AdminUserSession;
  permissions: RolePermissionsView | null;
} | null {
  try {
    // 物理擦除任何遗留于持久化 localStorage 的原始会话凭据，令牌仅允许驻留内存与当前标签页 sessionStorage
    localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    const raw = sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      session?: AdminUserSession;
      permissions?: RolePermissionsView | null;
    };
    if (
      typeof parsed?.session?.username === 'string' &&
      typeof parsed.session.token === 'string' &&
      typeof parsed.session.expires_at_ms === 'number' &&
      parsed.session.expires_at_ms > Date.now()
    ) {
      return {
        session: parsed.session,
        permissions: parsed.permissions ?? null,
      };
    }
  } catch {
    // 清理损坏的会话缓存
  }
  return null;
}

/**
 * ArbitrageOS Admin 企业管控根组件：统一管理鉴权、Origin 隔离切换、紧急熔断/解除熔断及 27 个子模块路由。
 */
export function App(): React.ReactElement {
  const { t } = useI18n();
  const [apiOrigin, setApiOrigin] = useState<string>(() => computeDefaultAdminApiOrigin());
  const [authState, setAuthState] = useState<{
    session: AdminUserSession;
    permissions: RolePermissionsView | null;
  } | null>(() => loadPersistedSession());

  const isAuthenticated = Boolean(authState);
  const { activeView, handleSelectView, detail, setDetail, pageTabs, detailTabs } = useConsoleNavigation<AdminViewId>({
    signedIn: isAuthenticated,
    pages: ADMIN_PAGE_INDEX,
    home: 'adm-overview',
    detailViews: ['adm-live-monitor', 'adm-instances', 'adm-exchange-ledger'],
  });
  const dashState = useAdminTelemetryStore((s) => s.snapshot);
  const applyFullSnapshot = useAdminTelemetryStore((s) => s.applyFullSnapshot);
  const resetTelemetry = useAdminTelemetryStore((s) => s.resetTelemetry);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ExchangeAccount | null>(null);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<SymbolRoutingRule | null>(null);
  const [instanceModalOpen, setInstanceModalOpen] = useState(false);
  const [editingInstance, setEditingInstance] = useState<StrategyInstance | null>(null);
  const [guideModalArch, setGuideModalArch] = useState<string | null>(null);
  const [passkeyModalOpen, setPasskeyModalOpen] = useState(false);

  const pushToast = useCallback((text: string, isError = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-4), { id, text, isError }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((m) => m.id !== id));
    }, 4200);
  }, []);

  /**
   * 弹出无阻塞确认框；若已有旧确认框未决，先安全取消旧 Promise，防止紧急制动被旧弹窗卡死。
   */
  const requestConfirm = useCallback(
    (opts: Omit<ConfirmDialogState, 'open'>): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        if (confirmResolverRef.current) {
          confirmResolverRef.current(false);
        }
        confirmResolverRef.current = resolve;
        setConfirmDialog({ ...opts, open: true });
      }),
    []
  );

  const resolveConfirm = useCallback((accepted: boolean) => {
    setConfirmDialog(null);
    const fn = confirmResolverRef.current;
    confirmResolverRef.current = null;
    fn?.(accepted);
  }, []);

  const clearLocalSession = useCallback(() => {
    handleSelectView('adm-overview');
    setAuthState(null);
    resetTelemetry();
    try {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    } catch {
      // 忽略存储限制
    }
  }, [handleSelectView, resetTelemetry]);

  const handleUnauthorized = useCallback(() => {
    clearLocalSession();
  }, [clearLocalSession]);

  const apiConfig: ApiClientConfig = useMemo(
    () => ({
      apiOrigin,
      token: authState?.session.token ?? null,
      onUnauthorized: handleUnauthorized,
    }),
    [apiOrigin, authState?.session.token, handleUnauthorized]
  );

  /**
   * 校验并切换管控面 API Origin；当目标源发生变化时立即擦除当前活跃 Bearer 会话，杜绝跨源泄露。
   */
  const handleChangeApiOrigin = useCallback(
    (raw: string) => {
      const check = validateAdminApiOriginInput(raw);
      if (!check.ok) {
        pushToast(check.error, true);
        return;
      }
      const nextOrigin = check.origin;
      const changed = nextOrigin !== apiOrigin;
      if (changed && authState) {
        clearLocalSession();
      }
      setApiOrigin(nextOrigin);
      try {
        if (nextOrigin) {
          localStorage.setItem(ADMIN_API_ORIGIN_STORAGE_KEY, nextOrigin);
        } else {
          localStorage.removeItem(ADMIN_API_ORIGIN_STORAGE_KEY);
        }
      } catch {
        // 忽略存储限制
      }
      pushToast(
        changed
          ? t(
              `已切换管控源至 ${nextOrigin || '同源'} 并清空旧会话`,
              `Switched API origin to ${nextOrigin || 'same-origin'} and cleared active session`
            )
          : t(
              `管控源地址保持为 ${nextOrigin || '同源'}`,
              `Control-plane origin set to ${nextOrigin || 'same-origin'}`
            )
      );
    },
    [apiOrigin, authState, clearLocalSession, pushToast, t]
  );

  const handleAuthenticated = useCallback(
    (session: AdminUserSession, permissions: RolePermissionsView | null) => {
      const next = { session, permissions };
      setAuthState(next);
      try {
        localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
        sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // 忽略
      }
    },
    []
  );

  const activeSessionId = authState?.session.session_id ?? null;

  const handleLogout = useCallback(async () => {
    try {
      if (isAuthenticated) {
        await adminApiFetch(apiConfig, '/api/auth/logout', {
          method: 'POST',
          body: '{}',
        });
      }
    } catch {
      // 忽略网络错误，始终清除本地凭据
    } finally {
      clearLocalSession();
    }
  }, [apiConfig, clearLocalSession, isAuthenticated]);

  const refreshState = useCallback(async () => {
    if (!isAuthenticated) return;
    const requestWsSeq = useAdminTelemetryStore.getState().wsSeq;
    const requestStartedAtMs = Date.now();
    try {
      const snap = await adminApiFetch<DashboardStatePayload>(apiConfig, '/api/state');
      applyFullSnapshot(snap, { requestWsSeq, requestStartedAtMs });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, applyFullSnapshot, isAuthenticated, pushToast]);

  // 检测到后端进程重启（boot_epoch_id 变更）时立即拉取全量 /api/state 完成跨视图重水合
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    return onAdminBootEpochReset(() => {
      void refreshState();
    });
  }, [isAuthenticated, refreshState]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void (async () => {
      try {
        const me = await adminApiFetch<AuthMeResponse>(apiConfig, '/api/auth/me');
        if (!active) return;

        if (
          me.authenticated === false ||
          (me.portal && me.portal !== 'admin') ||
          me.permissions?.can_access_admin === false
        ) {
          clearLocalSession();
          return;
        }

        if (me.session) {
          setAuthState((prev) =>
            prev
              ? {
                  session: { ...me.session!, token: prev.session.token },
                  permissions: me.permissions ?? prev.permissions,
                }
              : null
          );
        } else if (me.authenticated && me.username && me.role) {
          setAuthState((prev) =>
            prev
              ? {
                  session: {
                    ...prev.session,
                    session_id: me.session_id ?? prev.session.session_id,
                    username: me.username!,
                    display_name: me.display_name ?? prev.session.display_name,
                    role: me.role!,
                    portal: me.portal ?? 'admin',
                    expires_at_ms: me.expires_at_ms ?? prev.session.expires_at_ms,
                  },
                  permissions: me.permissions ?? prev.permissions,
                }
              : null
          );
        }
      } catch {
        // 401 已由 onUnauthorized 统一拦截
      }
      if (active) {
        void refreshState();
      }
    })();
    return () => {
      active = false;
    };
  }, [activeSessionId, apiConfig, clearLocalSession, isAuthenticated, refreshState]);

  const { wsStatus } = useScopedAdminWebSocket({
    enabled: isAuthenticated,
    apiConfig,
    activeView: detail ? 'adm-live-monitor' : activeView,
  });

  /**
   * 触发全局紧急熔断（`POST /api/control/circuit-breaker` `{ action: 'trip' }`）。
   */
  const handleTripCircuitBreaker = useCallback(async () => {
    const confirmed = await requestConfirm({
      title: t('确认触发全局紧急熔断 (Kill-Switch)', 'Confirm Global Emergency Kill-Switch'),
      message: t(
        '触发后所有执行节点将立即阻断新开仓委托并冻结策略发单。确定立即执行吗？',
        'All execution workers will immediately block new order submissions. Proceed?'
      ),
      confirmLabel: t('立即熔断停机', 'Trip Kill-Switch'),
      danger: true,
    });
    if (!confirmed) return;

    try {
      await adminApiFetch(apiConfig, '/api/control/circuit-breaker', {
        method: 'POST',
        body: JSON.stringify({
          action: 'trip',
          reason: 'Operator manual emergency stop',
        }),
      });
      pushToast(t('全局紧急熔断已激活', 'Global circuit breaker tripped'));
      await refreshState();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, pushToast, refreshState, requestConfirm, t]);

  /**
   * 解除全局紧急熔断（`POST /api/control/circuit-breaker` `{ action: 'reset' }`）。
   */
  const handleResetCircuitBreaker = useCallback(async () => {
    const confirmed = await requestConfirm({
      title: t('确认解除全局紧急熔断', 'Confirm Resetting Global Circuit Breaker'),
      message: t(
        '解除后已启用的策略实例将恢复正常事前风控评估与发单。请确认异常已排查完毕。',
        'Enabled strategies will resume order evaluation under pre-trade risk guards. Proceed?'
      ),
      confirmLabel: t('确认解除熔断', 'Reset Kill-Switch'),
      danger: false,
    });
    if (!confirmed) return;

    try {
      await adminApiFetch(apiConfig, '/api/control/circuit-breaker', {
        method: 'POST',
        body: JSON.stringify({ action: 'reset' }),
      });
      pushToast(t('全局紧急熔断已解除', 'Global circuit breaker reset'));
      await refreshState();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, pushToast, refreshState, requestConfirm, t]);

  if (!authState) {
    return (
      <>
        <AuthGate apiOrigin={apiOrigin} onAuthenticated={handleAuthenticated} />
        <ToastStack items={toasts} />
      </>
    );
  }

  const pageMeta = ADMIN_PAGE_INDEX.get(activeView) || ADMIN_MENU_GROUPS[0].pages[0];

  const renderActivePage = (): React.ReactElement => {
    switch (activeView) {
      case 'adm-overview':
        return <OverviewPage state={dashState} onNavigate={handleSelectView} />;
      case 'adm-live-monitor':
        return (
          <LiveMonitorPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onOpenStrategyDetail={(instanceId) => setDetail({ instanceId })}
          />
        );
      case 'adm-strategy-records':
        return (
          <StrategyRecordsPage
            apiConfig={apiConfig}
            state={dashState}
            onOpenStrategyDetail={(instanceId) => setDetail({ instanceId })}
          />
        );
      case 'adm-exchange-ledger':
        return (
          <ExchangeLedgerPage
            state={dashState}
            apiConfig={apiConfig}
            onRefreshGlobal={refreshState}
            onOpenStrategyDetail={(instanceId, position) => setDetail({ instanceId, position })}
            onToast={pushToast}
          />
        );
      case 'adm-opportunities':
        return <OpportunitiesPage state={dashState} />;
      case 'adm-market':
        return <MarketBooksPage state={dashState} />;
      case 'adm-funding':
        return <FundingPage state={dashState} />;
      case 'adm-accounts':
        return (
          <AccountsPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onOpenCreateAccount={() => {
              setEditingAccount(null);
              setAccountModalOpen(true);
            }}
            onOpenEditAccount={(acc) => {
              setEditingAccount(acc);
              setAccountModalOpen(true);
            }}
          />
        );
      case 'adm-catalog':
        return <CatalogPage apiConfig={apiConfig} onToast={pushToast} />;
      case 'adm-precision':
        return <PrecisionPage apiConfig={apiConfig} onToast={pushToast} />;
      case 'adm-rules':
        return (
          <RulesPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onOpenCreateRule={() => {
              setEditingRule(null);
              setRuleModalOpen(true);
            }}
            onOpenEditRule={(rule) => {
              setEditingRule(rule);
              setRuleModalOpen(true);
            }}
          />
        );
      case 'adm-subscriptions':
        return (
          <SubscriptionsPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
          />
        );
      case 'adm-wizard':
        return (
          <WizardPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onOpenGuide={(arch) => setGuideModalArch(arch)}
            onNavigateInstances={() => handleSelectView('adm-instances')}
          />
        );
      case 'adm-instances':
        return (
          <InstancesPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onOpenCreateInstance={() => {
              setEditingInstance(null);
              setInstanceModalOpen(true);
            }}
            onOpenEditInstance={(inst) => {
              setEditingInstance(inst);
              setInstanceModalOpen(true);
            }}
            onOpenStrategyDetail={(instanceId) => setDetail({ instanceId })}
          />
        );
      case 'adm-leaderboard':
        return <LeaderboardPage state={dashState} />;
      case 'adm-backtest':
        return (
          <BacktestPage
            apiConfig={apiConfig}
            onToast={pushToast}
            onRequestConfirm={requestConfirm}
            onRefresh={refreshState}
            onNavigateInstances={() => handleSelectView('adm-instances')}
          />
        );
      case 'adm-quant-ml':
        return (
          <QuantMlPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
          />
        );
      case 'adm-wallets':
        return (
          <WalletsPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-treasury':
        return (
          <TreasuryPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-hedge':
        return (
          <MacroHedgePage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-global':
        return (
          <GlobalStatusPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onTripCircuitBreaker={handleTripCircuitBreaker}
            onResetCircuitBreaker={handleResetCircuitBreaker}
          />
        );
      case 'adm-risk':
        return (
          <DailyRiskLimitsPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
          />
        );
      case 'adm-ceiling':
        return (
          <RiskCeilingIsolationPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
            onResetCircuitBreaker={handleResetCircuitBreaker}
          />
        );
      case 'adm-alerts':
        return (
          <AlertsWebhookPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
          />
        );
      case 'adm-fleet':
        return (
          <FleetNodesPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-placement':
        return (
          <PlacementPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
          />
        );
      case 'adm-cluster':
        return (
          <ClusterShardsPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-users':
        return (
          <UsersSessionsPage
            apiConfig={apiConfig}
            onToast={pushToast}
            onRequestConfirm={requestConfirm}
          />
        );
      case 'adm-system':
        return (
          <ConfigAuditPage
            state={dashState}
            apiConfig={apiConfig}
            onToast={pushToast}
            onRefresh={refreshState}
            onRequestConfirm={requestConfirm}
          />
        );
      default:
        return <OverviewPage state={dashState} onNavigate={handleSelectView} />;
    }
  };

  return (
    <>
      <AdminFrame current={pageMeta} pageTab={detail ? null : pageTabs.selected} navigate={handleSelectView} state={dashState}
        toolbar={
          <TopToolbar
            session={authState.session}
            permissions={authState.permissions}
            wsStatus={wsStatus}
            state={dashState}
            apiOrigin={apiOrigin}
            onChangeApiOrigin={handleChangeApiOrigin}
            onOpenGlobalStatus={() => handleSelectView('adm-global')}
            onTripCircuitBreaker={handleTripCircuitBreaker}
            onResetCircuitBreaker={handleResetCircuitBreaker}
            onOpenPasskeys={() => setPasskeyModalOpen(true)}
            onLogout={handleLogout}
          />
        }
      >
        <Suspense
          fallback={
            <div className="panel">
              <div className="panel-body muted">
                {t('正在加载模块...', 'Loading module...')}
              </div>
            </div>
          }
        >
          {/* 进入详情时保留原列表的筛选条件、页码和选中标签。 */}
          <React.Activity mode={detail ? 'hidden' : 'visible'}>
            <PageTabContext value={pageTabs}>{renderActivePage()}</PageTabContext>
          </React.Activity>
          {detail && (
            <PageTabContext value={detailTabs}>
              <StrategyDetailPage
                instanceId={detail.instanceId}
                ledgerPosition={detail.position}
                state={dashState}
                apiConfig={apiConfig}
                onToast={pushToast}
                onRefresh={refreshState}
                onRequestConfirm={requestConfirm}
                onBack={() => setDetail(null)}
                onOpenGuide={(arch) => setGuideModalArch(arch)}
              />
            </PageTabContext>
          )}
        </Suspense>
      </AdminFrame>

      <Suspense fallback={null}>
        {accountModalOpen ? (
          <AccountModal
            open={accountModalOpen}
            editingAccount={editingAccount}
            apiConfig={apiConfig}
            onToast={pushToast}
            onSaved={refreshState}
            onClose={() => setAccountModalOpen(false)}
          />
        ) : null}

        {ruleModalOpen ? (
          <RuleModal
            open={ruleModalOpen}
            editingRule={editingRule}
            accounts={dashState?.accounts ?? []}
            apiConfig={apiConfig}
            onToast={pushToast}
            onSaved={refreshState}
            onClose={() => setRuleModalOpen(false)}
          />
        ) : null}

        {instanceModalOpen ? (
          <InstanceModal
            open={instanceModalOpen}
            editingInstance={editingInstance}
            accounts={dashState?.accounts ?? []}
            apiConfig={apiConfig}
            onToast={pushToast}
            onSaved={refreshState}
            onClose={() => setInstanceModalOpen(false)}
            onRequestConfirm={requestConfirm}
          />
        ) : null}

        {guideModalArch ? (
          <StrategyGuideModal
            open={Boolean(guideModalArch)}
            initialArchetype={guideModalArch}
            onClose={() => setGuideModalArch(null)}
          />
        ) : null}

        {passkeyModalOpen ? (
          <PasskeyManagerModal
            open={passkeyModalOpen}
            apiConfig={apiConfig}
            onToast={pushToast}
            onClose={() => setPasskeyModalOpen(false)}
          />
        ) : null}
      </Suspense>

      <ConfirmDialog dialog={confirmDialog} onResolve={resolveConfirm} />
      <ToastStack items={toasts} />
    </>
  );
}
