import { useEffect, useMemo, useState } from 'react';
import { strategyRecordTabs } from '../config/tradeRecords';
import { useI18n } from '../i18n/I18nContext';
import type { SharedTelemetryStateView, StrategyRecordsPayload } from '../types/shared';
import {
  groupStrategyRecords, matchesRecord, mergeLiveStateIntoRecordsSnapshot, paginateStrategyRows, RECORD_PAGE_SIZE,
} from '../utils/recordsEngine';
import { RecordTabs, RecordToolbar, useRecordFilters, useRecordTab } from './TradeRecords';
import { StrategyRecordsTable } from './StrategyRecordsTable';

interface StrategyListProps {
  id: string;
  state?: SharedTelemetryStateView | null;
  load: (signal: AbortSignal) => Promise<StrategyRecordsPayload>;
  onSelectStrategy?: (instanceId: string) => void;
}

/** 按成交和仓位变化更新归属快照，切换来源时撤销在途读取，失败时保留上次记录。 */
function useStrategySnapshot({ state, load }: StrategyListProps) {
  const [snapshot, setSnapshot] = useState<StrategyRecordsPayload | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reload, setReload] = useState(0);
  const lastSync = state?.exchange_ledger?.last_synced_at_ms;
  const { trades_filled, trades_rolled_back } = state?.stats ?? {};
  const positionCount = state?.positions?.length;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStatus('loading');
    load(signal).then(records => {
      if (signal.aborted) return;
      setSnapshot(records);
      setStatus('ready');
    }).catch(() => {
      if (!signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [load, lastSync, trades_filled, trades_rolled_back, positionCount, reload]);

  return { snapshot, status, refresh: () => setReload(count => count + 1) };
}

/** 在策略视图展示可归属的组合和执行记录，现货余额仅按市场筛选。 */
export function StrategyRecordList(props: StrategyListProps) {
  const { id, state, onSelectStrategy } = props;
  const { isEn, t } = useI18n();
  const { snapshot, status, refresh } = useStrategySnapshot(props);
  const loading = status === 'loading';
  const { active, select, page, setPage } = useRecordTab(strategyRecordTabs);
  const [filters, change] = useRecordFilters();
  const records = useMemo(() => mergeLiveStateIntoRecordsSnapshot(snapshot, state), [snapshot, state]);
  const groups = useMemo(() => records && groupStrategyRecords(records, isEn), [records, isEn]);
  const names = useMemo(() => new Map(records?.strategies?.map(s => [s.instance_id, s.name])), [records]);
  const hasStrategies = active !== 'balances';
  const hideUnassigned = active === 'candidates' && filters.strategy === '__unowned__';
  const strategy = hasStrategies && !hideUnassigned ? filters.strategy : '';
  const paged = useMemo(() => {
    const source = groups?.[active] ?? [];
    const matches = source.filter(row => matchesRecord(row, { ...filters, strategy, tab: active }));
    return paginateStrategyRows(matches, page, RECORD_PAGE_SIZE, isEn);
  }, [groups, active, filters, strategy, page, isEn]);

  return (
    <section id={id} className="panel records-panel">
      <RecordTabs tabs={strategyRecordTabs} active={active} select={select} rows={groups}>
        <button type="button" className="btn btn-xs btn-tinted" disabled={loading} onClick={refresh}>
          {loading ? t('加载中…', 'Loading…') : t('刷新明细', 'Refresh')}
        </button>
      </RecordTabs>
      {status === 'error' && (
        <div className="panel-body warn-text" role="status">
          {t('策略记录刷新失败，数据可能不完整。', 'Strategy refresh failed. Records may be incomplete.')}
        </div>
      )}
      {records && (
        <>
          <RecordToolbar filters={{ ...filters, strategy }} change={change} paging={paged} setPage={setPage}
            strategies={hasStrategies ? records.strategies ?? [] : undefined} showUnassigned={active !== 'candidates'} />
          <div className="table-wrap">
            <StrategyRecordsTable tab={active} rows={paged.rows as unknown as Record<string, unknown>[]}
              strategyNameMap={names} showStrategyColumn={hasStrategies} onSelectStrategy={onSelectStrategy} />
          </div>
        </>
      )}
    </section>
  );
}
