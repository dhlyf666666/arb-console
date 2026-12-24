import { useMemo } from 'react';
import { decimalToScaledBigInt, PnlAmount, scaledBigIntToDecimal, useI18n } from '@arb/web-core';
import type { StrategyInstance } from '../types/domain';

const FULL_PRECISION_SCALE = 18;
const DISPLAY_PNL_DECIMALS = 4;
const BOUNDARY_DIVISOR = 10n ** BigInt(FULL_PRECISION_SCALE - DISPLAY_PNL_DECIMALS);
const BOUNDARY_HALF = BOUNDARY_DIVISOR / 2n;

/**
 * 将全精度 18 位定点 `BigInt` 累计和在最终渲染边界执行唯一一次四舍五入至 4 位小数（避免逐行先取整带来的累加漂移）。
 */
function roundFullPrecisionSumToDisplay(sumScaled: bigint): string {
  const magnitude = sumScaled < 0n ? -sumScaled : sumScaled;
  const rounded4 = (magnitude + BOUNDARY_HALF) / BOUNDARY_DIVISOR;
  const signedRounded4 = sumScaled < 0n ? -rounded4 : rounded4;
  return scaledBigIntToDecimal(signedRounded4, DISPLAY_PNL_DECIMALS);
}

/**
 * 先以 18 位定点全精度跨策略求和（含已停用实例），最后在渲染边界做单次四舍五入；任一字段缺失时诚实标记待同步。
 */
function sumInstances(instances: readonly StrategyInstance[]) {
  let pnlScaled = 0n;
  let missingPnl = 0;
  let executions: bigint | null = 0n;
  for (const instance of instances) {
    const amount = decimalToScaledBigInt(instance.realized_pnl_usd, FULL_PRECISION_SCALE);
    if (amount === null) missingPnl++;
    else pnlScaled += amount;

    const count = instance.trades_count;
    if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
      executions = null;
    } else if (executions !== null) {
      executions += BigInt(count);
    }
  }
  const realizedPnl = missingPnl === 0 ? roundFullPrecisionSumToDisplay(pnlScaled) : null;
  return { realizedPnl, missingPnl, executions };
}

/** 展示策略列表累计已实现盈亏和归属到实例的执行笔数，区分未加载、空列表和真实零值。 */
export function StrategyTotals({ instances }: { instances?: readonly StrategyInstance[] }) {
  const { t } = useI18n();
  const totals = useMemo(() => (instances?.length ? sumInstances(instances) : null), [instances]);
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
      <strong className="kpi-value">
        <PnlAmount value={totals?.realizedPnl} />
      </strong>
      <span className="muted">{detail}</span>
    </span>
  );
}
