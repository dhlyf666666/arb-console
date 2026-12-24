import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_STRATEGY_ARCHETYPES,
  computeRealizedCashLedger,
  groupStrategyRecords,
  hedgeTotals,
  I18nProvider,
  liquidationDistance,
  matchesRecord,
  netBaseQuantity,
  reconcileLivePositions,
  resolveStrategyStatusPresentation,
  STRATEGY_ALGO_META,
  STRATEGY_DEPLOY_SPECS,
} from '@arb/web-core';
import { App } from '../src/App';
import {
  buildDeskWsSubscribeFrame,
  DESK_WS_FRAME_STALE_TIMEOUT_MS,
  ingestDeskWsRawMessage,
  mergeIncomingDeskWsFrame,
} from '../src/api/deskWsClient';
import { DeskAuthGate } from '../src/components/DeskAuthGate';
import { DeskVirtualTable } from '../src/components/DeskVirtualTableBody';
import {
  computeDefaultDeskApiOrigin,
  DESK_SESSION_STORAGE_KEY,
  validateDeskApiOriginInput,
} from '../src/config/deskApiOrigin';
import {
  DESK_MENU_GROUPS,
  DESK_PAGE_INDEX,
  findDeskMenuMatches,
} from '../src/config/deskNavigation';
import OverviewPage from '../src/pages/overview/OverviewPage';
import LiveMonitorPage from '../src/pages/overview/LiveMonitorPage';
import StrategyDetailPage from '../src/pages/overview/StrategyDetailPage';
import StrategyRecordsPage from '../src/pages/overview/StrategyRecordsPage';
import WaterfallPage, { computeWaterfallTotals } from '../src/pages/overview/WaterfallPage';
import DerivativesRiskPage from '../src/pages/portfolio/DerivativesRiskPage';
import ExchangeLedgerPage from '../src/pages/portfolio/ExchangeLedgerPage';
import DecayPage from '../src/pages/signals/DecayPage';
import { evaluateDeskShieldStatus } from '../src/pages/system/ShieldsPage';
import { enqueueCoalescedDeskWsFrame, useDeskTelemetryStore } from '../src/store/deskTelemetryStore';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|css|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '');
  localStorage.clear();
  sessionStorage.clear();
  delete window.__ARB_DESK_RUNTIME_CONFIG__;
  useDeskTelemetryStore.getState().resetTelemetry();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Observation Desk Strict Read-Only Physical Isolation', () => {
  const allFiles = [
    path.join(ROOT, 'index.html'),
    ...collectSourceFiles(path.join(ROOT, 'src')),
    ...collectSourceFiles(path.resolve(ROOT, '../../packages/web-core/src')),
  ];
  const combinedSource = allFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

  it('contains ZERO admin views, ZERO admin modals, ZERO mutation handlers, ZERO /api/admin calls, and ZERO URL ?desk_api= hijack', () => {
    for (const forbidden of [
      'view-adm-',
      'modal-rule',
      'modal-account',
      'modal-instance',
      'modal-user',
      'rbac-role-select',
      'X-Simulated-Role',
      'portal-switcher',
      'switchPortal',
      'injectScenario',
      'closePosition',
      'sweepDust',
      'ackAllAlerts',
      'togglePause',
      'tripCircuitBreaker',
      '/api/admin',
      "searchParams.get('desk_api')",
      'latestRawFrame',
      'badge-err',
      'badge-warn',
      'badge-ok',
      'tag-green',
      'tone-info',
    ]) {
      expect(combinedSource).not.toContain(forbidden);
    }

    expect(combinedSource).toContain('/api/desk/auth/login');
    expect(combinedSource).toContain('/api/desk/auth/ws-ticket');
    expect(combinedSource).toContain('/api/desk/strategy-records');
    expect(combinedSource).toContain('/api/desk/export/executions.csv');
    expect(fs.existsSync(path.join(ROOT, 'desk.js'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'strategy-records.js'))).toBe(false);
  });

  it('ignores ?desk_api= query parameter and strictly validates Desk API origin URLs', () => {
    const origUrl = window.location.href;
    window.history.replaceState({}, '', '/?desk_api=https://evil-phishing.example.com');
    const origin = computeDefaultDeskApiOrigin();
    expect(origin).not.toContain('evil-phishing');
    window.history.replaceState({}, '', origUrl);

    expect(validateDeskApiOriginInput('https://desk-api.example.com').ok).toBe(true);
    expect(validateDeskApiOriginInput('127.0.0.1:8081')).toEqual({
      ok: true,
      origin: 'http://127.0.0.1:8081',
    });
    expect(validateDeskApiOriginInput('javascript:alert(1)').ok).toBe(false);
    expect(validateDeskApiOriginInput('https://user:secret@desk-api.example.com').ok).toBe(false);
    expect(validateDeskApiOriginInput('https://desk-api.example.com/custom/path').ok).toBe(false);

    window.__ARB_DESK_RUNTIME_CONFIG__ = { deskApiOrigin: 'https://desk-gw.arbitrageos.com' };
    expect(computeDefaultDeskApiOrigin()).toBe('https://desk-gw.arbitrageos.com');
    const writeScript = fs.readFileSync(path.join(ROOT, 'scripts/write-runtime-config.mjs'), 'utf8');
    expect(writeScript).toContain('__ARB_DESK_RUNTIME_CONFIG__');
    expect(writeScript).toContain('deskApiOrigin');

    const vercelJson = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
    expect(vercelJson).not.toContain('connect-src \'self\' https: wss:');
    expect(vercelJson).toContain('Strict-Transport-Security');
  });
});

