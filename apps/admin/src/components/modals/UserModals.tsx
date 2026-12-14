import React, { useEffect, useState } from 'react';
import {
  fmtDateTime,
  invokeBrowserPasskeyRegistration,
  useI18n,
  type ServerPasskeyRegisterOptions,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type {
  PasskeyCredentialPublic,
  RbacRole,
  RbacUserPublic,
} from '../../types/domain';

const MIN_PASSWORD_LEN = 10;

function useModalEscapeClose(open: boolean, busy: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);
}

/**
 * RBAC 角色用户创建 / 编辑弹窗（`#modal-user`）：统一提交 `POST /api/admin/users`。
 */
export function UserCreateModal({
  open,
  editingUser = null,
  apiConfig,
  onToast,
  onSaved,
  onClose,
}: {
  open: boolean;
  editingUser?: RbacUserPublic | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<RbacRole>('viewer');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);

  useModalEscapeClose(open, busy, onClose);

  useEffect(() => {
    if (!open) return;
    if (editingUser) {
      setUsername(editingUser.username);
      setDisplayName(editingUser.display_name);
      setRole(editingUser.role);
      setEnabled(editingUser.enabled);
    } else {
      setUsername('');
      setDisplayName('');
      setRole('viewer');
      setEnabled(true);
    }
    setPassword('');
  }, [open, editingUser?.username]);

  if (!open) return null;

  const isEdit = Boolean(editingUser);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEdit && password.length < MIN_PASSWORD_LEN) {
      onToast(t('初始密码长度不得少于 10 位', 'Initial password must be at least 10 characters'), true);
      return;
    }
    if (isEdit && password.length > 0 && password.length < MIN_PASSWORD_LEN) {
      onToast(t('新密码长度不得少于 10 位', 'New password must be at least 10 characters'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          display_name: displayName.trim() || username.trim(),
          role,
          password: password ? password : null,
          enabled,
        }),
      });
      onToast(isEdit ? t('操作员信息已更新', 'Operator updated') : t('新操作员账号已创建', 'Operator account created'));
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="modal-user" className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 480 }} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">
            {isEdit
              ? t(`编辑操作员 · ${editingUser?.username}`, `Edit Operator · ${editingUser?.username}`)
              : t('创建 RBAC 操作员或只读观察员', 'Create RBAC User')}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="field">
          <label>{t('登录用户名', 'Username')}</label>
          <input
            className="mono"
            required
            disabled={isEdit}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="auditor_01"
          />
        </div>

        <div className="field">
          <label>{t('显示姓名', 'Display Name')}</label>
          <input
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Risk Auditor"
          />
        </div>

        <div className="field">
          <label>{t('权限角色 (RBAC)', 'RBAC Role')}</label>
          <select value={role} onChange={(e) => setRole(e.target.value as RbacRole)}>
            <option value="viewer">{t('只读观察员 (Viewer - 仅可登录观测台)', 'Viewer (Desk Read-Only)')}</option>
            <option value="risk_officer">{t('独立风控官 (Risk Officer)', 'Risk Officer')}</option>
            <option value="quant_operator">{t('量化策略交易员 (Quant Operator)', 'Quant Operator')}</option>
            <option value="super_admin">{t('超级管理员 (Super Admin)', 'Super Admin')}</option>
          </select>
        </div>

        <div className="field">
          <label>
            {isEdit
              ? t('更新密码（可选，留空保持不变，>= 10 位）', 'New Password (optional, >= 10 chars)')
              : t('初始密码（至少 10 位，首次登录强制绑定 TOTP）', 'Initial Password (min 10 chars)')}
          </label>
          <input
            type="password"
            minLength={MIN_PASSWORD_LEN}
            required={!isEdit}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-footnote)' }}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t('账号启用状态', 'Account enabled')}
        </label>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('保存中...', 'Saving...') : t('保存账号', 'Save User')}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * 管理员强制重置指定账号密码弹窗（`#modal-reset-password`，严禁使用原生 `window.prompt`）。
 */
