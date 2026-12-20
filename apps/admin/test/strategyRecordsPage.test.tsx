import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@arb/web-core';
import StrategyRecordsPage from '../src/pages/monitor/StrategyRecordsPage';
import type { DashboardStatePayload, StrategyRecordsPayload } from '../src/types/domain';

const apiConfig = { apiOrigin: 'http://127.0.0.1:8080', token: null };

const sampleRecords: StrategyRecordsPayload = {
  attribution: 'execution',
  updated_at_ms: 1760000100000,
  strategies: [
    {
      instance_id: 'strat-ofi',
      name: '实盘-东京 BN×HL 多档订单流领航共振 ($25/笔)',
      enabled: true,
      min_net_spread_bps: '2.5',
      recent_candidates: [
        {
          id: 'cand-1',
          detected_at_ms: 1760000090000,
          strategy: 'quant_ofi_lead_lag',
          symbol: 'ARB/USDT',
          route_key: 'hyperliquid:perp:ARB/USDT',
          summary: 'OFI 共振做多信号',
          raw_spread_bps: '8.4',
          estimated_cost_bps: '3.2',
          factor_score_bps: '5.2',
          calibrated_ev_usd: null,
        },
        {
          id: 'cand-2',
          detected_at_ms: 1760000090000,
          strategy: 'quant_ofi_lead_lag',
          symbol: 'UNI/USDT',
          route_key: 'hyperliquid:perp:UNI/USDT',
          summary: 'OFI 共振做空信号',
          raw_spread_bps: '6.1',
          estimated_cost_bps: '3.2',
          factor_score_bps: '2.9',
          calibrated_ev_usd: null,
        },
      ],
    },
  ],
  positions: [
    {
      uid: 'hl-arb-short',
      account_id: 'hl-tyo',
      exchange: 'hyperliquid',
      symbol: 'ARB/USDT',
      instrument: 'perp',
      direction: 'SHORT',
      quantity: '257.2',
      notional_usd: '25.02',
      entry_price: '0.0973',
      mark_price: '0.0968',
      liquidation_price: '0.1450',
      unrealized_pnl_usd: '0.1286',
      leverage: '3',
      strategy_ids: ['strat-ofi'],
    },
  ],
  executions: [
    {
      execution_id: 'exec-1',
      execution_instance_id: 'strat-ofi',
      strategy: 'quant_ofi_lead_lag',
      symbol: 'ARB/USDT',
      summary: '卖空永续开仓',
      status: 'filled',
      notional_usd: '25.02',
      realized_pnl_usd: '-0.0112',
      total_fees_usd: '0.0112',
      total_latency_us: 14200,
      timestamp_ms: 1760000050000,
      legs: [
        {
          exchange: 'hyperliquid',
          symbol: 'ARB/USDT',
          instrument: 'perp',
          side: 'sell',
          filled_qty: '257.2',
          avg_fill_price: '0.0973',
        },
      ],
    },
  ],
  history: [
    {
      uid: 'closed-1',
      exchange: 'hyperliquid',
      symbol: 'BCH/USDT',
      instrument: 'perp',
      direction: 'LONG',
      closed_qty: '0.05',
      notional_usd: '24.80',
      entry_price: '495.2',
      exit_price: '496.1',
      realized_pnl_usd: '0.0442',
      close_reason: 'take_profit',
      closed_at_ms: 1760000040000,
      strategy_ids: ['strat-ofi'],
    },
  ],
  orders: [
    {
      uid: 'ord-1',
      exchange: 'binance',
      symbol: 'ARB/USDT',
      instrument: 'perp',
      order_id: 'BN-9981',
      side: 'buy',
      order_type: 'LIMIT_MAKER',
      status: 'CANCELED',
      price: '0.0965',
      orig_qty: '250',
      executed_qty: '0',
      notional_usd: '24.12',
      updated_at_ms: 1760000030000,
      strategy_ids: ['strat-ofi'],
    },
  ],
  trades: [
    {
      uid: 'tr-1',
      exchange: 'hyperliquid',
      symbol: 'ARB/USDT',
      instrument: 'perp',
      trade_id: 'HL-T1',
      side: 'sell',
      role: 'taker',
      price: '0.0973',
      qty: '257.2',
      quote_qty_usd: '25.02',
      fee: '0.0112',
      fee_asset: 'USDC',
      realized_pnl_usd: '-0.0463',
      timestamp_ms: 1760000020000,
      strategy_ids: ['strat-ofi'],
    },
  ],
  balances: [
    {
      exchange: 'binance',
      asset: 'USDT',
      amount: '512.45',
      usd_price: '1',
      usd_value: '512.45',
      is_quote_currency: true,
    },
    {
      exchange: 'hyperliquid',
      asset: 'USDC',
      amount: '188.20',
      usd_price: '1',
      usd_value: '188.20',
      is_quote_currency: true,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('全部策略明细页 7 维完整列与切页隔离', () => {
  it('展示单腿实仓归属、7 个页签完整字段，且从候选差价切到现货余额无 DOM 串行', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(sampleRecords)));
    const onOpenDetail = vi.fn();
    const { container } = render(
      <I18nProvider>
        <StrategyRecordsPage
          apiConfig={apiConfig}
          onOpenStrategyDetail={onOpenDetail}
        />
      </I18nProvider>
    );

    // 1. 当前持仓：显示实仓币对、价格、归属策略且支持点击跳转
    await waitFor(() => expect(screen.getByText('ARB/USDT')).toBeTruthy());
    expect(screen.getByText('257.2')).toBeTruthy();
    expect(screen.getByText('$25.02')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '实盘-东京 BN×HL 多档订单流领航共振 ($25/笔)' }));
    expect(onOpenDetail).toHaveBeenCalledWith('strat-ofi');

    // 2. 成交与回滚：显示各腿明细、耗时与手续费而非占位横杠
    fireEvent.click(screen.getByRole('tab', { name: /成交与回滚/ }));
    expect(screen.getByText(/HYPERLIQUID SELL 257\.2 @ \$0\.0973/)).toBeTruthy();
    expect(screen.getByText('14.2 ms')).toBeTruthy();

    // 3. 仓位历史：显示开平仓价格、平仓原因与已归属策略
    fireEvent.click(screen.getByRole('tab', { name: /仓位历史/ }));
    expect(screen.getByText('BCH/USDT')).toBeTruthy();
    expect(screen.getByText('take_profit')).toBeTruthy();
    expect(screen.getByText('$495.2000')).toBeTruthy();

    // 4. 委托订单：显示已成/委托数量、单号与限价
    fireEvent.click(screen.getByRole('tab', { name: /委托订单/ }));
    expect(screen.getByText('0 / 250')).toBeTruthy();
    expect(screen.getByText('BN-9981')).toBeTruthy();

    // 5. 交易所成交：显示成交价、角色与手续费
    fireEvent.click(screen.getByRole('tab', { name: /交易所成交/ }));
    expect(screen.getByText('TAKER')).toBeTruthy();
    expect(screen.getByText('0.0112 USDC')).toBeTruthy();

    // 6. 候选差价 -> 7. 现货余额：切页后表格必须完全重建为 6 列余额行，不能残留候选差价文本
    fireEvent.click(screen.getByRole('tab', { name: /候选差价/ }));
    expect(screen.getByText('OFI 共振做多信号')).toBeTruthy();
    expect(screen.getByText('5.20 bps')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /现货余额/ }));
    expect(screen.queryByText('OFI 共振做多信号')).toBeNull();
    expect(screen.getByText('USDT')).toBeTruthy();
    expect(screen.getByText('$512.45')).toBeTruthy();
    const headerCells = container.querySelectorAll('table thead th');
    const firstRowCells = container.querySelectorAll('table tbody tr:first-child td');
    expect(headerCells).toHaveLength(6);
    expect(firstRowCells).toHaveLength(6);
  });

  it('策略明细刷新失败时保留已有归属，标记结果可能不完整', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(Response.json(sampleRecords))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    vi.stubGlobal('fetch', load);
    render(<I18nProvider><StrategyRecordsPage apiConfig={apiConfig} onOpenStrategyDetail={vi.fn()} /></I18nProvider>);
    expect(await screen.findByText('ARB/USDT')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '刷新明细' }));
    expect(await screen.findByText(/策略记录刷新失败/)).toBeTruthy();
    expect(screen.getByText('ARB/USDT')).toBeTruthy();
    expect(screen.getByRole('button', { name: /多档订单流领航共振/ })).toBeTruthy();
  });

  it('明细接口返回空持仓时自动融合实时 WebSocket 账本持仓', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ...sampleRecords, positions: [] }))
    );
    const liveState: DashboardStatePayload = {
      exchange_ledger: {
        last_synced_at_ms: 1760000200000,
        positions: [
          {
            uid: 'live-sol-long',
            exchange: 'hyperliquid',
            symbol: 'SOL/USDT',
            instrument: 'perp',
            direction: 'LONG',
            quantity: '0.35',
            notional_usd: '52.50',
            entry_price: '149.8',
            mark_price: '150.0',
            unrealized_pnl_usd: '0.07',
          },
        ],
      },
    };

    render(
      <I18nProvider>
        <StrategyRecordsPage apiConfig={apiConfig} state={liveState} />
      </I18nProvider>
    );

    await waitFor(() => expect(screen.getByText('SOL/USDT')).toBeTruthy());
    expect(screen.getByText('$52.50')).toBeTruthy();
  });
});