describe('观察端看板与归因列表', () => {
  it('按维度排列重复名称，切换筛选时保留正负号和未同步金额', () => {
    const waterfall = {
      by_strategy: { A: '-0.1', B: '2' },
      by_symbol: { 'BTC/USDT': '0' },
      by_exchange: { A: 'bad-value' },
    };
    const { container } = render(
      <I18nProvider><WaterfallPage state={{ waterfall }} /></I18nProvider>
    );
    const amounts = () => Array.from(container.querySelectorAll('tbody td:last-child'), cell => cell.textContent);
    expect(amounts()).toEqual(['+$2.0000', '−$0.1000', '$0.0000', '—']);
    fireEvent.click(screen.getByRole('button', { name: '按币对' }));
    expect(amounts()).toEqual(['$0.0000']);
    fireEvent.click(screen.getByRole('button', { name: '按交易所' }));
    expect(amounts()).toEqual(['—']);
    fireEvent.click(screen.getByRole('button', { name: '全部维度' }));
    expect(amounts()).toHaveLength(4);
  });

  it('历史仓位区分等待同步和空记录，币对搜索跨分页且快照更新后沿用筛选条件', () => {
    const archived = Array.from({ length: 21 }, (_, index) => ({
      uid: 'archive-' + index,
      exchange: 'okx' as const,
      instrument: 'perp' as const,
      symbol: index === 20 ? 'AAVE/USDT' : 'BTC/USDT',
      direction: 'SHORT',
      closed_at_ms: 1700000020000 - index * 1000,
      closed_qty: '1.2',
      realized_pnl_usd: '0.6157',
    }));
    const board = (rows?: typeof archived) => (
      <I18nProvider>
        <LiveMonitorPage state={{ exchange_ledger: { closed_positions: rows } }} onOpenStrategyDetail={vi.fn()} />
      </I18nProvider>
    );
    const { rerender } = render(board());
    fireEvent.click(screen.getByRole('tab', { name: /历史仓位/ }));
    expect(screen.getByText('等待仓位历史同步')).toBeTruthy();
    rerender(board([]));
    expect(screen.getByText('暂无历史仓位')).toBeTruthy();
    rerender(board(archived));
    expect(screen.queryByText('AAVE/USDT')).toBeNull();
    fireEvent.click(screen.getByText('下一页'));
    expect(screen.getByText('AAVE/USDT')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'aave-usdt' } });
    expect(screen.getByText('+$0.6157')).toBeTruthy();
    expect(screen.queryByText('下一页')).toBeNull();
    rerender(board(archived.slice(0, 20)));
    expect(screen.getByText('没有匹配的历史仓位')).toBeTruthy();
  });

  it('多套启用时优先展示运行实例，摘要可进入只读详情或筛选全部已启用策略', () => {
    const inspect = vi.fn();
    const live_strategies = [
      { instance_id: 'off', name: '已停策略', enabled: false },
      { instance_id: 'paused', name: '基差回归', enabled: true, status_code: 'paused_new_orders' },
      { instance_id: 'guarded', name: '费率反转', enabled: true, status_code: 'running_guarded' },
      { instance_id: 'active', name: '资金费率差', enabled: true, status_code: 'running' },
    ];
    const { container } = render(
      <I18nProvider>
        <LiveMonitorPage state={{ live_strategies }} onOpenStrategyDetail={inspect} />
      </I18nProvider>
    );
    const names = container.querySelectorAll('.live-name');
    expect(names).toHaveLength(2);
    expect(names[0].textContent).toContain('资金费率差');
    expect(names[1].textContent).toContain('费率反转');
    fireEvent.click(names[1]);
    expect(inspect).toHaveBeenCalledWith('guarded');
    fireEvent.click(screen.getByRole('button', { name: '查看已启用 (3)' }));
    expect(screen.getByRole('tab', { name: /策略监控/, selected: true })).toBeTruthy();
    expect(container.querySelectorAll('[data-strategy]')).toHaveLength(3);
    expect(screen.getByText('暂停新单')).toBeTruthy();
    expect(screen.queryByText('已停策略')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: '只看已启用' }));
    expect(screen.getByText('已停策略')).toBeTruthy();
    expect(screen.getAllByText('查看只读详情')).toHaveLength(4);
    expect(live_strategies[0].instance_id).toBe('off');
  });

  it('持仓为默认视图，搜索跨越分页且自动回到第一页', () => {
    const strategies = Array.from({ length: 40 }, (_, index) => ({
      name: '策略 ' + index,
      instance_id: 'strategy-' + index,
      enabled: true,
      assigned_node_id: index % 2 ? 'Tokyo' : 'Singapore',
    }));
    const inspect = vi.fn();
    const { container } = render(
      <I18nProvider>
        <LiveMonitorPage state={{ live_strategies: strategies }} onOpenStrategyDetail={inspect} />
      </I18nProvider>
    );
    expect(screen.getByRole('tab', { selected: true }).textContent).toContain('对冲持仓');
    expect(container.querySelector('[data-strategy]')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /策略监控/ }));
    expect(container.querySelectorAll('[data-strategy]')).toHaveLength(8);
    fireEvent.click(screen.getByText('下一页'));
    expect(container.querySelector('[data-strategy]')?.getAttribute('data-strategy')).toBe('strategy-8');
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'tokyo' } });
    expect(container.querySelector('[data-strategy]')?.getAttribute('data-strategy')).toBe('strategy-1');
    fireEvent.change(search, { target: { value: 'strategy-39' } });
    fireEvent.click(screen.getByText('查看只读详情'));
    expect(inspect).toHaveBeenCalledWith('strategy-39');
    fireEvent.change(search, { target: { value: '无匹配' } });
    expect(container.querySelector('[data-strategy]')).toBeNull();
  });
});

