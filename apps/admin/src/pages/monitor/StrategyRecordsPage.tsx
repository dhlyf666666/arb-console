/**
 * 策略全量归因明细单页（`adm-strategy-records`）：按策略与 7 大维度分页检索成交、对冲、持仓与订单流水。
 */

import React, { useCallback } from 'react';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { StrategyRecordList } from '@arb/web-core';
import type { DashboardStatePayload, StrategyRecordsPayload } from '../../types/domain';

/** 读取本端策略快照，成交、仓位或账本同步变动时刷新明细。 */
export default function StrategyRecordsPage({
  apiConfig,
  state,
  onOpenStrategyDetail,
}: {
  apiConfig: ApiClientConfig;
  state?: DashboardStatePayload | null;
  onOpenStrategyDetail?: (instanceId: string) => void;
}): React.ReactElement {
  const load = useCallback((signal: AbortSignal) => (
    adminApiFetch<StrategyRecordsPayload>(apiConfig, '/api/admin/strategy-records', { signal })
  ), [apiConfig]);

  return (
    <StrategyRecordList id="view-adm-strategy-records" load={load} state={state} onSelectStrategy={onOpenStrategyDetail} />
  );
}
