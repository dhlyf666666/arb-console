import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@arb/web-core';
import InstancesPage, {
  nextInstanceSortState,
  resolveInstanceDisplayPnl,
  sortStrategyInstances,
} from '../src/pages/strategy/InstancesPage';
import type { StrategyInstance } from '../src/types/domain';

afterEach(cleanup);

function makeInstance(overrides: Partial<StrategyInstance> & { instance_id: string; name: string }): StrategyInstance {
  return {
    archetype: 'lead_lag_maker_basis_mr',
    stage: 'shadow_paper',
    enabled: true,
    allocated_capital_usd: 1000,
    order_notional_usd: 100,
    min_net_spread_bps: 5,
    depth_tier: 'l2_top5',
    symbols: ['BTC/USDT'],
    account_ids: [],
    target_account_ids: [],
    realized_pnl_usd: 0,
    trades_count: 0,
    ...overrides,
  };
}

function getRenderedRowNames(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.instance-list tbody tr')).map(
    (tr) => tr.querySelector('td strong')?.textContent?.trim() ?? '',
  );
}

describe('策略列表盈亏与资金排序', () => {
  it('支持三态循环切换与缺失值垫底，且 K 线模拟策略按展示盈亏统一排序', () => {
    expect(nextInstanceSortState({ key: 'default', dir: 'desc' }, 'pnl')).toEqual({ key: 'pnl', dir: 'desc' });
    expect(nextInstanceSortState({ key: 'pnl', dir: 'desc' }, 'pnl')).toEqual({ key: 'pnl', dir: 'asc' });
    expect(nextInstanceSortState({ key: 'pnl', dir: 'asc' }, 'pnl')).toEqual({ key: 'default', dir: 'desc' });
    expect(nextInstanceSortState({ key: 'pnl', dir: 'asc' }, 'capital')).toEqual({ key: 'capital', dir: 'desc' });

    const paperKline = makeInstance({
      instance_id: 'kline-paper',
      name: 'K线模拟盈利',
      allocated_capital_usd: 500,
      order_notional_usd: 50,
      realized_pnl_usd: 0,
      kline_profile: {
        family: 'trend',
        family_label_zh: '趋势',
        family_label_en: 'Trend',
        timeframe: '15m',
        venue: 'binance',
        execution_mode: 'paper',
        gate_tier: 'tier1',
        param_summary_zh: 'EMA',
        latest_indicator_summary: 'OK',
        equity_usd: 542.5,
        net_pnl_usd: 42.5,
        total_net_pnl_usd: 42.5,
        fees_paid_usd: 1,
        funding_net_usd: 0,
        current_drawdown_pct: 1,
        max_drawdown_circuit_breaker_pct: 10,
        circuit_broken: false,
        ambiguous_quarantined: false,
        ledger_trades_count: 3,
        open_positions_count: 0,
      },
    });
    expect(resolveInstanceDisplayPnl(paperKline)).toBe(42.5);

    const rows = [
      makeInstance({ instance_id: 'missing', name: '待同步策略', realized_pnl_usd: undefined, allocated_capital_usd: 200 }),
      makeInstance({ instance_id: 'loss', name: '亏损策略', realized_pnl_usd: '-12.5', allocated_capital_usd: 15000, order_notional_usd: 500 }),
      paperKline,
      makeInstance({ instance_id: 'small-win', name: '微盈策略', realized_pnl_usd: '3.25', allocated_capital_usd: 15000, order_notional_usd: 1000 }),
    ];

    expect(sortStrategyInstances(rows, { key: 'pnl', dir: 'desc' }).map((i) => i.instance_id)).toEqual([
      'kline-paper',
      'small-win',
      'loss',
      'missing',
    ]);
    expect(sortStrategyInstances(rows, { key: 'pnl', dir: 'asc' }).map((i) => i.instance_id)).toEqual([
      'loss',
      'small-win',
      'kline-paper',
      'missing',
    ]);
    // 资金配额相同时按单笔金额同向次级排序
    expect(sortStrategyInstances(rows, { key: 'capital', dir: 'desc' }).map((i) => i.instance_id)).toEqual([
      'small-win',
      'loss',
      'kline-paper',
      'missing',
    ]);
    expect(sortStrategyInstances(rows, { key: 'capital', dir: 'asc' }).map((i) => i.instance_id)).toEqual([
      'missing',
      'kline-paper',
      'loss',
      'small-win',
    ]);
  });

  it('页面工具栏与表头按钮双向同步驱动盈亏排序与资金排序', () => {
    const instances = [
      makeInstance({ instance_id: 'a', name: '策略A', realized_pnl_usd: '10', allocated_capital_usd: 100, order_notional_usd: 20 }),
      makeInstance({ instance_id: 'b', name: '策略B', realized_pnl_usd: '-5', allocated_capital_usd: 15000, order_notional_usd: 500 }),
      makeInstance({ instance_id: 'c', name: '策略C', realized_pnl_usd: '25.5', allocated_capital_usd: 15000, order_notional_usd: 1000 }),
    ];

    const { container } = render(
      <I18nProvider>
        <InstancesPage
          state={{ instances }}
          apiConfig={{ apiOrigin: '', token: null }}
          onRefresh={vi.fn()}
          onToast={vi.fn()}
          onRequestConfirm={vi.fn()}
          onOpenCreateInstance={vi.fn()}
          onOpenEditInstance={vi.fn()}
          onOpenStrategyDetail={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(getRenderedRowNames(container)).toEqual(['策略A', '策略B', '策略C']);

    // 点击表头「累计已实现盈亏」-> 盈亏降序
    const pnlHeaderBtn = screen.getByRole('button', { name: '累计已实现盈亏' });
    fireEvent.click(pnlHeaderBtn);
    expect(pnlHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    expect(getRenderedRowNames(container)).toEqual(['策略C', '策略A', '策略B']);

    // 点击工具栏「盈亏 ↓」-> 切换为盈亏升序
    fireEvent.click(screen.getByRole('button', { name: '盈亏 ↓' }));
    expect(pnlHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    expect(getRenderedRowNames(container)).toEqual(['策略B', '策略A', '策略C']);

    // 点击工具栏「资金」-> 资金配额降序（配额相同时单笔金额降序）
    fireEvent.click(screen.getByRole('button', { name: '资金' }));
    const capHeaderBtn = screen.getByRole('button', { name: '资金配额 / 单笔金额' });
    expect(capHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    expect(pnlHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('none');
    expect(getRenderedRowNames(container)).toEqual(['策略C', '策略B', '策略A']);

    // 再次点击表头「资金配额 / 单笔金额」-> 资金升序
    fireEvent.click(capHeaderBtn);
    expect(capHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    expect(getRenderedRowNames(container)).toEqual(['策略A', '策略B', '策略C']);

    // 点击「默认排序」-> 恢复原始顺序
    fireEvent.click(screen.getByRole('button', { name: '默认排序' }));
    expect(capHeaderBtn.closest('th')?.getAttribute('aria-sort')).toBe('none');
    expect(getRenderedRowNames(container)).toEqual(['策略A', '策略B', '策略C']);
  });
});
