/**
 * 观测台只读高基数表格虚拟滚动视图组件（`@tanstack/react-virtual`）。
 * 保持原生 `<table>` 列对齐语义，超过阈值时绑定显式有界高度滚动容器（`maxHeight` + `overflow-y: auto`），
 * 并在 `jsdom`（`clientHeight === 0`）测试环境中提供有界初始窗口回退。
 */

import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export interface DeskVirtualTableProps<T> {
  items: readonly T[];
  colSpan: number;
  rowHeight?: number;
  maxHeight?: number | string;
  emptyMessage: React.ReactNode;
  renderHeader: () => React.ReactNode;
  getRowKey: (item: T, index: number) => string;
  renderRowCells: (item: T, index: number) => React.ReactNode;
}

const VIRTUAL_THRESHOLD = 50;
const FALLBACK_VISIBLE_ROWS = 24;

export function DeskVirtualTable<T>({
  items,
  colSpan,
  rowHeight = 44,
  maxHeight = '64vh',
  emptyMessage,
  renderHeader,
  getRowKey,
  renderRowCells,
}: DeskVirtualTableProps<T>): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const enableVirtual = items.length > VIRTUAL_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: enableVirtual ? items.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
    initialRect: { width: 1200, height: 560 },
  });

  if (items.length === 0) {
    return (
      <div className="table-wrap">
        <table>
          <thead>{renderHeader()}</thead>
          <tbody>
            <tr>
              <td colSpan={colSpan} className="muted">
                {emptyMessage}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  if (!enableVirtual) {
    return (
      <div className="table-wrap">
        <table>
          <thead>{renderHeader()}</thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={getRowKey(item, idx)}>{renderRowCells(item, idx)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const virtualRows = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();
  const fallbackCount = Math.min(items.length, FALLBACK_VISIBLE_ROWS);
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom =
    virtualRows.length > 0
      ? Math.max(0, totalSize - virtualRows[virtualRows.length - 1].end)
      : Math.max(0, (items.length - fallbackCount) * rowHeight);

  return (
    <div
      ref={scrollRef}
      className="table-wrap table-wrap--virtual"
      style={{ maxHeight, overflowY: 'auto' }}
    >
      <table>
        <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>{renderHeader()}</thead>
        <tbody>
          {paddingTop > 0 ? (
            <tr aria-hidden="true">
              <td colSpan={colSpan} style={{ height: paddingTop, padding: 0, border: 'none' }} />
            </tr>
          ) : null}
          {virtualRows.length > 0
            ? virtualRows.map((vRow) => {
                const item = items[vRow.index];
                return (
                  <tr key={getRowKey(item, vRow.index)} data-index={vRow.index}>
                    {renderRowCells(item, vRow.index)}
                  </tr>
                );
              })
            : items.slice(0, fallbackCount).map((item, idx) => (
                <tr key={getRowKey(item, idx)} data-index={idx}>
                  {renderRowCells(item, idx)}
                </tr>
              ))}
          {paddingBottom > 0 ? (
            <tr aria-hidden="true">
              <td colSpan={colSpan} style={{ height: paddingBottom, padding: 0, border: 'none' }} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
