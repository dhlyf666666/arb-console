import React, { useMemo, useState } from 'react';
import {
  invokeBrowserPasskeyLogin,
  isWebAuthnSupported,
  renderOtpAuthQrSvg,
  useI18n,
  type ServerPasskeyLoginOptions,
} from '@arb/web-core';
import { deskApiFetch } from '../api/deskHttpClient';
import type { DeskSession } from '../types/deskDomain';

export interface DeskAuthGateProps {
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onAuthenticated: (session: DeskSession) => void;
}

interface DeskTotpSetupPayload {
  secret_base32: string;
  otpauth_uri: string;
  issuer?: string;
  account_name?: string;
}

interface DeskAuthVerifyResponse {
  ok: boolean;
  totp_required?: boolean;
  totp_verify_required?: boolean;
  totp_setup_required?: boolean;
  setup_required?: boolean;
  challenge_token?: string;
  secret_base32?: string;
  otpauth_uri?: string;
  totp_setup?: DeskTotpSetupPayload;
  session?: DeskSession;
}

/**
 * 物理隔离只读观测台登录门禁（支持账密、Passkey `rp_id` 强绑定，以及首次扫码绑定 `totp_setup_required` / 二次校验 `totp_verify_required` 双因素挑战）。
 */
export function DeskAuthGate({
  apiOrigin,
  onChangeApiOrigin,
  onAuthenticated,
}: DeskAuthGateProps): React.ReactElement {
  const { lang, setLang, t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [totpSetup, setTotpSetup] = useState<DeskTotpSetupPayload | undefined>(undefined);
  const [step, setStep] = useState<'credentials' | 'totp_setup' | 'totp_verify'>('credentials');
  const [originDraft, setOriginDraft] = useState(apiOrigin);
  const [showOrigin, setShowOrigin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const qrSvg = useMemo(
    () => (totpSetup?.otpauth_uri ? renderOtpAuthQrSvg(totpSetup.otpauth_uri) : ''),
    [totpSetup?.otpauth_uri]
  );

  /**
   * 统一处理密码、Passkey 或 TOTP 挑战响应（同时兼容 `totp_setup_required` 首次扫码绑定与 `totp_verify_required` 日常验证）。
   */
  const handleAuthResponse = (res: DeskAuthVerifyResponse) => {
    const resolvedSetup =
      res.totp_setup ||
      (res.secret_base32 && res.otpauth_uri
        ? {
            secret_base32: res.secret_base32,
            otpauth_uri: res.otpauth_uri,
          }
        : undefined);
    if ((res.totp_setup_required || res.setup_required) && res.challenge_token && resolvedSetup) {
      setChallengeToken(res.challenge_token);
      setTotpSetup(resolvedSetup);
      setTotpCode('');
      setStep('totp_setup');
      return;
    }
    if ((res.totp_verify_required || res.totp_required) && res.challenge_token) {
      setChallengeToken(res.challenge_token);
      setTotpSetup(undefined);
      setTotpCode('');
      setStep('totp_verify');
      return;
    }
    if (res.session && (res.session.token || res.session.session_id || res.session.username)) {
      onAuthenticated(res.session);
      return;
    }
    setErrorMsg(t('未返回有效观测会话令牌', 'No valid read-only session returned'));
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await deskApiFetch<DeskAuthVerifyResponse>(
        { apiOrigin, token: null },
        '/api/desk/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            password,
            totp_code: totpCode.trim() || undefined,
          }),
        }
      );
      handleAuthResponse(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTotpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await deskApiFetch<DeskAuthVerifyResponse>(
        { apiOrigin, token: null },
        '/api/desk/auth/totp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            challenge_token: challengeToken,
            totp_code: totpCode.trim(),
          }),
        }
      );
      handleAuthResponse(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setErrorMsg('');
    setBusy(true);
    try {
      const rpId = window.location.hostname || 'localhost';
      const opts = await deskApiFetch<ServerPasskeyLoginOptions>(
        { apiOrigin, token: null },
        '/api/desk/auth/passkey/login/options',
        {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim() || null,
            rp_id: rpId,
          }),
        }
      );
      const assertion = await invokeBrowserPasskeyLogin(opts);
      const res = await deskApiFetch<DeskAuthVerifyResponse>(
        { apiOrigin, token: null },
        '/api/desk/auth/passkey/login/verify',
        {
          method: 'POST',
          body: JSON.stringify(assertion),
        }
      );
      handleAuthResponse(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="desk-auth-gate" className="auth-screen">
      <div className="auth-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <span className="tag tag-positive">Read-Only Isolated Gateway</span>
            <h1 style={{ margin: '8px 0 0', fontSize: 'var(--text-title-2)' }}>
              {t('ArbitrageOS 只读观测台', 'ArbitrageOS Observation Desk')}
            </h1>
          </div>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          >
            {lang === 'zh' ? 'EN' : '中文'}
          </button>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: 'var(--text-footnote)' }}>
          {t(
            '物理只读观测终端：零交易密钥驻留、零发单接口、零参数变更入口。',
            'Physically read-only observer portal: zero trading keys, zero mutation routes.'
          )}
        </p>

        {errorMsg ? (
          <div className="alert-banner tone-neg" role="alert">
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {step === 'credentials' ? (
          <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label htmlFor="desk-username">{t('观察员账号', 'Observer Username')}</label>
              <input
                id="desk-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="viewer"
              />
            </div>

            <div className="field">
              <label htmlFor="desk-password">{t('登录密码', 'Password')}</label>
              <input
                id="desk-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button
              id="btn-desk-login"
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: 44 }}
              disabled={busy}
            >
              {busy ? t('验证中...', 'Signing in...') : t('进入只读观测台', 'Enter Observation Desk')}
            </button>

            {isWebAuthnSupported() ? (
              <button
                id="btn-desk-passkey"
                type="button"
                className="btn btn-tinted"
                style={{ minHeight: 42 }}
                disabled={busy}
                onClick={handlePasskeyLogin}
              >
                {t('使用 Passkey / Touch ID 登录', 'Sign in with Passkey / Touch ID')}
              </button>
            ) : null}
          </form>
        ) : (
          <form onSubmit={handleTotpVerify} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {step === 'totp_setup' && totpSetup ? (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  background: 'var(--bg-2)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                <div style={{ fontSize: 'var(--text-footnote)', fontWeight: 600 }}>
                  {t(
                    '首次登录观测台需绑定 Authenticator 动态验证器（扫码或手动输入密钥）',
                    'Bind Google/Apple Authenticator to enable mandatory MFA'
                  )}
                </div>
                {qrSvg ? (
                  <div
                    id="desk-totp-qr-svg-wrap"
                    style={{ width: 176, height: 176 }}
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                  />
                ) : null}
                <code
                  className="mono"
                  style={{
                    fontSize: 'var(--text-caption-1)',
                    wordBreak: 'break-all',
                    padding: '4px 8px',
                    background: 'var(--bg-1)',
                    borderRadius: 6,
                  }}
                >
                  {totpSetup.secret_base32}
                </code>
              </div>
            ) : null}

            <div className="field">
              <label htmlFor="desk-totp">
                {t('6 位动态验证码 (TOTP)', '6-Digit Authenticator Code')}
              </label>
              <input
                id="desk-totp"
                className="mono"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </div>

            <button
              id="btn-desk-totp-submit"
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: 44 }}
              disabled={busy || totpCode.length !== 6}
            >
              {busy
                ? t('验证中...', 'Verifying...')
                : step === 'totp_setup'
                  ? t('确认绑定并进入观测台', 'Confirm MFA & Enter Desk')
                  : t('验证动态码', 'Verify Code')}
            </button>

            <button
              type="button"
              className="btn btn-xs"
              onClick={() => {
                setStep('credentials');
                setTotpSetup(undefined);
                setTotpCode('');
                setErrorMsg('');
              }}
            >
              {t('返回重新输入账号', 'Back to credentials')}
            </button>
          </form>
        )}

        <div style={{ borderTop: '0.5px solid var(--separator)', paddingTop: 12 }}>
          <button
            type="button"
            className="btn btn-xs"
            onClick={() => {
              setOriginDraft(apiOrigin);
              setShowOrigin((v) => !v);
            }}
          >
            {t('只读观测网关地址配置', 'Desk API Endpoint')}
          </button>

          {showOrigin ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input
                className="nav-search-input mono"
                value={originDraft}
                onChange={(e) => setOriginDraft(e.target.value)}
                placeholder="https://desk-api.arbitrageos.internal"
              />
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => {
                  onChangeApiOrigin(originDraft);
                  setShowOrigin(false);
                }}
              >
                {t('保存', 'Save')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
