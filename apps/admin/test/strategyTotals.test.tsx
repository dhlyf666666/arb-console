import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@arb/web-core';
import { StrategyTotals } from '../src/components/StrategyTotals';
import OverviewPage from '../src/pages/monitor/OverviewPage';
import InstancesPage from '../src/pages/strategy/InstancesPage';
import type { StrategyInstance } from '../src/types/domain';

afterEach(cleanup);

/** 生成与策略列表结构一致的实例，各行保留独立的成交计数和启用状态。 */
function instance(index: number, pnl: StrategyInstance['realized_pnl_usd']): StrategyInstance {
  return {
    instance_id: `strategy-${index}`, name: `策略 ${index}`, archetype: 'lead_lag_maker_basis_mr',
    stage: 'production_live', enabled: index === 5, allocated_capital_usd: 60, order_notional_usd: 25,
    min_net_spread_bps: 5, depth_tier: 'l2_top5', symbols: [], account_ids: [], target_account_ids: [],
    realized_pnl_usd: pnl, trades_count: [11, 0, 37, 488, 0, 9][index],
  };
}

describe('管理端策略累计已实现盈亏', () => {
  it('总览与列表合计一致，包含已停用实例，独立于本轮引擎统计和实盘子集', () => {
    const instances = ['-0.9154', 0, '-0.3590', -3.736, '0', '-0.1858'].map((pnl, i) => instance(i, pnl));
    const state = {
      instances,
      live_strategies: [instances[5]],
      stats: { cumulative_pnl_usd: '-0.2745', trades_filled: 7, trades_rolled_back: 0 },
    };
    const navigate = vi.fn();
    const { container, rerender } = render(<I18nProvider><OverviewPage state={state} onNavigate={navigate} /></I18nProvider>);
    const link = screen.getByRole('button', { name: /策略累计已实现盈亏/ });
    expect(link.textContent).toContain('−$5.1962');
    expect(link.textContent).toContain('执行 545 笔');
    expect(container.querySelector('.engine-totals')?.textContent).toContain('−$0.2745');
    expect(container.querySelector('.engine-totals')?.textContent).toContain('成交 7');
    expect(screen.getByText(/等待主网成交与资金费账本同步/)).toBeTruthy();
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith('adm-instances');

    const reset = { ...state, stats: { cumulative_pnl_usd: 0, trades_filled: 0 } };
    rerender(<I18nProvider><OverviewPage state={reset} onNavigate={navigate} /></I18nProvider>);
    expect(link.textContent).toContain('−$5.1962');
    expect(container.querySelector('.engine-totals')?.textContent).toContain('$0.0000');
    rerender(
      <I18nProvider>
        <InstancesPage state={state} apiConfig={{ apiOrigin: '', token: null }} onRefresh={vi.fn()} onToast={vi.fn()}
          onRequestConfirm={vi.fn()} onOpenCreateInstance={vi.fn()} onOpenEditInstance={vi.fn()} onOpenStrategyDetail={vi.fn()} />
      </I18nProvider>
    );
    expect(container.querySelector('.strategy-totals')?.textContent).toBe(link.textContent);
    expect(container.querySelectorAll('.instance-list tbody tr')).toHaveLength(6);
  });

  it('数据不完整时不显示局部合计，缺失执行笔数不影响已确认的盈亏', () => {
    const totals = (instances?: StrategyInstance[]) => (
      <I18nProvider><StrategyTotals instances={instances} /></I18nProvider>
    );
    const { rerender } = render(totals());
    expect(screen.getByText('等待策略同步')).toBeTruthy();
    rerender(totals([]));
    expect(screen.getByText('暂无策略')).toBeTruthy();
    for (const missing of [undefined, ' ', 'invalid', Number.NaN]) {
      rerender(totals([instance(0, '-1.05'), instance(1, missing)]));
      expect(screen.getByText('—')).toBeTruthy();
      expect(screen.getByText('1 套策略盈亏待同步')).toBeTruthy();
    }
    rerender(totals([{ ...instance(0, '0'), trades_count: undefined }]));
    expect(screen.getByText('$0.0000')).toBeTruthy();
    expect(screen.getByText(/执行 — 笔/)).toBeTruthy();
  });

  it('合计遵循列表四位小数精度，跨阶段和排列变化保留已实现记录', () => {
    const rows: StrategyInstance[] = [
      { ...instance(0, '0.00005'), stage: 'shadow_paper' },
      { ...instance(1, '1.5e-4'), stage: 'canary_live' },
      instance(2, '-0.00025'),
    ];
    const totals = (instances: StrategyInstance[]) => <I18nProvider><StrategyTotals instances={instances} /></I18nProvider>;
    const { rerender } = render(totals(rows));
    expect(screen.getByText('$0.0000')).toBeTruthy();
    rerender(totals([...rows].reverse()));
    expect(screen.getByText('$0.0000')).toBeTruthy();
    rerender(totals(rows.slice(0, 2)));
    expect(screen.getByText('+$0.0003')).toBeTruthy();
  });
});
