import React, { useMemo, useState } from 'react';
import {
  invokeBrowserPasskeyLogin,
  isWebAuthnSupported,
  useI18n,
  type ServerPasskeyLoginOptions,
} from '@arb/web-core';
import { adminApiFetch } from '../api/httpClient';
import type { AdminUserSession, RolePermissionsView } from '../types/domain';
import { renderOtpAuthQrSvg } from '../utils/totpQrSvg';

export interface AuthGateProps {
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onAuthenticated: (
    session: AdminUserSession,
    permissions: RolePermissionsView | null
  ) => void;
}

interface LoginResponsePayload {
  ok: boolean;
  totp_required?: boolean;
  totp_verify_required?: boolean;
  totp_setup_required?: boolean;
  setup_required?: boolean;
  challenge_token?: string;
  secret_base32?: string;
  otpauth_uri?: string;
  totp_setup?: {
    secret_base32: string;
    otpauth_uri: string;
    issuer?: string;
    account_name?: string;
  };
  session?: AdminUserSession;
  permissions?: RolePermissionsView;
}

/**
 * 管控端零信任登录门禁（支持账密 + RFC 6238 TOTP 动态验证码及 WebAuthn Passkey -> TOTP 二步挑战升级）。
 */
export function AuthGate({
  apiOrigin,
  onChangeApiOrigin,
  onAuthenticated,
}: AuthGateProps): React.ReactElement {
  const { lang, setLang, t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [step, setStep] = useState<'credentials' | 'totp_challenge' | 'totp_setup'>('credentials');
  const [challengeToken, setChallengeToken] = useState('');
  const [totpSetup, setTotpSetup] = useState<LoginResponsePayload['totp_setup']>(undefined);
  const [originInput, setOriginInput] = useState(apiOrigin);
  const [showOriginConfig, setShowOriginConfig] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const qrSvg = useMemo(
    () => (totpSetup?.otpauth_uri ? renderOtpAuthQrSvg(totpSetup.otpauth_uri) : ''),
    [totpSetup?.otpauth_uri]
  );

  /**
   * 统一处理密码或 Passkey 第一阶段校验返回（支持无缝跳转 TOTP 首次绑定或二次动态码校验）。
   */
  const applyPrimaryAuthResult = (res: LoginResponsePayload): void => {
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
      setTotpCode('');
      setStep('totp_challenge');
      return;
    }
    if (res.session && (res.session.token || res.session.session_id || res.session.username)) {
      onAuthenticated(res.session, res.permissions ?? null);
      return;
    }
    setErrorMsg(t('登录响应缺少有效会话令牌', 'Authentication response missing session token'));
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await adminApiFetch<LoginResponsePayload>(
        { apiOrigin, token: null },
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            password,
            portal: 'admin',
            totp_code: totpCode.trim() || undefined,
          }),
        }
      );
      applyPrimaryAuthResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const res = await adminApiFetch<LoginResponsePayload>(
        { apiOrigin, token: null },
        '/api/auth/totp/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            challenge_token: challengeToken,
            totp_code: totpCode.trim(),
          }),
        }
      );
      if (res.session && (res.session.token || res.session.session_id || res.session.username)) {
        onAuthenticated(res.session, res.permissions ?? null);
      } else {
        setErrorMsg(t('TOTP 验证未返回有效会话', 'TOTP verification returned no session'));
      }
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
      const opts = await adminApiFetch<ServerPasskeyLoginOptions>(
        { apiOrigin, token: null },
        '/api/auth/passkey/login/options',
        {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim() || null,
            rp_id: rpId,
          }),
        }
      );
      const assertion = await invokeBrowserPasskeyLogin(opts);
      const verifyRes = await adminApiFetch<LoginResponsePayload>(
        { apiOrigin, token: null },
        '/api/auth/passkey/login/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            ...assertion,
            portal: 'admin',
          }),
        }
      );
      applyPrimaryAuthResult(verifyRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="auth-gate" className="auth-screen">
      <div className="auth-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <span className="tag tag-cyan">ArbitrageOS Control Plane</span>
            <h1 style={{ margin: '8px 0 0', fontSize: 'var(--text-title-2)' }}>
              {t('企业交易管控中心', 'Enterprise Admin Console')}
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
            '零信任双因素鉴权（PBKDF2 + RFC 6238 TOTP / FIDO2 Passkey）',
            'Zero-trust MFA authentication (PBKDF2 + RFC 6238 TOTP / FIDO2 Passkey)'
          )}
        </p>

        {errorMsg ? (
          <div className="alert-banner tone-neg" role="alert">
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {step === 'credentials' ? (
          <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label htmlFor="login-username">{t('管理员账号', 'Operator Username')}</label>
              <input
                id="login-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
              />
            </div>

            <div className="field">
              <label htmlFor="login-password">{t('登录密码', 'Password')}</label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button
              id="btn-login-submit"
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: 44 }}
              disabled={busy}
            >
              {busy ? t('正在验证...', 'Authenticating...') : t('安全登录', 'Sign In')}
            </button>

            {isWebAuthnSupported() ? (
              <button
                id="btn-passkey-login"
                type="button"
                className="btn btn-tinted"
                style={{ minHeight: 42 }}
                disabled={busy}
                onClick={handlePasskeyLogin}
              >
                {t('使用 Passkey / Touch ID 通行密钥登录', 'Sign in with Passkey / Touch ID')}
              </button>
            ) : null}
          </form>
        ) : (
          <form onSubmit={handleTotpSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                    '首次登录需绑定 Authenticator 动态验证器（扫码或手动输入密钥）',
                    'Bind Google/Apple Authenticator to enable mandatory MFA'
                  )}
                </div>
                {qrSvg ? (
                  <div
                    id="totp-qr-svg-wrap"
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
              <label htmlFor="login-totp">
                {t('6 位动态验证码 (TOTP)', '6-Digit Authenticator Code')}
              </label>
              <input
                id="login-totp"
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
              type="submit"
              className="btn btn-primary"
              style={{ minHeight: 44 }}
              disabled={busy || totpCode.length !== 6}
            >
              {busy
                ? t('验证中...', 'Verifying...')
                : step === 'totp_setup'
                  ? t('确认绑定并进入管控中心', 'Confirm MFA & Enter Console')
                  : t('验证动态码', 'Verify Code')}
            </button>

            <button
              type="button"
              className="btn btn-xs"
              onClick={() => {
                setStep('credentials');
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
              setOriginInput(apiOrigin);
              setShowOriginConfig((v) => !v);
            }}
          >
            {t('管控面网关连接配置', 'Control-Plane Endpoint')}
          </button>

          {showOriginConfig ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input
                className="nav-search-input mono"
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                placeholder="https://control.arbitrageos.internal"
              />
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => {
                  onChangeApiOrigin(originInput);
                  setShowOriginConfig(false);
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
