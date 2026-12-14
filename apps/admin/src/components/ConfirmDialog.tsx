/**
 * 二次确认模态框类型与组件统一导出（委托至无障碍 `ConfirmActionModal` 单一事实源）。
 */

export {
  ConfirmActionModal,
  ConfirmActionModal as ConfirmDialog,
  type ConfirmActionModalProps as ConfirmDialogProps,
  type ConfirmActionModalState,
  type ConfirmActionModalState as ConfirmDialogState,
  type ConfirmActionModalState as ConfirmRequest,
} from './ConfirmActionModal';
