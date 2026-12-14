import React, { useEffect, useRef } from 'react';
import { useI18n } from '@arb/web-core';

export interface ConfirmActionModalState {
  open?: boolean;
  title: string;
  subject?: { label: string; value: string };
  message: string;
  consequence?: string;
  confirmLabel?: string;
  actionLabel?: string;
  danger?: boolean;
}

export interface ConfirmActionModalProps {
  dialog: ConfirmActionModalState | null;
  onResolve: (approved: boolean) => void;
}

/**
 * 符合 Apple HIG (`alerts.md` / `accessibility.md`) 的高危实盘操作二次确认弹窗：
 * 1. `role="alertdialog"`、`aria-modal="true"`，绑定标题与后果说明读屏语义。
 * 2. 打开时自动将焦点锚定在安全的「取消」按钮上，防止回车误触高危动作，并锁定 `Tab` 循环焦点。
 * 3. 支持 `Escape` 键与遮罩点击安全关闭，主动作按钮统一采用动词开头（Verb-led）标签。
 */
export function ConfirmActionModal({
  dialog,
  onResolve,
}: ConfirmActionModalProps): React.ReactElement | null {
  const { t } = useI18n();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const isOpen = Boolean(dialog && dialog.open !== false);

  useEffect(() => {
    if (!isOpen) return undefined;
    cancelBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onResolve(false);
        return;
      }
      if (e.key === 'Tab') {
        const first = cancelBtnRef.current;
        const last = confirmBtnRef.current;
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onResolve]);

  if (!dialog || dialog.open === false) return null;

  return (
    <div
      id="confirm-action-modal"
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={() => onResolve(false)}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 460 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="confirm-dialog-title" className="modal-title">
            {dialog.title}
          </h2>
        </div>

        {dialog.subject ? (
          <div className="panel" style={{ padding: '10px 14px', background: 'var(--bg-2)' }}>
            <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
              {dialog.subject.label}
            </div>
            <div className="mono" style={{ fontWeight: 600 }}>
              {dialog.subject.value}
            </div>
          </div>
        ) : null}

        <p
          id="confirm-dialog-desc"
          style={{ margin: 0, color: 'var(--label-1)', lineHeight: 1.55 }}
        >
          {dialog.message}
        </p>

        {dialog.consequence ? (
          <div
            className={`alert-banner ${dialog.danger ? 'tone-neg' : 'tone-warn'}`}
            style={{ fontSize: 'var(--text-footnote)' }}
          >
            <span>{dialog.consequence}</span>
          </div>
        ) : null}

        <div className="modal-actions">
          <button
            id="btn-confirm-cancel"
            ref={cancelBtnRef}
            type="button"
            className="btn"
            autoFocus
            onClick={() => onResolve(false)}
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            id="btn-confirm-accept"
            ref={confirmBtnRef}
            type="button"
            className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => onResolve(true)}
          >
            {dialog.confirmLabel || dialog.actionLabel || t('确认执行', 'Confirm Action')}
          </button>
        </div>
      </div>
    </div>
  );
}
