import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_STRATEGY_ARCHETYPES, I18nProvider } from '@arb/web-core';
import { App } from '../src/App';
import { ADMIN_SESSION_STORAGE_KEY } from '../src/config/apiOrigin';
import BacktestPage from '../src/pages/strategy/BacktestPage';

vi.mock('../src/api/wsClient', () => ({ useScopedAdminWebSocket: () => ({ wsStatus: 'live' }) }));

const report = {
  ticks_replayed: 1200,
  total_signals: 3,
  executed_trades: 2,
  missed_by_latency_decay: 1,
  win_rate_pct: '50',
  gross_pnl_usd: '0.50',
  total_fees_usd: '0.50',
  net_pnl_usd: '0',
  return_pct: '0',
  max_drawdown_usd: '0.25',
  sharpe_ratio: '0',
};

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '');
  sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
  vi.unstubAllGlobals();
});

describe('管理端历史回测', () => {
  it('从策略菜单打开和刷新均显示回测页面，不恢复输入或自动提交回测', async () => {
    const session = { username: 'operator', token: 'local-test', expires_at_ms: Date.now() + 60_000 };
    sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify({ session }));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/me')) return Response.json({ authenticated: true });
      if (url.endsWith('/api/state')) return Response.json({});
      throw new Error('意外请求');
    });
    vi.stubGlobal('fetch', fetchMock);
    const first = render(<I18nProvider><App /></I18nProvider>);
    await screen.findByText('受保护总资产净值 (Protected NAV)');
    fireEvent.click(screen.getByRole('button', { name: '策略管理与评估' }));
    fireEvent.click(screen.getByRole('button', { name: '历史回测' }));
    expect(screen.getByRole('button', { name: '启动回测引擎' })).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(ALL_STRATEGY_ARCHETYPES.length);
    fireEvent.change(screen.getByDisplayValue('ETH/USDT'), { target: { value: 'BTC/USDT' } });
    first.unmount();
    render(<I18nProvider><App /></I18nProvider>);
    expect(await screen.findByRole('heading', { name: '历史回测' })).toBeTruthy();
    expect(screen.getByDisplayValue('ETH/USDT')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/backtest/run'))).toBe(false);
  });

  it.each([
    { ok: true },
    { ok: true, report: { ...report, executed_trades: { count: 2 } } },
    { ok: true, report: { ...report, total_signals: -1 } },
    { ok: true, report: { ...report, net_pnl_usd: null } },
  ])('异常报告保留输入，重试后可以展示零收益（用例 %#）', async response => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json(response))
      .mockResolvedValueOnce(Response.json({ ok: true, report }));
    vi.stubGlobal('fetch', fetchMock);
    const onToast = vi.fn();
    render(
      <I18nProvider>
        <BacktestPage apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: null }} onToast={onToast} />
      </I18nProvider>
    );
    fireEvent.change(screen.getByDisplayValue('ETH/USDT'), { target: { value: 'BTC/USDT' } });
    const run = screen.getByRole('button', { name: '启动回测引擎' });
    fireEvent.click(run);
    await screen.findByRole('button', { name: '启动回测引擎' });
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining('回测报告'), true);
    expect(screen.queryByText('回测扣费净盈亏 / 收益率')).toBeNull();
    expect(screen.getByDisplayValue('BTC/USDT')).toBeTruthy();
    fireEvent.click(run);
    expect(await screen.findByText('$0.00 (0.00%)')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
