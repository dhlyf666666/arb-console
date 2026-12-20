/**
 * 观测台策略归因记录 7 维分页检索只读单页（`desk-strategy-records`）。
 */

import React, { useCallback } from 'react';
import { deskApiFetch, type DeskApiClientConfig } from '../../api/deskHttpClient';
import { StrategyRecordList } from '@arb/web-core';
import {
  type DeskStatePayload,
  type StrategyRecordsPayload,
} from '../../types/deskDomain';

/** 读取本端策略快照，成交、仓位或账本同步变动时刷新明细。 */
export default function StrategyRecordsPage({
  apiConfig,
  state,
  onOpenStrategyDetail,
}: {
  apiConfig: DeskApiClientConfig;
  state?: DeskStatePayload | null;
  onOpenStrategyDetail?: (instanceId: string) => void;
}): React.ReactElement {
  const load = useCallback((signal: AbortSignal) => (
    deskApiFetch<StrategyRecordsPayload>(apiConfig, '/api/desk/strategy-records', { signal })
  ), [apiConfig]);

  return (
    <StrategyRecordList id="view-desk-strategy-records" load={load} state={state} onSelectStrategy={onOpenStrategyDetail} />
  );
}
