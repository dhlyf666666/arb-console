import React, { useEffect, useMemo, useState } from 'react';
import {
  ALL_STRATEGY_ARCHETYPES,
  fmtDateTime,
  getArchetypeLabel,
  GUIDE_CATEGORY_GROUPS,
  invokeBrowserPasskeyRegistration,
  STRATEGY_DEPLOY_SPECS,
  useI18n,
  type ServerPasskeyRegisterOptions,
} from '@arb/web-core';
import { deskApiFetch, type DeskApiClientConfig } from '../api/deskHttpClient';
import type { PasskeyCredentialPublic, StrategyArchetype } from '../types/deskDomain';

/**
 * 观测台只读 18 大策略说明指南弹窗（`#modal-strategy-guide`）。
 */
export function DeskStrategyGuideModal({
  open,
  initialArchetype = 'lead_lag_maker_basis_mr',
  onClose,
}: {
  open: boolean;
  initialArchetype?: string;
  onClose: () => void;
}): React.ReactElement | null {
  const { isEn, t } = useI18n();
  const validInitial: StrategyArchetype = ALL_STRATEGY_ARCHETYPES.includes(
    initialArchetype as StrategyArchetype
  )
    ? (initialArchetype as StrategyArchetype)
    : 'lead_lag_maker_basis_mr';

  const [selectedArch, setSelectedArch] = useState<StrategyArchetype>(validInitial);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeCategory = useMemo(
    () =>
      GUIDE_CATEGORY_GROUPS.find((g) => g.archetypes.includes(selectedArch)) ||
      GUIDE_CATEGORY_GROUPS[0],
    [selectedArch]
  );

  if (!open) return null;
  const spec = STRATEGY_DEPLOY_SPECS[selectedArch];

  return (
    <div id="modal-strategy-guide" className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 780 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {t('18 大量化与套利策略适用场景参考指南', '18-Strategy Reference Guide')}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div id="modal-guide-cat-tabs" className="segmented">
          {GUIDE_CATEGORY_GROUPS.map((cat) => (
            <button
              key={cat.key}
              type="button"
              className={`seg-btn ${cat.key === activeCategory.key ? 'is-active' : ''}`}
              onClick={() => setSelectedArch(cat.archetypes[0])}
            >
              {isEn ? cat.en : cat.zh}
            </button>
          ))}
        </div>

        <div id="modal-seg-strategy-guide" className="segmented">
          {activeCategory.archetypes.map((arch) => (
            <button
              key={arch}
              type="button"
              className={`seg-btn ${arch === selectedArch ? 'is-active' : ''}`}
              onClick={() => setSelectedArch(arch)}
            >
              {getArchetypeLabel(arch, isEn)}
            </button>
          ))}
        </div>

        <div id="guide-specs-panel" className="panel" style={{ background: 'var(--bg-2)' }}>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>{getArchetypeLabel(selectedArch, isEn)}</strong>
              <span className="tag tag-cyan mono">{selectedArch}</span>
            </div>
            <p style={{ margin: 0 }}>{isEn ? spec.oneLinerEn : spec.oneLinerZh}</p>

            <div className="grid-2">
              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title pos">
                    {t('适用场景（何时开启有优势）', 'Best-Fit Scenarios')}
                  </span>
                </div>
                <div className="panel-body">{isEn ? spec.bestFitEn : spec.bestFitZh}</div>
              </div>
              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title warn-text">
                    {t('不适用场景（受费率/行情约束何时应停用）', 'When to Pause / Avoid')}
                  </span>
                </div>
                <div className="panel-body">{isEn ? spec.avoidWhenEn : spec.avoidWhenZh}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('关闭', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 观察员当前个人账号 Passkey 硬件通行密钥绑定弹窗（仅操作 `/api/desk/auth/passkey/*`，对齐 `PasskeyCredentialPublic.credential_id`）。
 */
export function DeskPasskeyModal({
  open,
  apiConfig,
  onToast,
  onClose,
}: {
  open: boolean;
  apiConfig: DeskApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  const [passkeys, setPasskeys] = useState<PasskeyCredentialPublic[]>([]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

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

  const loadPasskeys = async () => {
    try {
      const res = await deskApiFetch<{ passkeys: PasskeyCredentialPublic[] }>(
        apiConfig,
        '/api/desk/auth/passkey/list'
      );
      setPasskeys(res.passkeys || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  useEffect(() => {
    if (open) {
      void loadPasskeys();
    }
  }, [open]);

  if (!open) return null;

  const bindNew = async () => {
    setBusy(true);
    try {
      const rpId = window.location.hostname || 'localhost';
      const opts = await deskApiFetch<ServerPasskeyRegisterOptions>(
        apiConfig,
        '/api/desk/auth/passkey/register/options',
        {
          method: 'POST',
          body: JSON.stringify({ rp_id: rpId }),
        }
      );
      const regPayload = await invokeBrowserPasskeyRegistration(
        opts,
        label.trim() || 'Observer Touch ID'
      );
      await deskApiFetch(apiConfig, '/api/desk/auth/passkey/register/verify', {
        method: 'POST',
        body: JSON.stringify(regPayload),
      });
      setLabel('');
      onToast(t('Passkey 绑定成功', 'Passkey registered'));
      await loadPasskeys();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const removePasskey = async (credId: string) => {
    try {
      await deskApiFetch(
        apiConfig,
        `/api/desk/auth/passkey/${encodeURIComponent(credId)}`,
        { method: 'DELETE' }
      );
      onToast(t('已解绑 Passkey', 'Passkey removed'));
      await loadPasskeys();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <div id="modal-passkeys" className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card" style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <h2 className="modal-title">{t('个人 Passkey 通行密钥管理', 'My Passkeys')}</h2>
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
            placeholder={t('设备备注，如 MacBook Touch ID', 'Device label')}
          />
          <button type="button" className="btn btn-primary" disabled={busy} onClick={bindNew}>
            {t('+ 绑定新设备', '+ Register')}
          </button>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('设备备注', 'Label')}</th>
                <th>RP ID</th>
                <th>{t('绑定时间 / 最近使用', 'Created / Last Used')}</th>
                <th>{t('解绑', 'Remove')}</th>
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
                        onClick={() => removePasskey(pk.credential_id)}
                      >
                        {t('解绑', 'Remove')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('尚未绑定 Passkey 设备', 'No Passkeys bound')}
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