export function AdminResetPasswordModal({
  open,
  targetUsername,
  apiConfig,
  onToast,
  onSaved,
  onClose,
}: {
  open: boolean;
  targetUsername: string | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useModalEscapeClose(Boolean(open && targetUsername), busy, onClose);

  useEffect(() => {
    if (open) {
      setNewPassword('');
      setConfirmPassword('');
    }
  }, [open, targetUsername]);

  if (!open || !targetUsername) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < MIN_PASSWORD_LEN) {
      onToast(t('新密码长度至少为 10 个字符', 'New password must be at least 10 characters'), true);
      return;
    }
    if (newPassword !== confirmPassword) {
      onToast(t('两次输入的新密码不一致', 'Password confirmation does not match'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/users/${encodeURIComponent(targetUsername)}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ new_password: newPassword }),
        }
      );
      onToast(t(`已重置 ${targetUsername} 登录密码并吊销旧会话`, `Password reset for ${targetUsername}`));
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="modal-reset-password" className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" style={{ maxWidth: 440 }} onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">
            {t(`重置账号密码 · ${targetUsername}`, `Reset Password · ${targetUsername}`)}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="field">
          <label htmlFor="reset-pwd-input">{t('新密码（至少 10 位）', 'New Password (min 10 chars)')}</label>
          <input
            id="reset-pwd-input"
            type="password"
            minLength={MIN_PASSWORD_LEN}
            required
            autoFocus
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="reset-pwd-confirm">{t('确认新密码', 'Confirm New Password')}</label>
          <input
            id="reset-pwd-confirm"
            type="password"
            minLength={MIN_PASSWORD_LEN}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button id="btn-confirm-reset-pwd" type="submit" className="btn btn-danger" disabled={busy}>
            {busy ? t('重置中...', 'Resetting...') : t('确认重置密码', 'Reset Password')}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * 当前登录账号 FIDO2 Passkey 硬件通行密钥绑定与解绑弹窗（`#modal-passkeys`）。
 */
export function PasskeyManagerModal({
  open,
  apiConfig,
  onToast,
  onClose,
}: {
  open: boolean;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [passkeys, setPasskeys] = useState<PasskeyCredentialPublic[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  useModalEscapeClose(open, busy, onClose);

  const loadList = async () => {
    try {
      const res = await adminApiFetch<{ passkeys: PasskeyCredentialPublic[] }>(
        apiConfig,
        '/api/auth/passkey/list'
      );
      setPasskeys(res.passkeys || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  useEffect(() => {
    if (open) {
      void loadList();
    }
  }, [open]);

  if (!open) return null;

  const handleRegister = async () => {
    setBusy(true);
    try {
      const rpId = window.location.hostname || 'localhost';
      const opts = await adminApiFetch<ServerPasskeyRegisterOptions>(
        apiConfig,
        '/api/auth/passkey/register/options',
        {
          method: 'POST',
          body: JSON.stringify({ rp_id: rpId }),
        }
      );
      const regPayload = await invokeBrowserPasskeyRegistration(
        opts,
        label.trim() || 'MacBook Touch ID'
      );
      await adminApiFetch(apiConfig, '/api/auth/passkey/register/verify', {
        method: 'POST',
        body: JSON.stringify(regPayload),
      });
      setLabel('');
      onToast(t('硬件 Passkey 绑定成功', 'Passkey registered'));
      await loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (credId: string) => {
    try {
      await adminApiFetch(
        apiConfig,
        `/api/auth/passkey/${encodeURIComponent(credId)}`,
        { method: 'DELETE' }
      );
      onToast(t('已解绑该 Passkey', 'Passkey removed'));
      await loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <div id="modal-passkeys" className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h2 className="modal-title">{t('FIDO2 Passkey 通行密钥管理', 'Manage Passkeys')}</h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="nav-search-input"
            style={{ flex: 1 }}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('新设备名称，如 MacBook Pro Touch ID', 'Device label (e.g. Touch ID)')}
          />
          <button type="button" className="btn btn-primary" disabled={busy} onClick={handleRegister}>
            {t('+ 绑定新设备', '+ Register Passkey')}
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('设备备注', 'Label')}</th>
                <th>RP ID</th>
                <th>{t('绑定时间 / 最近使用', 'Created / Last Used')}</th>
                <th>{t('操作', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {passkeys.length > 0 ? (
                passkeys.map((pk) => (
                  <tr key={pk.credential_id}>
                    <td>{pk.label}</td>
                    <td className="mono">{pk.rp_id}</td>
                    <td className="mono muted">
                      {fmtDateTime(pk.created_at_ms)}
                      {pk.last_used_ms ? ` · ${fmtDateTime(pk.last_used_ms)}` : ''}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        onClick={() => handleDelete(pk.credential_id)}
                      >
                        {t('解绑', 'Remove')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('当前账号暂未绑定 Passkey 设备', 'No Passkeys registered yet')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
}