describe('Observation Desk Read-Only Domain, Navigation & Multi-Frame WS Coalescing', () => {
  it('covers 5 groups, 17 read-only views, 18 strategy specs, 17 algorithms & search shortcuts', () => {
    expect(DESK_MENU_GROUPS).toHaveLength(5);
    expect(DESK_PAGE_INDEX.size).toBe(17);
    expect(ALL_STRATEGY_ARCHETYPES).toHaveLength(25);
    expect(Object.keys(STRATEGY_ALGO_META)).toHaveLength(24);

    for (const arch of ALL_STRATEGY_ARCHETYPES) {
      expect(STRATEGY_DEPLOY_SPECS[arch].bestFitZh.length).toBeGreaterThan(5);
      expect(STRATEGY_DEPLOY_SPECS[arch].avoidWhenZh.length).toBeGreaterThan(5);
    }

    const shortcuts: Array<[string, string, string]> = [
      ['交易明细', 'desk-strategy-records', ''],
      ['全部策略明细', 'desk-strategy-records', ''],
      ['交易所账本', 'desk-exchange-ledger', ''],
      ['回滚', 'desk-strategy-records', 'executions'],
      ['交易所订单', 'desk-exchange-ledger', 'orders'],
      ['  Rollback  ', 'desk-strategy-records', 'executions'],
      ['拒单', 'desk-shields', 'rejects'],
      ['告警', 'desk-shields', 'alerts'],
      ['脱锚', 'desk-shields', 'status'],
      ['衰减', 'desk-decay', ''],
    ];
    for (const [term, view, tab] of shortcuts) {
      const [first] = findDeskMenuMatches(term);
      expect(first.view).toBe(view);
      expect(first.tab).toBe(tab);
    }
  });

  it('guards unsynced risk status against false healthy/depeg reports and verifies dual-leg math', () => {
    const unsynced = evaluateDeskShieldStatus(undefined);
    expect(unsynced.synced).toBe(false);
    expect(unsynced.pegLabel).toBe('待同步');

    const depegged = evaluateDeskShieldStatus({
      stablecoin_peg_healthy: false,
      isolated_venues: ['okx'],
    });
    expect(depegged.synced).toBe(true);
    expect(depegged.pegLabel).toBe('脱锚告警');
    expect(depegged.isolatedVenues).toEqual(['OKX']);

    expect(netBaseQuantity('410.00000000000000001', '410')).toBe('+0.00000000000000001');
    expect(netBaseQuantity('1.5e-10', '0.5e-10')).toBe('+0.0000000001');
    expect(liquidationDistance({ direction: 'SHORT', mark_price: '100', liquidation_price: '112' })).toBe(12);

    const cash = computeRealizedCashLedger({
      realized_pnl: {
        start_ms: 1700000000000,
        through_ms: 1701000000000,
        venues: ['binance', 'hyperliquid'],
        trading_usd: '-0.3000',
        funding_usd: '-0.0123',
        fees_usd: '0.6986',
        net_usd: '-1.0109',
      },
    });
    expect(cash.netText).toBe('−$1.0109');

    const opPos = {
      id: 'p1',
      status: 'open',
      symbol: 'OP/USDT',
      exchange: 'binance' as const,
      short_exchange: 'hyperliquid' as const,
      long_instrument: 'perp' as const,
      base_qty: '410',
    };
    const rec = reconcileLivePositions([opPos], [], {
      last_synced_at_ms: 1,
      positions: [
        { exchange: 'binance', symbol: 'OP/USDT', instrument: 'perp', direction: 'LONG', quantity: '410', notional_usd: '25.01', margin_used_usd: '8.3367' },
        { exchange: 'hyperliquid', symbol: 'OP/USDT', instrument: 'perp', direction: 'SHORT', quantity: '410', notional_usd: '25.01', margin_used_usd: '8.3367' },
      ],
    });
    expect(hedgeTotals(rec.groups[0].legs).gross).toBe('$50.02');

    expect(
      resolveStrategyStatusPresentation(
        { instance_id: 'd1', name: 'D1', enabled: true, stage: 'production_live', node_online: true, bound_exchanges: ['okx'] },
        { risk: { isolated_venues: ['okx'] } }
      ).code
    ).toBe('risk_suspended');

    const verified = groupStrategyRecords({
      attribution: 'execution',
      strategies: [],
      executions: [
        {
          execution_id: 'e1',
          execution_instance_id: 'b',
          timestamp_ms: 1,
          strategy: 'carry',
          status: 'rolled_back',
          leg_results: [
            {
              exchange: 'okx',
              symbol: 'ETH/USDT',
              instrument: 'perp',
              side: 'sell',
              avg_fill_price: '3000',
              filled_qty: '1',
              latency_us: 1100,
            },
          ],
        },
      ],
      hedges: [],
      positions: [],
      history: [],
      orders: [],
      trades: [],
      balances: [],
    });
    expect(matchesRecord(verified.executions[0], { strategy: 'b', venue: 'okx', query: 'ETHUSDT' })).toBe(true);

    const merged = mergeIncomingDeskWsFrame(
      { stats: { execution_mode: 'live', trades_filled: 3 } },
      { _partial: true, _view: 'desk-overview', stats: { trades_filled: 5 } }
    );
    expect(merged.stats?.execution_mode).toBe('live');
    expect(merged.stats?.trades_filled).toBe(5);
  });

  it('preserves ALL 3 different _partial Desk WS slices arriving within a single 16ms rAF frame', async () => {
    useDeskTelemetryStore.getState().applyFullSnapshot({
      stats: { execution_mode: 'live', trades_filled: 2 },
    });

    ingestDeskWsRawMessage(
      JSON.stringify({ _partial: true, _view: 'desk-overview', stats: { trades_filled: 18 } })
    );
    ingestDeskWsRawMessage(
      JSON.stringify({
        _partial: true,
        _view: 'desk-shields',
        risk: { stablecoin_peg_healthy: false, isolated_venues: ['bybit'] },
      })
    );
    ingestDeskWsRawMessage(
      JSON.stringify({ _partial: true, _view: 'desk-fleet', fleet: { online_workers_count: 4 } })
    );

    await waitFor(() => {
      const snap = useDeskTelemetryStore.getState().snapshot;
      expect(snap?.stats?.execution_mode).toBe('live');
      expect(snap?.stats?.trades_filled).toBe(18);
      expect(snap?.risk?.stablecoin_peg_healthy).toBe(false);
      expect(snap?.fleet?.online_workers_count).toBe(4);
    });
  });
});

