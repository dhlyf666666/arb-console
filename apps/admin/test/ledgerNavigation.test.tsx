import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@arb/web-core';
import type { AdminExchangeLedgerView, StrategyInstance } from '../src/types/domain';
import ExchangeLedgerPage from '../src/pages/monitor/ExchangeLedgerPage';
import StrategyDetailPage from '../src/pages/monitor/StrategyDetailPage';

const apiConfig = { apiOrigin: 'http://127.0.0.1:8080', token: null };
const position = {
  uid: 'hl-short',
  account_id: 'hl-main',
  exchange: 'hyperliquid',
  symbol: 'AAVE/USDT',
  instrument: 'perp',
  direction: 'SHORT',
  quantity: '0.28',
} as const;

const instance: StrategyInstance = {
  instance_id: 'stopped',
  name: '已停止的策略',
  enabled: false,
  stage: 'production_live',
  archetype: 'cross_perp_funding_arb',
  symbols: [position.symbol],
  account_ids: [position.account_id],
  target_account_ids: [],
  depth_tier: 'l2_top5',
  allocated_capital_usd: 100,
  order_notional_usd: 25,
  min_net_spread_bps: 8,
};

const hedge = {
  symbol: position.symbol,
  exchange: 'binance',
  short_exchange: position.exchange,
  scoped_accounts: { hyperliquid: position.account_id },
  status: 'open',
  opening_strategy_ids: [instance.instance_id],
};

const fill = { ...position, order_id: 'order', trade_id: 'fill', timestamp_ms: 1760000000000, side: 'sell', price: '89.866', qty: '0.28' };
const other = { ...instance, instance_id: 'other', name: '另一策略', enabled: true, account_ids: ['other-account'] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** 拦截所有网络调用，以账本和执行归因两个独立响应模拟策略查询。 */
function openFromLedger(
  records: Record<string, unknown> | null,
  ledger: AdminExchangeLedgerView = { positions: [position], trades: [fill] }
) {
  const onOpen = vi.fn();
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const body = url.includes('/strategy-records')
      ? { attribution: 'execution', strategies: [instance, other], ...records }
      : { exchange_ledger: ledger };
    if (init.method && init.method !== 'GET') throw new Error('Unexpected write');
    const status = !records && url.includes('/strategy-records') ? 503 : 200;
    return Response.json(body, { status });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <I18nProvider>
      <ExchangeLedgerPage
        state={{ instances: [instance, other], exchange_ledger: { positions: [position] } }}
        apiConfig={apiConfig}
        onOpenStrategyDetail={onOpen}
        onRefreshGlobal={vi.fn()}
        onToast={vi.fn()}
      />
    </I18nProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: '策略详情' }));
  return { onOpen, fetchMock };
}

