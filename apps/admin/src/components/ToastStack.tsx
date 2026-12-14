import React from 'react';

export interface ToastMessage {
  id: number;
  text: string;
  isError: boolean;
}

/**
 * 轻量级非阻塞操作状态反馈队列。
 */
export function ToastStack({
  items,
  onDismiss,
}: {
  items: readonly ToastMessage[];
  onDismiss?: (id: number) => void;
}): React.ReactElement | null {
  if (!items.length) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          className={`toast-item ${item.isError ? 'is-error' : ''}`}
          onClick={() => onDismiss?.(item.id)}
        >
          {item.text}
        </div>
      ))}
    </div>
  );
}
