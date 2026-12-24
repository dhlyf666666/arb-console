/**
 * RBAC 角色用户、强制 MFA、内联模态重置密码与活跃会话吊销单页（`adm-users`）：
 * 严禁使用 `window.prompt`；对齐 `POST /api/admin/users`、`DELETE /api/admin/users/:u`、`/reset-password`、`/reset-totp` 与 `DELETE /api/admin/sessions/:id`。
 * 绑定 `usePageTab` 支持从全局搜索/侧栏直达 `accounts`（系统账号）与 `sessions`（在线会话）子标签。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, useI18n, usePageTab } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  AdminResetPasswordModal,
  UserCreateModal,
} from '../../components/modals/UserModals';
import type { ActiveSessionView, RbacUserPublic } from '../../types/domain';

export default function UsersSessionsPage({
  apiConfig,
  onToast,
  onRequestConfirm,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const [users, setUsers] = useState<RbacUserPublic[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionView[]>([]);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<RbacUserPublic | null>(null);
  const [resetPwdUser, setResetPwdUser] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const tabs = [
    ['accounts', `${t('系统账号', 'Users')} (${users.length})`],
    ['sessions', `${t('在线会话', 'Sessions')} (${sessions.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  const loadData = useCallback(async () => {
    try {
      const [uRes, sRes] = await Promise.all([
        adminApiFetch<{ users: RbacUserPublic[] }>(apiConfig, '/api/admin/users'),
        adminApiFetch<{ sessions: ActiveSessionView[] }>(apiConfig, '/api/admin/sessions'),
      ]);
      setUsers(uRes.users || []);
      setSessions(sRes.sessions || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleUserEnabled = async (u: RbacUserPublic) => {
    if (busyKey) return;
    setBusyKey(`toggle:${u.username}`);
    try {
      await adminApiFetch(apiConfig, '/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: u.username,
          display_name: u.display_name,
          role: u.role,
          password: null,
          enabled: !u.enabled,
        }),
      });
      onToast(
        u.enabled
          ? t(`已禁用账号 ${u.username}`, `Disabled ${u.username}`)
          : t(`已启用账号 ${u.username}`, `Enabled ${u.username}`)
      );
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const resetTotp = async (username: string) => {
    if (busyKey) return;
    setBusyKey(`totp:${username}`);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/users/${encodeURIComponent(username)}/reset-totp`,
        { method: 'POST', body: '{}' }
      );
      onToast(
        t(
          `已重置 ${username} 的 TOTP 密钥，下次登录将重新引导扫码绑定`,
          `Reset TOTP for ${username}`
        )
      );
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const deleteUser = async (username: string) => {
    if (busyKey) return;
    const ok = await onRequestConfirm({
      title: t(`确认删除用户 ${username}`, `Delete User ${username}`),
      message: t(
        '删除后该账号所有会话与 Passkey 将立即失效。',
        'All sessions and passkeys for this user will be revoked.'
      ),
      confirmLabel: t('确认删除', 'Delete'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey(`del:${username}`);
    try {
      await adminApiFetch(apiConfig, `/api/admin/users/${encodeURIComponent(username)}`, {
        method: 'DELETE',
      });
      onToast(t(`已移除用户 ${username}`, `Deleted user ${username}`));
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const revokeSession = async (session: ActiveSessionView) => {
    if (busyKey) return;
    const ok = await onRequestConfirm({
      title: t(`确认吊销 ${session.username} 的在线会话`, `Revoke Session for ${session.username}`),
      message: t(
        '吊销后该会话令牌立即失效，客户端将被强制下线并跳转登录验证。',
        'The session token will be immediately invalidated and signed out.'
      ),
      confirmLabel: t('强制下线', 'Revoke'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey(`sess:${session.session_id}`);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/sessions/${encodeURIComponent(session.session_id)}`,
        { method: 'DELETE' }
      );
      onToast(t('该会话令牌已被立即强制吊销下线', 'Session token revoked'));
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section id="view-adm-users" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="segmented" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`seg-btn ${tab === key ? 'is-active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'accounts' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('RBAC 角色操作员与只读观察员名录', 'RBAC Operators & Read-Only Viewers')}
            </h3>
            <button
              type="button"
              className="btn btn-xs btn-primary"
              onClick={() => {
                setEditingUser(null);
                setUserModalOpen(true);
              }}
            >
              {t('+ 创建新账号', '+ Create User')}
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('用户名 / 姓名', 'Username / Name')}</th>
                  <th>{t('角色 / 状态', 'Role / Status')}</th>
                  <th>{t('TOTP / Passkey 状态', 'MFA & Passkeys')}</th>
                  <th>{t('最近登录', 'Last Login')}</th>
                  <th>{t('管理操作', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {users.length > 0 ? (
                  users.map((u) => (
                    <tr key={u.username}>
                      <td>
                        <strong className="mono">{u.username}</strong> · {u.display_name}
                      </td>
                      <td>
                        <span className="tag tag-cyan mono">{u.role}</span>{' '}
                        <span className={`tag ${u.enabled ? 'tag-positive' : 'tag-warning'}`}>
                          {u.enabled ? t('启用', 'Active') : t('禁用', 'Disabled')}
                        </span>
                      </td>
                      <td>
                        <span className={`tag ${u.totp_enabled ? 'tag-positive' : 'tag-warning'}`}>
                          {u.totp_enabled ? 'TOTP Active' : 'Pending Setup'}
                        </span>{' '}
                        <span className="tag">Passkeys: {u.passkey_count}</span>
                      </td>
                      <td className="mono muted">{fmtDateTime(u.last_login_ms)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busyKey !== null}
                            onClick={() => {
                              setEditingUser(u);
                              setUserModalOpen(true);
                            }}
                          >
                            {t('编辑', 'Edit')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busyKey !== null}
                            onClick={() => toggleUserEnabled(u)}
                          >
                            {u.enabled ? t('禁用', 'Disable') : t('启用', 'Enable')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-tinted"
                            disabled={busyKey !== null}
                            onClick={() => setResetPwdUser(u.username)}
                          >
                            {t('重置密码', 'Reset Password')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busyKey !== null}
                            onClick={() => resetTotp(u.username)}
                          >
                            {t('重置 TOTP', 'Reset TOTP')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-danger"
                            disabled={busyKey !== null}
                            onClick={() => deleteUser(u.username)}
                          >
                            {t('删除', 'Delete')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('暂无 RBAC 账号记录', 'No RBAC user accounts loaded')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'sessions' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('当前在线会话与强制下线管控', 'Active Authenticated Sessions')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('用户 / 门户', 'User / Portal')}</th>
                  <th>{t('角色', 'Role')}</th>
                  <th>{t('签发时间 / 到期时间', 'Issued / Expires')}</th>
                  <th>{t('吊销', 'Revoke')}</th>
                </tr>
              </thead>
              <tbody>
                {sessions.length > 0 ? (
                  sessions.map((s) => (
                    <tr key={s.session_id}>
                      <td>
                        <strong className="mono">{s.username}</strong> ({s.portal})
                      </td>
                      <td>
                        <span className="tag mono">{s.role}</span>
                      </td>
                      <td className="mono muted">
                        {fmtDateTime(s.created_at_ms)} → {fmtDateTime(s.expires_at_ms)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          disabled={busyKey !== null}
                          onClick={() => revokeSession(s)}
                        >
                          {t('强制下线', 'Revoke')}
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="muted">
                      {t('当前无在线活跃会话', 'No active sessions')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <UserCreateModal
        open={userModalOpen}
        editingUser={editingUser}
        apiConfig={apiConfig}
        onToast={onToast}
        onSaved={loadData}
        onClose={() => setUserModalOpen(false)}
      />

      <AdminResetPasswordModal
        open={Boolean(resetPwdUser)}
        targetUsername={resetPwdUser}
        apiConfig={apiConfig}
        onToast={onToast}
        onSaved={loadData}
        onClose={() => setResetPwdUser(null)}
      />
    </section>
  );
}