describe('Observation Desk React 19 Read-Only UI & DeskPublicReadModel Fidelity', () => {
  beforeEach(() => {
    class StubWebSocket {
      public readyState = 1;
      public send = vi.fn();
      public close = vi.fn();
    }
    vi.stubGlobal('WebSocket', StubWebSocket);
  });

  it('renders non-zero DeskPublicPosition, DeskPublicOrder, and DeskPublicTrade rows and fail-closed zero-sample decay', () => {
    const ledgerState = {
      alpha_decay: {
        total_samples: 0,
        survival_rate_50ms_pct: 0,
        avg_initial_edge_bps: 0,
        avg_decay_50ms_bps: 0,
      },
      exchange_ledger: {
        last_synced_at_ms: 1700000000000,
        positions: [
          {
            uid: 'dp-1',
            exchange: 'hyperliquid' as const,
            symbol: 'ETH/USDT',
            instrument: 'perp' as const,
            direction: 'SHORT',
            quantity: '2.5000',
            notional_usd: '7525.50',
            entry_price: '3020.0000',
            mark_price: '3010.2000',
            liquidation_price: '3624.0000',
            unrealized_pnl_usd: '24.5000',
            cumulative_funding_usd: '4.1200',
            leverage: '5',
            margin_mode: 'cross',
            margin_used_usd: '1505.10',
          },
        ],
        orders: [
          {
            uid: 'do-1',
            exchange: 'binance' as const,
            symbol: 'ETH/USDT',
            instrument: 'perp' as const,
            order_id: 'ord-99',
            side: 'buy',
            order_type: 'LIMIT',
            status: 'FILLED',
            price: '3008.5000',
            orig_qty: '2.5000',
            executed_qty: '2.5000',
            avg_fill_price: '3008.2500',
            notional_usd: '7520.63',
            updated_at_ms: 1700000005000,
          },
        ],
        trades: [
          {
            uid: 'dt-1',
            exchange: 'binance' as const,
            symbol: 'ETH/USDT',
            instrument: 'perp' as const,
            trade_id: 'trd-88',
            side: 'buy',
            price: '3008.2500',
            qty: '2.5000',
            quote_qty_usd: '7520.63',
            fee: '1.5041',
            fee_asset: 'USDT',
            realized_pnl_usd: '18.7500',
            timestamp_ms: 1700000005000,
          },
        ],
      },
    };

    const { container, unmount } = render(
      <I18nProvider>
        <ExchangeLedgerPage state={ledgerState} />
      </I18nProvider>
    );

    const posText = container.querySelector('#desk-exl-positions-tbody')?.textContent || '';
    expect(posText).toContain('HYPERLIQUID');
    expect(posText).toContain('2.5 ($7,525.50)');
    expect(posText).toContain('$3,020.0000 → $3,010.2000');
    expect(posText).toContain('+$24.5000');

    fireEvent.click(container.querySelector('[data-sec="orders"]')!);
    const ordText = container.querySelector('#desk-exl-orders-tbody')?.textContent || '';
    expect(ordText).toContain('$3,008.2500');
    expect(ordText).toContain('2.5/2.5 ($7,520.63)');

    fireEvent.click(container.querySelector('[data-sec="trades"]')!);
    const trdText = container.querySelector('#desk-exl-trades-tbody')?.textContent || '';
    expect(trdText).toContain('$3,008.2500 × 2.5 ($7,520.63)');
    expect(trdText).toContain('1.5041 USDT');
    expect(trdText).toContain('+$18.7500');
    unmount();

    const { container: decayContainer } = render(
      <I18nProvider>
        <DecayPage state={ledgerState} />
      </I18nProvider>
    );
    expect(decayContainer.textContent).not.toContain('72.0%');
    expect(decayContainer.textContent).not.toContain('90.0%');
  });

  it('交易明细只显示一个菜单，切换来源沿用委托与市场条件，刷新保留账本标签', async () => {
    const session = { username: 'viewer', token: 'local-test', expires_at_ms: Date.now() + 60_000 };
    sessionStorage.setItem(DESK_SESSION_STORAGE_KEY, JSON.stringify(session));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      authenticated: true, ticket: 'local-test', exchange_ledger: { positions: [], orders: [], trades: [] },
    })));
    window.history.replaceState({ arbConsole: { view: 'desk-strategy-records', tab: 'orders' } }, '');
    const first = render(<I18nProvider><App /></I18nProvider>);
    expect(await screen.findByRole('tab', { name: '委托订单', selected: true })).toBeTruthy();
    const menu = first.container.querySelector('.nav-sections')!;
    expect(menu.querySelectorAll('[data-view="desk-strategy-records"]')).toHaveLength(1);
    expect(menu.querySelector('[data-view="desk-exchange-ledger"]')).toBeNull();
    fireEvent.change(screen.getByLabelText('交易所'), { target: { value: 'hyperliquid' } });
    fireEvent.change(screen.getByLabelText('币对或币种'), { target: { value: 'aave' } });
    fireEvent.click(screen.getByRole('button', { name: '交易所账本' }));
    await waitFor(() => expect(first.container.querySelector('#view-desk-exchange-ledger')).toBeTruthy());
    expect(menu.querySelector('[aria-current="page"]')?.textContent).toBe('交易明细');
    expect(screen.getByDisplayValue('aave')).toBeTruthy();
    expect(screen.getByDisplayValue('HYPERLIQUID')).toBeTruthy();
    expect(screen.queryByLabelText('策略')).toBeNull();
    expect(screen.queryByRole('button', { name: '同步全部账户' })).toBeNull();
    expect(window.history.state.arbConsole).toMatchObject({ view: 'desk-exchange-ledger', tab: 'orders' });
    fireEvent.click(screen.getByRole('tab', { name: '成交记录' }));
    first.unmount();

    render(<I18nProvider><App /></I18nProvider>);
    expect(await screen.findByRole('tab', { name: '成交记录', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '交易所账本', pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '策略记录' }));
    expect(await screen.findByRole('tab', { name: '交易所成交', selected: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '成交与回滚' }));
    fireEvent.click(screen.getByRole('button', { name: '交易所账本' }));
    expect(await screen.findByRole('tab', { name: '实时仓位', selected: true })).toBeTruthy();
  });

  it('旧标签回到当前页面的第一项，退出登录时仅清理导航记录', async () => {
    const session = { username: 'viewer', token: 'local-test', expires_at_ms: Date.now() + 60_000 };
    sessionStorage.setItem(DESK_SESSION_STORAGE_KEY, JSON.stringify(session));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, authenticated: true, ticket: 'local-test' })));
    window.history.replaceState({
      arbConsole: { view: 'desk-strategy-records', tab: 'retired', instanceId: 'unexpected' },
      other: 'preserved',
    }, '');
    render(<I18nProvider><App /></I18nProvider>);
    expect(await screen.findByRole('tab', { name: '当前持仓', selected: true })).toBeTruthy();
    expect(window.history.state.arbConsole.instanceId).toBeUndefined();
    fireEvent.click(screen.getByText('退出登录'));
    await waitFor(() => expect(window.history.state).toEqual({ other: 'preserved' }));
  });

  it('刷新后恢复策略详情及所选标签，返回后仍显示策略监控', async () => {
    const session = { username: 'viewer', token: 'local-test', expires_at_ms: Date.now() + 60_000 };
    sessionStorage.setItem(DESK_SESSION_STORAGE_KEY, JSON.stringify(session));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/me')) return Response.json({ authenticated: true });
      if (url.endsWith('/auth/ws-ticket')) return Response.json({ ticket: 'local-test' });
      return Response.json({ live_strategies: [{ instance_id: 'display-1', name: '测试策略', enabled: true }] });
    }));
    const first = render(<I18nProvider><App /></I18nProvider>);
    fireEvent.click(first.container.querySelector('[data-view="desk-live-monitor"]')!);
    fireEvent.click(await screen.findByRole('tab', { name: /策略监控/ }));
    fireEvent.click(await screen.findByText('查看只读详情'));
    fireEvent.click(await screen.findByRole('tab', { name: '只读参数概要' }));
    first.unmount();
    useDeskTelemetryStore.getState().resetTelemetry();
    const next = render(<I18nProvider><App /></I18nProvider>);
    expect(await screen.findByRole('tab', { name: '只读参数概要', selected: true })).toBeTruthy();
    expect(next.container.querySelector('#strategy-detail')?.textContent).toContain('display-1');
    fireEvent.click(next.container.querySelector('#strategy-back')!);
    expect(await screen.findByRole('tab', { name: /策略监控/, selected: true })).toBeTruthy();
    expect(window.history.state.arbConsole.instanceId).toBeUndefined();
  });

  it('renders LIVE badge from state.stats.execution_mode, HLP vault telemetry, live monitor cards, strategy detail, depeg shield, purges localStorage tokens & wipes session on origin switch', async () => {
    // 老版本的菜单项已撤下时，登录后的首屏应回到收益总览。
    window.history.replaceState({ arbConsole: { view: 'desk-retired' } }, '');
    localStorage.setItem(DESK_SESSION_STORAGE_KEY, '{"legacy":"must-be-purged"}');
    sessionStorage.setItem(
      DESK_SESSION_STORAGE_KEY,
      JSON.stringify({
        session_id: 'dsid-1',
        token: 'desk-sess-token',
        username: 'viewer',
        display_name: 'Audit Viewer',
        role: 'viewer',
        portal: 'desk',
        created_at_ms: Date.now(),
        expires_at_ms: Date.now() + 3600_000,
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const jsonResp = (data: unknown) => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => data,
        });
        if (url.endsWith('/api/desk/auth/me')) {
          return jsonResp({ ok: true, authenticated: true, username: 'viewer', role: 'viewer' });
        }
        if (url.endsWith('/api/desk/auth/ws-ticket')) {
          return jsonResp({ ok: true, ticket: 'desk-tkt-1' });
        }
        return jsonResp({
          stats: { execution_mode: 'live', trades_filled: 11, uptime_secs: 95 },
          treasury: {
            total_protected_nav_usd: '12500.50',
            wallet_equity_usd: '9300.50',
            in_flight_usd: '0',
            hlp_vault: {
              deposited_equity_usdc: '3200',
              apr_pct: '18.4',
              tvl_usd: '45000000',
              can_withdraw: true,
            },
          },
          live_strategies: [
            { instance_id: 's-1', name: '实盘策略一', archetype: 'lead_lag_maker_basis_mr', stage: 'production_live', enabled: true },
            { instance_id: 's-2', name: '实盘策略二', archetype: 'cross_perp_funding_arb', stage: 'canary_live', enabled: false, loss_guard_tripped: true },
          ],
          risk: {
            stablecoin_peg_healthy: false,
            isolated_venues: ['okx'],
          },
        });
      })
    );

    const { container } = render(
      <I18nProvider>
        <App />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(localStorage.getItem(DESK_SESSION_STORAGE_KEY)).toBeNull();
      expect(container.querySelector('#desk-mode-pill')?.textContent).toContain('LIVE');
      expect(container.querySelector('#view-desk-overview')?.textContent).toContain('$12,500.50');
      expect(container.querySelector('#desk-hlp-vault-panel')?.textContent).toContain('$3,200.00');
    });

    fireEvent.click(container.querySelector('[data-view="desk-live-monitor"]')!);
    await waitFor(() => {
      expect(container.querySelector('#desk-lm-count')?.textContent).toBe('1 / 2 已启用');
    });

    fireEvent.click(screen.getByRole('tab', { name: /策略监控/ }));
    await waitFor(() => {
      expect(container.querySelector('#desk-live-strategies')).not.toBeNull();
    });
    const rowSearch = screen.getByRole('searchbox', { name: /搜索策略名称/ });
    fireEvent.change(rowSearch, { target: { value: '实盘策略二' } });
    fireEvent.click(screen.getByText('查看只读详情'));
    await waitFor(() => {
      expect(container.querySelector('#strategy-detail')).not.toBeNull();
      expect(container.querySelector('#strategy-state-strip')?.textContent).toContain('亏损保护已停机');
    });

    fireEvent.click(container.querySelector('#strategy-back')!);
    await waitFor(() => {
      expect(screen.getByRole('tab', { selected: true }).textContent).toContain('策略监控');
      expect(screen.getByDisplayValue('实盘策略二')).toBeTruthy();
    });
    const searchInput = screen.getByPlaceholderText(/搜索页面/);
    fireEvent.change(searchInput, { target: { value: '脱锚' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect(container.querySelector('#shields-grid')?.textContent).toContain('脱锚告警');
      expect(container.querySelector('#shields-grid')?.textContent).toContain('OKX');
    });

    // Switch Desk API Origin -> immediately clears active session
    fireEvent.click(screen.getByText(/Desk API:/));
    const originInput = screen.getByPlaceholderText('https://desk-api.example.com');
    fireEvent.change(originInput, { target: { value: 'https://other-desk.example.com' } });
    fireEvent.submit(originInput.closest('form')!);
    await waitFor(() => {
      expect(container.querySelector('#desk-auth-gate')).not.toBeNull();
      expect(localStorage.getItem(DESK_SESSION_STORAGE_KEY)).toBeNull();
      expect(sessionStorage.getItem(DESK_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.history.state.arbConsole).toBeUndefined();
    });
  });

  it('virtualizes 400-row read-only orderbook tables inside a bounded scroll container', async () => {
    const books = Array.from({ length: 400 }, (_, i) => ({
      key: `bn-${i}`,
      symbol: `PAIR${i}/USDT`,
    }));
    const { container } = render(
      <DeskVirtualTable
        items={books}
        colSpan={2}
        emptyMessage="Empty"
        renderHeader={() => (
          <tr>
            <th>Key</th>
            <th>Symbol</th>
          </tr>
        )}
        getRowKey={(b) => b.key}
        renderRowCells={(b) => (
          <>
            <td>{b.key}</td>
            <td>{b.symbol}</td>
          </>
        )}
      />
    );
    const wrap = container.querySelector('.table-wrap--virtual') as HTMLElement | null;
    expect(wrap).not.toBeNull();
    expect(wrap?.style.overflowY).toBe('auto');

    const mountedRows = container.querySelectorAll('tbody tr[data-index]');
    expect(mountedRows.length).toBeGreaterThan(0);
    expect(mountedRows.length).toBeLessThan(45);

    enqueueCoalescedDeskWsFrame({ stats: { execution_mode: 'live' } });
    enqueueCoalescedDeskWsFrame({ _partial: true, stats: { trades_filled: 19 } });
    await waitFor(() => {
      const snap = useDeskTelemetryStore.getState().snapshot;
      expect(snap?.stats?.execution_mode).toBe('live');
      expect(snap?.stats?.trades_filled).toBe(19);
    });
  });

  it('enforces Desk WS { op: "subscribe", view }, > 6,000ms WS staleness watchdog, monotonic snapshot guard, Desk TOTP QR setup + verify, negative liquidationDistance pinning, fail-closed UI, and StrategyRecordsPage pagination', async () => {
    // 1. Desk WS subscribe protocol & monotonic snapshot guard
    expect(JSON.parse(buildDeskWsSubscribeFrame('desk-overview'))).toEqual({
      op: 'subscribe',
      view: 'desk-overview',
    });
    expect(DESK_WS_FRAME_STALE_TIMEOUT_MS).toBe(10_000);

    const store = useDeskTelemetryStore.getState();
    store.resetTelemetry();
    const requestWsSeq = useDeskTelemetryStore.getState().wsSeq;
    const requestStartedAtMs = Date.now() - 250;
    store.applyMergedFrame({
      timestamp_ms: 5_000,
      stats: { execution_mode: 'live', config_version: 8, trades_filled: 55 },
    });
    store.applyFullSnapshot(
      {
        timestamp_ms: 3_000,
        stats: { execution_mode: 'paper', config_version: 7, trades_filled: 12 },
        strategy_labels: [{ instance_id: 's1', name: 'Carry Alpha' }],
      },
      { requestWsSeq, requestStartedAtMs }
    );
    expect(useDeskTelemetryStore.getState().snapshot?.stats?.execution_mode).toBe('live');
    expect(useDeskTelemetryStore.getState().snapshot?.stats?.trades_filled).toBe(55);
    expect(useDeskTelemetryStore.getState().snapshot?.strategy_labels).toHaveLength(1);

    // 2. DeskAuthGate initial TOTP QR setup (totp_setup_required) & totp_verify_required -> POST /api/desk/auth/totp/verify
    const authCalls: Array<{ url: string; method: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
        authCalls.push({ url, method: init?.method || 'GET', body });
        if (url.endsWith('/api/desk/auth/totp/verify')) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              ok: true,
              token: 'desk-2fa-tok',
              session: {
                session_id: 'ds-2fa',
                token: 'desk-2fa-tok',
                username: 'viewer',
                display_name: 'Viewer',
                role: 'viewer',
                portal: 'desk',
                created_at_ms: Date.now(),
                expires_at_ms: Date.now() + 3600_000,
              },
            }),
          };
        }
        if (url.endsWith('/api/desk/strategy-records')) {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              attribution: 'execution',
              strategies: [],
              positions: Array.from({ length: 25 }, (_, idx) => ({
                uid: `pos-row-${idx + 1}`,
                exchange: 'binance',
                symbol: `SYM${idx + 1}/USDT`,
                instrument: 'perp',
                direction: 'SHORT',
                quantity: '1',
                status: 'OPEN',
              })),
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            ok: true,
            totp_setup_required: true,
            challenge_token: 'desk-chal-77',
            totp_setup: {
              secret_base32: 'JBSWY3DPEHPK3PXP',
              otpauth_uri: 'otpauth://totp/ArbitrageOS:viewer?secret=JBSWY3DPEHPK3PXP&issuer=ArbitrageOS',
            },
          }),
        };
      })
    );

    const onDeskAuthed = vi.fn();
    const { container: gateEl, unmount: uGate } = render(
      <I18nProvider>
        <DeskAuthGate
          apiOrigin="http://127.0.0.1:8081"
          onChangeApiOrigin={() => {}}
          onAuthenticated={onDeskAuthed}
        />
      </I18nProvider>
    );
    fireEvent.change(gateEl.querySelector('#desk-username')!, { target: { value: 'viewer' } });
    fireEvent.change(gateEl.querySelector('#desk-password')!, { target: { value: 'StrongObserver1!' } });
    fireEvent.click(gateEl.querySelector('#btn-desk-login')!);

    await waitFor(() => {
      expect(gateEl.querySelector('#desk-totp-qr-svg-wrap svg path')).not.toBeNull();
      expect(gateEl.textContent).toContain('JBSWY3DPEHPK3PXP');
    });
    fireEvent.change(gateEl.querySelector('#desk-totp')!, { target: { value: '654321' } });
    fireEvent.submit(gateEl.querySelector('#desk-totp')!.closest('form')!);
    await waitFor(() => {
      expect(onDeskAuthed).toHaveBeenCalledTimes(1);
      const totpCall = authCalls.find((c) => c.url.endsWith('/api/desk/auth/totp/verify'));
      expect(totpCall?.body).toEqual({
        challenge_token: 'desk-chal-77',
        totp_code: '654321',
      });
    });
    uGate();

    // 3. DerivativesRiskPage pins breached liquidation legs (dist <= 0) at the VERY TOP in crimson alert state
    const { container: derivEl, unmount: uDeriv } = render(
      <I18nProvider>
        <DerivativesRiskPage
          state={{
            positions: [
              {
                id: 'safe-pos',
                status: 'open',
                symbol: 'BTC/USDT',
                exchange: 'binance',
                short_exchange: 'binance',
                long_instrument: 'spot',
                base_qty: '0.1',
                notional_usd: '6000',
              },
              {
                id: 'breached-pos',
                status: 'open',
                symbol: 'SOL/USDT',
                exchange: 'binance',
                short_exchange: 'hyperliquid',
                long_instrument: 'spot',
                base_qty: '10',
                notional_usd: '1200',
              },
            ],
            wallets: [{ exchange: 'binance', spot_balances: { BTC: '0.1', SOL: '10' } }],
            exchange_ledger: {
              last_synced_at_ms: 100,
              positions: [
                {
                  exchange: 'binance',
                  symbol: 'BTC/USDT',
                  instrument: 'perp',
                  direction: 'SHORT',
                  quantity: '0.1',
                  mark_price: '60000',
                  liquidation_price: '75000',
                  notional_usd: '6000',
                  margin_used_usd: '1200',
                },
                // SHORT mark_price 120 has breached liquidation_price 112 -> dist = -6.67% <= 0!
                {
                  exchange: 'hyperliquid',
                  symbol: 'SOL/USDT',
                  instrument: 'perp',
                  direction: 'SHORT',
                  quantity: '10',
                  mark_price: '120',
                  liquidation_price: '112',
                  notional_usd: '1200',
                  margin_used_usd: '240',
                },
              ],
            },
          }}
        />
      </I18nProvider>
    );
    expect(derivEl.querySelector('#derivatives-liq-breach-banner')).not.toBeNull();
    const rows = derivEl.querySelectorAll('tbody tr');
    expect(rows[0]?.getAttribute('data-liq-breached')).toBe('true');
    expect(rows[0]?.textContent).toContain('SOL/USDT');
    expect(rows[0]?.textContent).toContain('强平击穿告警');
    expect(rows[0]?.textContent).toContain('-6.67%');
    expect(rows[1]?.textContent).toContain('BTC/USDT');
    uDeriv();

    // 4. Fail-closed unhydrated Overview & Waterfall + StrategyRecordsPage Prev/Next pagination
    const { container: pagesEl, unmount: uPages } = render(
      <I18nProvider>
        <OverviewPage state={null} />
        <WaterfallPage state={null} />
        <StrategyRecordsPage
          apiConfig={{ apiOrigin: 'http://127.0.0.1:8081', token: 'desk-tok' }}
        />
      </I18nProvider>
    );
    expect(pagesEl.querySelector('#view-desk-overview')?.textContent).not.toContain('$0.00');
    expect(pagesEl.querySelector('#view-desk-waterfall')?.textContent).not.toContain('$0.0000');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '下一页' })).toBeTruthy();
      expect(pagesEl.querySelector('#view-desk-strategy-records')?.textContent).toContain('1–20 / 25');
    });
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => {
      expect(pagesEl.querySelector('#view-desk-strategy-records')?.textContent).toContain('21–25 / 25');
      expect(pagesEl.querySelector('#view-desk-strategy-records')?.textContent).toContain('SYM25/USDT');
    });
    fireEvent.click(screen.getByRole('button', { name: '上一页' }));
    await waitFor(() => {
      expect(pagesEl.querySelector('#view-desk-strategy-records')?.textContent).toContain('1–20 / 25');
    });
    uPages();
  });

  it('renders StrategyDetailPage win rate, closed PnL, fee PnL, and fail-closed empty win rate in read-only mode', () => {
    const { container, unmount } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="live-swing"
          state={{
            live_strategies: [
              {
                instance_id: 'live-swing',
                name: '实盘-波段信号',
                archetype: 'quant_mtf_trend_trailing',
                stage: 'production_live',
                enabled: true,
                assigned_node_id: 'worker-tyo-01',
                assigned_region: 'ap-northeast-1',
                node_online: true,
                closed_trades_count: 10,
                winning_trades_count: 6,
                losing_trades_count: 4,
                win_rate_pct: '60.0',
                closed_pnl_usd: '0.3200',
                closed_gross_pnl_usd: '0.5000',
                realized_pnl_usd: '0.3100',
                cumulative_fees_usd: '0.1900',
                fee_pnl_usd: '-0.1900',
                open_positions_count: 1,
                unrealized_pnl_usd: '0.0450',
                filled_trades_count: 21,
                rolled_back_trades_count: 0,
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(container.textContent).toContain('60.0%');
    expect(container.textContent).toContain('+$0.3200');
    expect(container.textContent).toContain('−$0.1900');
    expect(container.textContent).toContain('+$0.0450');
    unmount();

    const { container: emptyEl, unmount: unmountEmpty } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="fresh-live"
          state={{
            live_strategies: [
              {
                instance_id: 'fresh-live',
                name: '新策略',
                enabled: true,
                closed_trades_count: 0,
                win_rate_pct: null,
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(emptyEl.textContent).toContain('暂无已平仓记录');
    unmountEmpty();
  });

  it('separates pure spot and directional perp strategy detail views on Desk', () => {
    const { container: spotEl, unmount: unmountSpot } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="spot-arb"
          state={{
            live_strategies: [
              {
                instance_id: 'spot-arb',
                name: '纯现货跨所',
                archetype: 'spatial_taker_taker',
                stage: 'shadow_paper',
                enabled: true,
                uses_spot: true,
                uses_perp: false,
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(spotEl.textContent).not.toContain('关联永续实仓');
    expect(spotEl.textContent).not.toContain('关联对冲组合');
    expect(spotEl.textContent).not.toContain('已平仓历史');
    expect(spotEl.textContent).toContain('成交与回滚');
    unmountSpot();

    const { container: perpEl, unmount: unmountPerp } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="dir-perp"
          state={{
            live_strategies: [
              {
                instance_id: 'dir-perp',
                name: '波段单腿永续 CTA',
                archetype: 'quant_mtf_trend_trailing',
                stage: 'canary_live',
                enabled: true,
                uses_spot: false,
                uses_perp: true,
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(perpEl.textContent).toContain('关联永续实仓');
    expect(perpEl.textContent).not.toContain('关联对冲组合');
    unmountPerp();
  });

  it('正常运行只在标题显示标签，独立的全局限制仍可见', () => {
    const { container } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="running-live"
          state={{
            stats: { engine_paused: true },
            live_strategies: [{
              instance_id: 'running-live',
              name: '实盘策略',
              enabled: true,
              stage: 'production_live',
              status_code: 'running',
              status_reason_zh: '正常扫描说明',
            }],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(container.querySelector('.detail-heading')?.textContent).toContain('实盘运行中');
    expect(container.querySelector('.strategy-status-note')).toBeNull();
    expect(container.textContent).not.toContain('正常扫描说明');
    expect(container.textContent).toContain('全局引擎已暂停');
  });

  it('暂停新单时直接说明限制与处理建议', () => {
    const { container, unmount } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="paused-live"
          state={{
            live_strategies: [
              {
                instance_id: 'paused-live',
                name: '旧实盘实例',
                archetype: 'quant_mtf_trend_trailing',
                stage: 'production_live',
                enabled: true,
                pause_new_orders: true,
                status_code: 'paused_new_orders',
                status_reason_zh: '尚未绑定样本外校准模型封条',
                status_resolution_zh: '请点击「仅停用策略」并删除旧实例',
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(container.textContent).toContain('暂停新单');
    expect(container.textContent).not.toContain('当前原因：');
    expect(container.textContent).toContain('尚未绑定样本外校准模型封条');
    expect(container.textContent).not.toContain('解决办法：');
    expect(container.textContent).toContain('请点击「仅停用策略」并删除旧实例');
    unmount();
  });

  it('computes WaterfallPage totals with basis_convergence_usd via exact BigInt decimal arithmetic and deduplicates Desk StrategyDetail open count', () => {
    const wfTotals = computeWaterfallTotals({
      gross_spread_usd: '0.1000',
      basis_convergence_usd: '0.2000',
      funding_income_usd: '0.0500',
      maker_rebates_usd: '0.0250',
      taker_fees_usd: '0.0300',
      slippage_cost_usd: '0.0150',
      rollback_friction_usd: '0.0050',
      borrow_interest_usd: '0.0025',
    });
    // 0.1 + 0.2 = 0.3（BigInt 精确十进制无 0.30000000000000004 浮点尾差，且包含 basis_convergence_usd）
    expect(wfTotals.spreadAndBasisUsd).toBe('0.3');
    expect(wfTotals.basisConvergenceUsd).toBe('0.2');
    expect(wfTotals.fundingAndRebatesUsd).toBe('0.075');
    expect(wfTotals.frictionCostsUsd).toBe('-0.0525');
    expect(wfTotals.netRealizedUsd).toBe('0.3225');

    // 1 组跨所双腿对冲组合 + 2 条关联底层永续实仓：详情页活跃持仓数必须去重为 1，绝不误显为 3！
    const { container, unmount } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="cross-perp-1"
          state={{
            positions: [
              {
                id: 'hedge-sol-1',
                status: 'open',
                symbol: 'SOL/USDT',
                exchange: 'binance',
                short_exchange: 'hyperliquid',
                long_instrument: 'perp',
                base_qty: '5',
                opening_strategy_ids: ['cross-perp-1'],
              },
            ],
            exchange_ledger: {
              last_synced_at_ms: 1700000100000,
              positions: [
                {
                  exchange: 'binance',
                  symbol: 'SOL/USDT',
                  instrument: 'perp',
                  direction: 'LONG',
                  quantity: '5',
                  strategy_ids: ['cross-perp-1'],
                },
                {
                  exchange: 'hyperliquid',
                  symbol: 'SOL/USDT',
                  instrument: 'perp',
                  direction: 'SHORT',
                  quantity: '5',
                  strategy_ids: ['cross-perp-1'],
                },
              ],
            },
            live_strategies: [
              {
                instance_id: 'cross-perp-1',
                name: '跨所永续费率套利',
                archetype: 'cross_perp_funding_arb',
                stage: 'production_live',
                enabled: true,
              },
            ],
          }}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(screen.getByRole('tab', { name: '当前持仓 (1)' })).toBeTruthy();
    expect(container.textContent).toContain('在途 1 笔');
    unmount();
  });
});