describe('交易所账本跳转策略详情', () => {
  it('账本尚未到达时不把未知持仓显示为空仓', () => {
    render(
      <I18nProvider>
        <ExchangeLedgerPage state={null} apiConfig={apiConfig}
          onOpenStrategyDetail={vi.fn()} onRefreshGlobal={vi.fn()} onToast={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.getByRole('status').textContent).toContain('等待交易所账本同步');
    expect(screen.queryByText('当前无交易所同步实仓')).toBeNull();
    expect(screen.queryByText('共 0 条')).toBeNull();
  });

  it('无归属实仓可以按市场搜索，账本汇总不受筛选影响，分页覆盖全部已加载记录', () => {
    const trades = Array.from({ length: 101 }, (_, i) => ({
      ...fill, trade_id: String(i), uid: String(i), symbol: i === 100 ? 'SOL/USDT' : fill.symbol,
    }));
    const ledger = { positions: [position], trades, total_trades_count: 300 };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(
      <I18nProvider>
        <ExchangeLedgerPage state={{ exchange_ledger: ledger }} apiConfig={apiConfig}
          onOpenStrategyDetail={vi.fn()} onRefreshGlobal={vi.fn()} onToast={vi.fn()} />
      </I18nProvider>
    );
    const query = screen.getByLabelText('币对或币种');
    fireEvent.change(query, { target: { value: 'aave-usdt' } });
    expect(screen.getByRole('button', { name: '策略详情' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('交易所'), { target: { value: 'binance' } });
    expect(screen.getByText('没有符合筛选条件的记录')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '重置' }));
    fireEvent.click(screen.getByRole('tab', { name: '成交记录' }));
    expect(screen.getByText('1–20 / 101')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText('21–40 / 101')).toBeTruthy();
    fireEvent.change(query, { target: { value: 'solusdt' } });
    expect(screen.getByText('SOL/USDT')).toBeTruthy();
    expect(screen.getByText('逐笔成交 300')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('唯一跨所空腿可直达已停用策略，跳转只读', async () => {
    const { onOpen, fetchMock } = openFromLedger({ hedges: [hedge] });
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(instance.instance_id, position));
    expect(fetchMock.mock.calls.every(([, init]) => (init.method ?? 'GET') === 'GET')).toBe(true);
  });

  it.each([
    { scoped_accounts: { hyperliquid: 'other-account' } },
    { scoped_accounts: {} },
    { short_exchange: 'binance', exchange: 'hyperliquid' },
    { status: 'closed' },
    { symbol: 'ETH/USDT' },
    { opening_strategy_ids: ['stopped', 'other'] },
    { opening_strategy_ids: [] },
  ])('归属不明确时不自动跳转 %j', async (changes) => {
    const { onOpen } = openFromLedger({ hedges: [{ ...hedge, ...changes }] });
    expect(await screen.findByText(/无法确认唯一开仓策略/)).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('当前账户同步失败时即使有唯一开仓记录也先核对', async () => {
    const { onOpen } = openFromLedger({ hedges: [hedge] }, {
      positions: [position],
      account_statuses: [{
        account_id: position.account_id,
        exchange: position.exchange,
        sync_ok: false,
        last_synced_at_ms: 1760000000000,
        open_orders_count: 0,
        open_positions_count: 1,
        synced_trades_count: 0,
        synced_orders_count: 0,
      }],
    });
    expect(await screen.findByText('组合开仓记录')).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('另一个账户的同合约成交不能作为这笔仓位的证据', async () => {
    const { onOpen } = openFromLedger(
      { trades: [{ ...fill, strategy_ids: ['other'] }] },
      { positions: [position], trades: [{ ...fill, account_id: 'other-account' }] }
    );
    expect(await screen.findByText('账户与币对匹配')).toBeTruthy();
    expect(screen.queryByText(/近期成交/)).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('账本仓位已消失时不使用早先的组合直接跳转', async () => {
    const { onOpen } = openFromLedger({ hedges: [hedge] }, { positions: [], trades: [] });
    expect(await screen.findByText('返回仓位')).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('关联同账户历史成交，可手动进入停用策略，不给其他账户的同币对归因', async () => {
    const records = {
      trades: [
        { ...fill, strategy_ids: ['stopped'] },
        { ...fill, trade_id: 'other-fill', strategy_ids: ['other'] },
      ],
    };
    const { onOpen } = openFromLedger(records);
    const row = (await screen.findByText('已停用')).closest('tr')!;
    expect(row.textContent).toContain('近期成交');
    expect(screen.queryByText(other.name)).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole('button', { name: '策略详情' }));
    expect(onOpen).toHaveBeenCalledWith('stopped', position);
  });

  it('归因读取失败时可切换全部策略并搜索，也能返回仓位', async () => {
    const { onOpen } = openFromLedger(null);
    expect(await screen.findByText(/部分记录加载失败/)).toBeTruthy();
    fireEvent.click(screen.getByText('全部策略'));
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索策略' }), { target: { value: 'other' } });
    expect(screen.getByText(other.name)).toBeTruthy();
    expect(screen.queryByText(instance.name)).toBeNull();
    fireEvent.click(screen.getByText('返回仓位'));
    expect(screen.getByText(position.symbol)).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('详情只置顶并标出原账户、原方向的目标仓位', async () => {
    const otherAccount = { ...position, account_id: 'other-account', uid: 'other-short' };
    const otherSide = { ...position, direction: 'LONG', uid: 'hl-long' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      detail: instance,
      strategy_ledger: { open_perp_positions: [otherAccount, otherSide, position] },
    })));
    const onBack = vi.fn();
    const { container } = render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId={instance.instance_id}
          ledgerPosition={position}
          state={null}
          apiConfig={apiConfig}
          onToast={vi.fn()}
          onRefresh={vi.fn()}
          onRequestConfirm={vi.fn()}
          onBack={onBack}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(container.querySelectorAll('[data-ledger-match]')).toHaveLength(1));
    const selected = container.querySelector('tbody tr:first-child[data-ledger-match]');
    expect(selected?.textContent).toContain(position.account_id);
    expect(selected?.textContent).toContain('SHORT');
    fireEvent.click(screen.getByRole('button', { name: /返回交易所账本/ }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('实盘策略详情展示平仓胜率、已平仓盈亏、手续费盈亏、在途浮盈与已平仓历史/手续费明细', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      detail: {
        ...instance,
        enabled: true,
        assigned_node_id: 'worker-tyo-01',
        assigned_region: 'ap-northeast-1',
        node_online: true,
        venue_rtts_ms: [['hyperliquid', 12]],
        candidates_scanned_count: 140,
        qualified_triggers_count: 24,
        filled_trades_count: 19,
        rolled_back_trades_count: 1,
        closed_trades_count: 17,
        winning_trades_count: 10,
        losing_trades_count: 7,
        win_rate_pct: '58.8',
        profit_factor: '1.32',
        closed_pnl_usd: '0.4250',
        closed_gross_pnl_usd: '0.6800',
        realized_pnl_usd: '0.4074',
        cumulative_fees_usd: '0.2726',
        fee_pnl_usd: '-0.2726',
        open_positions_count: 1,
        unrealized_pnl_usd: '0.1150',
        target_leverage: 3,
      },
      strategy_ledger: {
        open_perp_positions: [position],
        position_history: [{
          kind: 'perp',
          exchange: 'hyperliquid',
          symbol: 'SOL/USDT',
          direction: 'LONG',
          closed_qty: '0.25',
          notional_usd: '25.00',
          entry_price: '100.00',
          exit_price: '101.20',
          realized_pnl_usd: '0.2850',
          funding_usd: '0',
          close_reason: 'TRAILING_STOP',
          closed_at_ms: 1760000050000,
        }],
        executions: [{
          execution_id: 'exec-close-1',
          strategy: 'dislocation',
          summary: 'SOL/USDT Directional Unwind [TRAILING_STOP]',
          status: 'filled',
          notional_usd: '25.00',
          total_fees_usd: '0.0150',
          realized_pnl_usd: '0.2850',
          notes: '[node:worker-tyo-prod-01] [CLOSE_DIRECTIONAL:abc:TRAILING_STOP]',
          timestamp_ms: 1760000050000,
        }],
      },
    })));
    render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId={instance.instance_id}
          state={null}
          apiConfig={apiConfig}
          onToast={vi.fn()}
          onRefresh={vi.fn()}
          onRequestConfirm={vi.fn()}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(await screen.findByText('58.8%')).toBeTruthy();
    expect(screen.getByText(/10 胜 \/ 7 负 · 已平仓 17 · PF 1.32/)).toBeTruthy();
    expect(screen.getByText('+$0.4250')).toBeTruthy();
    expect(screen.getByText('−$0.2726')).toBeTruthy();
    expect(screen.getByText('+$0.1150')).toBeTruthy();
    expect(screen.getByText(/HYPERLIQUID 12ms/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /已平仓历史/ }));
    expect(screen.getByText('TRAILING_STOP')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /策略成交回报/ }));
    expect(screen.getByText('−$0.0150')).toBeTruthy();
    expect(screen.getByText('平仓')).toBeTruthy();
  });

  it('平仓并停止策略按钮仅在交易所确认空仓且停用后显示成功，未确认时 Fail-Closed 报错', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/close-positions')) {
        const body = JSON.parse(String(init?.body || '{}'));
        expect(body.also_stop_strategy).toBe(true);
        return Response.json({
          ok: true,
          close_report: {
            delegated_to_worker: true,
            target_worker_node_id: 'worker-tyo-prod-01',
            worker_ack_received: true,
            verified_flat: true,
            strategy_stopped: true,
            total_closed: 1,
            errors: [],
          },
        });
      }
      return Response.json({
        detail: { ...instance, enabled: true },
        strategy_ledger: { open_perp_positions: [position] },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onToast = vi.fn();
    const onRequestConfirm = vi.fn(async () => true);

    render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId={instance.instance_id}
          state={null}
          apiConfig={apiConfig}
          onToast={onToast}
          onRefresh={vi.fn()}
          onRequestConfirm={onRequestConfirm}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );

    const closeAndStopBtn = await screen.findByRole('button', { name: '平仓并停止策略' });
    fireEvent.click(closeAndStopBtn);
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith('交易所已确认仓位与挂单清空，策略已安全停用')
    );

    // 交易所未确认空仓时必须按错误提示，绝不误报成功
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/close-positions')) {
          return Response.json({
            ok: true,
            close_report: {
              delegated_to_worker: true,
              target_worker_node_id: 'worker-tyo-prod-01',
              worker_ack_received: true,
              verified_flat: false,
              strategy_stopped: false,
              remaining_open_positions: 1,
              total_closed: 0,
              errors: ['交易所账本核验仍有未清空头寸或挂单（剩余实仓 1 笔 / 活跃挂单 0 笔）'],
            },
          });
        }
        return Response.json({
          detail: { ...instance, enabled: true },
          strategy_ledger: { open_perp_positions: [position] },
        });
      })
    );
    onToast.mockClear();
    fireEvent.click(closeAndStopBtn);
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(
        '交易所账本核验仍有未清空头寸或挂单（剩余实仓 1 笔 / 活跃挂单 0 笔）',
        true
      )
    );
  });

  it('纯合约策略仅显示永续仓位与平仓按钮，不显示现货库存或卖出现货按钮', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      detail: {
        ...instance,
        instance_id: 'pure-perp',
        archetype: 'quant_mtf_trend_trailing',
        enabled: true,
        uses_spot: false,
        uses_perp: true,
      },
      strategy_ledger: {
        uses_spot: false,
        uses_perp: true,
        open_perp_positions: [position],
        spot_balances: [{ exchange: 'binance', asset: 'BNB', amount: '0.0053', usd_value: '2.38' }],
      },
    })));
    render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="pure-perp"
          state={null}
          apiConfig={apiConfig}
          onToast={vi.fn()}
          onRefresh={vi.fn()}
          onRequestConfirm={vi.fn()}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(await screen.findByRole('tab', { name: /当前持仓 \(1\)/ })).toBeTruthy();
    expect(screen.getByText('当前策略永续实仓')).toBeTruthy();
    expect(screen.getByRole('button', { name: '平仓并停止策略' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '平掉该策略实仓' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '卖出现货库存' })).toBeNull();
    expect(screen.queryByText('当前策略现货库存')).toBeNull();
    expect(screen.queryByText(/关联实仓与现货/)).toBeNull();
  });

  it('纯现货策略仅显示非零非稳定币现货库存与卖出按钮，不显示永续仓位或已平仓历史', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      detail: {
        ...instance,
        instance_id: 'pure-spot',
        archetype: 'spatial_taker_taker',
        enabled: true,
        uses_spot: true,
        uses_perp: false,
      },
      strategy_ledger: {
        uses_spot: true,
        uses_perp: false,
        open_perp_positions: [position],
        spot_balances: [
          { exchange: 'binance', asset: 'SOL', amount: '1.25', usd_value: '187.50' },
          { exchange: 'hyperliquid', asset: 'DOGE', amount: '0', usd_value: '0.00' },
          { exchange: 'binance', asset: 'USDT', amount: '500', usd_value: '500.00', is_quote_currency: true },
        ],
      },
    })));
    render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="pure-spot"
          state={null}
          apiConfig={apiConfig}
          onToast={vi.fn()}
          onRefresh={vi.fn()}
          onRequestConfirm={vi.fn()}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(await screen.findByRole('tab', { name: /现货库存 \(1\)/ })).toBeTruthy();
    expect(screen.getByText('当前策略现货库存')).toBeTruthy();
    expect(screen.getByText('BINANCE · SOL')).toBeTruthy();
    expect(screen.queryByText('HYPERLIQUID · DOGE')).toBeNull();
    expect(screen.queryByText('BINANCE · USDT')).toBeNull();
    expect(screen.getByRole('button', { name: '卖出现货库存' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '平仓并停止策略' })).toBeNull();
    expect(screen.queryByRole('button', { name: '平掉该策略实仓' })).toBeNull();
    expect(screen.queryByText('当前策略永续实仓')).toBeNull();
    expect(screen.queryByRole('tab', { name: /已平仓历史/ })).toBeNull();
  });

  it('期现双腿策略同时展示永续仓位与非零现货库存及对应操作', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      detail: {
        ...instance,
        instance_id: 'spot-perp-carry',
        archetype: 'derivatives_funding_lifecycle',
        enabled: true,
        uses_spot: true,
        uses_perp: true,
      },
      strategy_ledger: {
        uses_spot: true,
        uses_perp: true,
        open_perp_positions: [position],
        spot_balances: [
          { exchange: 'binance', asset: 'AAVE', amount: '0.28', usd_value: '25.16' },
        ],
      },
    })));
    render(
      <I18nProvider>
        <StrategyDetailPage
          instanceId="spot-perp-carry"
          state={null}
          apiConfig={apiConfig}
          onToast={vi.fn()}
          onRefresh={vi.fn()}
          onRequestConfirm={vi.fn()}
          onBack={vi.fn()}
          onOpenGuide={vi.fn()}
        />
      </I18nProvider>
    );
    expect(await screen.findByRole('tab', { name: /持仓与现货 \(2\)/ })).toBeTruthy();
    expect(screen.getByText('当前策略永续实仓')).toBeTruthy();
    expect(screen.getByText('当前策略现货库存')).toBeTruthy();
    expect(screen.getByRole('button', { name: '平掉该策略实仓' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '卖出现货库存' })).toBeTruthy();
  });
});
