/**
 * 飞书 / Slack / Telegram 告警配置与全链路运行自检诊断单页（`adm-alerts`）：
 * 从 `GET /api/admin/config` 加载全量 `AlertsConfig` 1:1 对齐保存至 `PUT /api/admin/config/alerts`，并集成 `GET /api/admin/diagnostics`。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, useI18n } from '@arb/web-core';
import { fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { AlertsConfig, DashboardStatePayload } from '../../types/domain';

export default function AlertsWebhookPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [feishuUrl, setFeishuUrl] = useState('');
  const [slackUrl, setSlackUrl] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [notifyRollback, setNotifyRollback] = useState(true);
  const [notifyBreaker, setNotifyBreaker] = useState(true);
  const [notifySkew, setNotifySkew] = useState(true);
  const [notifyKlineTrial, setNotifyKlineTrial] = useState(true);
  const [notifyKlineScreening, setNotifyKlineScreening] = useState(true);
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAlertsAndDiagnostics = useCallback(async () => {
    try {
      const bundle = await fetchAdminConfigBundle(apiConfig);
      if (bundle.config?.alerts) {
        const al = bundle.config.alerts;
        setAlertsEnabled(Boolean(al.enabled));
        setFeishuUrl(al.feishu_webhook_url || '');
        setSlackUrl(al.slack_webhook_url || '');
        setTgToken(al.telegram_bot_token || '');
        setTgChatId(al.telegram_chat_id || '');
        setNotifyRollback(al.notify_on_rollback ?? true);
        setNotifyBreaker(al.notify_on_circuit_breaker ?? true);
        setNotifySkew(al.notify_on_skew ?? true);
        setNotifyKlineTrial(al.notify_on_kline_trial ?? true);
        setNotifyKlineScreening(al.notify_on_kline_screening ?? true);
      }
    } catch {
      // 保留当前表单状态
    }

    try {
      const diagRes = await adminApiFetch<Record<string, unknown>>(
        apiConfig,
        '/api/admin/diagnostics'
      );
      setDiagnostics(diagRes);
    } catch {
      // 诊断读取失败时不阻断告警页
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadAlertsAndDiagnostics();
  }, [loadAlertsAndDiagnostics]);

  const saveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: AlertsConfig = {
        enabled: alertsEnabled,
        feishu_webhook_url: feishuUrl.trim(),
        slack_webhook_url: slackUrl.trim(),
        telegram_bot_token: tgToken.trim(),
        telegram_chat_id: tgChatId.trim(),
        notify_on_rollback: notifyRollback,
        notify_on_circuit_breaker: notifyBreaker,
        notify_on_skew: notifySkew,
        notify_on_kline_trial: notifyKlineTrial,
        notify_on_kline_screening: notifyKlineScreening,
      };
      await adminApiFetch(apiConfig, '/api/admin/config/alerts', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      onToast(t('告警推送通道配置已保存（经 SSRF 防护校验）', 'Alert webhook config saved'));
      onRefresh();
      await loadAlertsAndDiagnostics();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const testWebhook = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/alerts/test', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已发送测试告警消息', 'Test alert dispatched'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const ackAll = async () => {
    try {
      await adminApiFetch(apiConfig, '/api/admin/alerts/ack', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已将全部系统告警标记为已读确认', 'All system alerts acknowledged'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-adm-alerts" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <form className="panel" onSubmit={saveWebhook}>
        <div className="panel-header">
          <h3 className="panel-title">{t('实时风控告警外部飞书 / Slack / Telegram 推送', 'External Alert Channels')}</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-xs" onClick={testWebhook}>
              {t('发送测试推送', 'Send Test')}
            </button>
            <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
              {busy ? t('保存中...', 'Saving...') : t('保存通道配置', 'Save Config')}
            </button>
          </div>
        </div>
        <div className="panel-body form-grid">
          <div className="field">
            <label>{t('飞书机器人 Webhook URL', 'Feishu Bot Webhook URL')}</label>
            <input
              className="mono"
              value={feishuUrl}
              onChange={(e) => setFeishuUrl(e.target.value)}
              placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
            />
          </div>
          <div className="field">
            <label>{t('Slack Incoming Webhook URL', 'Slack Webhook URL')}</label>
            <input
              className="mono"
              value={slackUrl}
              onChange={(e) => setSlackUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/..."
            />
          </div>
          <div className="field">
            <label>Telegram Bot Token</label>
            <input
              type="password"
              value={tgToken}
              onChange={(e) => setTgToken(e.target.value)}
              placeholder="123456:ABC-DEF..."
            />
          </div>
          <div className="field">
            <label>Telegram Chat ID</label>
            <input className="mono" value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} />
          </div>
        </div>
        <div
          className="panel-body"
          style={{ paddingTop: 0, display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--text-footnote)' }}
        >
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={alertsEnabled}
              onChange={(e) => setAlertsEnabled(e.target.checked)}
            />
            {t('启用外部推送', 'Enable Alerts')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={notifyBreaker}
              onChange={(e) => setNotifyBreaker(e.target.checked)}
            />
            {t('熔断告警', 'Notify on Kill-Switch')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={notifyRollback}
              onChange={(e) => setNotifyRollback(e.target.checked)}
            />
            {t('单腿回滚告警', 'Notify on Rollback')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={notifySkew}
              onChange={(e) => setNotifySkew(e.target.checked)}
            />
            {t('库存偏斜告警', 'Notify on Skew')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={notifyKlineTrial}
              onChange={(e) => setNotifyKlineTrial(e.target.checked)}
            />
            {t('K线模拟开平仓与熔断', 'Notify on Kline Paper Trades & Breaker')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={notifyKlineScreening}
              onChange={(e) => setNotifyKlineScreening(e.target.checked)}
            />
            {t('36家族整点初筛摘要', 'Notify on Hourly 36-Family Screening')}
          </label>
        </div>
      </form>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('系统风控与运维告警历史', 'System Alert History')}</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-xs" onClick={() => void loadAlertsAndDiagnostics()}>
              {t('刷新系统自检', 'Run Diagnostics')}
            </button>
            <button type="button" className="btn btn-xs" onClick={ackAll}>
              {t('全部确认已读', 'Acknowledge All')}
            </button>
          </div>
        </div>
        {diagnostics ? (
          <div
            className="panel-body mono muted"
            style={{
              fontSize: 'var(--text-caption-1)',
              borderBottom: '0.5px solid var(--separator)',
            }}
          >
            {t('自检状态: ', 'Diagnostics: ')}
            {String(diagnostics.status ?? 'ok')} · DB:{' '}
            {String(diagnostics.storage_backend ?? state?.storage_backend ?? 'active')}
          </div>
        ) : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Time')}</th>
                <th>{t('级别', 'Severity')}</th>
                <th>{t('告警内容', 'Message')}</th>
                <th>{t('状态', 'Ack')}</th>
              </tr>
            </thead>
            <tbody>
              {(state?.alerts ?? []).length > 0 ? (
                (state?.alerts ?? []).map((a) => (
                  <tr key={a.id}>
                    <td className="mono muted">{fmtDateTime(a.timestamp_ms)}</td>
                    <td>
                      <span
                        className={`tag ${
                          a.severity === 'critical'
                            ? 'tag-negative'
                            : a.severity === 'warning'
                              ? 'tag-warning'
                              : 'tag-cyan'
                        }`}
                      >
                        {a.severity}
                      </span>
                    </td>
                    <td>{a.message}</td>
                    <td>{a.acknowledged ? t('已确认', 'Acked') : t('未确认', 'Unread')}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('系统运行平稳，暂无告警记录', 'No alerts triggered')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
