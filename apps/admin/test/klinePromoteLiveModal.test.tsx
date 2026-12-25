import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@arb/web-core';
import { KlinePromoteLiveModal } from '../src/components/modals/KlinePromoteLiveModal';
import type { ExchangeAccount, StrategyInstance } from '../src/types/domain';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeKlineSource(overrides?: Partial<StrategyInstance>): StrategyInstance {
  return {
    instance_id: 'BTC_1h_ema_3',
    name: 'BTC 1h｜EMA 趋势',
    archetype: 'quant_mtf_trend_trailing',
    stage: 'shadow_paper',
    enabled: true,
    allocated_capital_usd: 100,
    order_notional_usd: 100,
    min_net_spread_bps: 0,
    depth_tier: 'bbo',
    symbols: ['BTC/USDT'],
    account_ids: [],
    target_account_ids: [],
    target_leverage: 1,
    kline_profile: {
      family: 'ema_trend',
      family_label_zh: 'EMA 趋势',
      family_label_en: 'EMA Trend',
      timeframe: '1h',
      venue: 'binance',
      execution_mode: 'paper',
      gate_tier: 'preliminary_tier_b',
      param_summary_zh: 'EMA 50/200',
      latest_indicator_summary: 'OK',
      equity_usd: 100,
      net_pnl_usd: 0,
      total_net_pnl_usd: 0,
      fees_paid_usd: 0,
      funding_net_usd: 0,
      current_drawdown_pct: 0,
      max_drawdown_circuit_breaker_pct: 15,
      circuit_broken: false,
      ambiguous_quarantined: false,
      ledger_trades_count: 0,
      open_positions_count: 0,
    },
    ...overrides,
  };
}

const binanceAccount: ExchangeAccount = {
  account_id: 'binance-sim',
  label: 'Binance U本位永续实盘主账户',
  exchange: 'binance',
  enabled: true,
  environment: 'mainnet',
  margin_mode: 'cross',
  vip_tier: 'VIP0',
  spot_maker_bps: 10,
  spot_taker_bps: 10,
  perp_maker_bps: 2,
  perp_taker_bps: 5,
  platform_token_fee_discount: false,
  max_orders_per_sec: 5,
  rest_weight_per_min: 1200,
  has_api_key: true,
  has_api_secret: true,
  has_passphrase: false,
  api_key_masked: '****',
  credential_access: { authenticated: true, checked_at_ms: 0 },
} as ExchangeAccount;

describe('KlinePromoteLiveModal 多信号共享与移除 6 关限制', () => {
  it('过前 5 关策略在同账户同币对已有实盘永续策略时仍可升级，并自动对齐目标杠杆', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const onToast = vi.fn();
    const onDone = vi.fn();
    const onClose = vi.fn();

    const existingLive: StrategyInstance = {
      instance_id: 'oms-kline-BTC_4h_sig1_138',
      name: 'BTC 4h 信号一 [实盘]',
      archetype: 'quant_mtf_trend_trailing',
      stage: 'canary_live',
      enabled: true,
      allocated_capital_usd: 100,
      order_notional_usd: 50,
      min_net_spread_bps: 0,
      depth_tier: 'bbo',
      symbols: ['BTC/USDT'],
      account_ids: ['binance-sim'],
      target_account_ids: [],
      target_leverage: 2,
      trades_count: 1,
    };

    render(
      <I18nProvider>
        <KlinePromoteLiveModal
          sourceInstance={makeKlineSource()}
          accounts={[binanceAccount]}
          allInstances={[existingLive]}
          apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: 'tok' }}
          onToast={onToast}
          onDone={onDone}
          onClose={onClose}
        />
      </I18nProvider>,
    );

    expect(screen.getByText(/共享信号抢占 · 对齐 2x 杠杆/)).toBeTruthy();
    const submitBtn = screen.getByRole('button', { name: '确认升级实盘' });
    expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(submitBtn);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit)?.body));
    expect(body.source_strategy_id).toBe('BTC_1h_ema_3');
    expect(body.account_id).toBe('binance-sim');
    expect(body.target_leverage).toBe('2');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('过前 5 关策略在金丝雀成交 ≥ 1 笔且未熔断后可选择正式全额实盘', () => {
    const existingOwnCanary: StrategyInstance = {
      instance_id: 'oms-kline-BTC_1h_ema_3',
      name: 'BTC 1h｜EMA 趋势 [实盘]',
      archetype: 'quant_mtf_trend_trailing',
      stage: 'canary_live',
      enabled: true,
      allocated_capital_usd: 100,
      order_notional_usd: 50,
      min_net_spread_bps: 0,
      depth_tier: 'bbo',
      symbols: ['BTC/USDT'],
      account_ids: ['binance-sim'],
      target_account_ids: [],
      target_leverage: 1,
      trades_count: 1,
      loss_guard_tripped: false,
    };

    const source = makeKlineSource();
    source.kline_profile!.promoted_live_instance_id = 'oms-kline-BTC_1h_ema_3';

    render(
      <I18nProvider>
        <KlinePromoteLiveModal
          sourceInstance={source}
          accounts={[binanceAccount]}
          allInstances={[existingOwnCanary]}
          apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: 'tok' }}
          onToast={vi.fn()}
          onDone={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    const prodOption = screen.getByRole('option', { name: '正式全额实盘 (ProductionLive)' }) as HTMLOptionElement;
    expect(prodOption.disabled).toBe(false);
  });
});
