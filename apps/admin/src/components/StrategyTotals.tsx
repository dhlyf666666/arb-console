import { useMemo } from 'react';
import { decimalToScaledBigInt, PnlAmount, scaledBigIntToDecimal, useI18n } from '@arb/web-core';
import type { StrategyInstance } from '../types/domain';

const PNL_DECIMALS = 4;

/** 按列表四位美元精度逐行取整。多读一位小数，让正负金额按同一规则四舍五入。 */
function displayedPnlUnits(value: StrategyInstance['realized_pnl_usd']) {
  const scaled = decimalToScaledBigInt(value, PNL_DECIMALS + 1);
  if (scaled === null) return null;
  const magnitude = scaled < 0n ? -scaled : scaled;
  const rounded = (magnitude + 5n) / 10n;
  return scaled < 0n ? -rounded : rounded;
}

/** 按现存策略逐行汇总，保留停用和切换阶段前的历史。任一字段缺失时只标记该项合计待同步。 */
function sumInstances(instances: readonly StrategyInstance[]) {
  let pnl = 0n;
  let missingPnl = 0;
  let executions: bigint | null = 0n;
  for (const instance of instances) {
    const amount = displayedPnlUnits(instance.realized_pnl_usd);
    if (amount === null) missingPnl++;
    else pnl += amount;

    const count = instance.trades_count;
    if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
      executions = null;
    } else if (executions !== null) {
      executions += BigInt(count);
    }
  }
  const realizedPnl = missingPnl === 0 ? scaledBigIntToDecimal(pnl, PNL_DECIMALS) : null;
  return { realizedPnl, missingPnl, executions };
}

/** 展示策略列表累计已实现盈亏和归属到实例的执行笔数，区分未加载、空列表和真实零值。 */
export function StrategyTotals({ instances }: { instances?: readonly StrategyInstance[] }) {
  const { t } = useI18n();
  const totals = useMemo(() => instances?.length ? sumInstances(instances) : null, [instances]);
  let detail = t('等待策略同步', 'Waiting for strategies');
  if (instances?.length === 0) detail = t('暂无策略', 'No strategies');
  if (totals) {
    const executions = totals.executions?.toString() ?? '—';
    detail = t(`含已停用 · 执行 ${executions} 笔`, `Incl. stopped · ${executions} executions`);
    if (totals.missingPnl) {
      detail = t(`${totals.missingPnl} 套策略盈亏待同步`, `Pending PnL for ${totals.missingPnl} strategies`);
    }
  }
  return (
    <span className="strategy-totals">
      <span className="kpi-label">{t('策略累计已实现盈亏', 'Cumulative Strategy PnL')}</span>
      <strong className="kpi-value"><PnlAmount value={totals?.realizedPnl} /></strong>
      <span className="muted">{detail}</span>
    </span>
  );
}
