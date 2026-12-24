/**
 * TOML 配置快照导入/回滚、网关/全局策略更新与防篡改操作审计日志单页（`adm-system`）：
 * 严格对齐 `POST /api/admin/config/import-toml` `{ toml }`、`GET /api/admin/config/versions`、
 * `POST /api/admin/config/rollback/:version`、`POST /api/admin/config/reset`、`PUT /api/admin/config/exchanges`、
 * `PUT /api/admin/config/strategies` 与 `GET /api/admin/audit-logs`。
 * 已彻底移除废弃的 404 旧版表导入入口；绑定 `usePageTab` 支持直达 `versions`（配置快照）与 `audit`（审计日志）子标签。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtDateTime, useI18n, usePageTab } from '@arb/web-core';
import { buildUpdateExchangesPayload, fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type {
  AuditLogEntry,
  DashboardStatePayload,
  StrategiesConfig,
  SystemConfig,
} from '../../types/domain';

/**
 * 严格对齐后端 `ConfigVersionRecord` 权威 JSON 字段（零历史兼容别名）。
 */
interface ConfigVersionItem {
  version: number;
  timestamp_ms: number;
  actor: string;
  note: string;
  toml_snapshot?: string;
}

export default function ConfigAuditPage({
  state = null,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
}: {
  state?: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const [versions, setVersions] = useState<ConfigVersionItem[]>([]);
  const [httpLogs, setHttpLogs] = useState<AuditLogEntry[]>([]);
  const [sysConfig, setSysConfig] = useState<SystemConfig | null>(null);
  const [tomlDraft, setTomlDraft] = useState('');
  const [trackedSymbolsDraft, setTrackedSymbolsDraft] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tomlEditedByUserRef = useRef(false);

  /**
   * 将 HTTP 拉取的审计日志与实时 WS 推送的 `state?.audit_logs` 按 `id` 去重合并，
   * 并按 `timestamp_ms` 严格倒序展示最新管控操作。
   */
  const logs = useMemo(() => {
    const mergedById = new Map<string, AuditLogEntry>();
    for (const item of httpLogs) {
      if (item?.id) {
        mergedById.set(item.id, item);
      }
    }
    for (const item of state?.audit_logs ?? []) {
      if (item?.id) {
        mergedById.set(item.id, item);
      }
    }
    return Array.from(mergedById.values()).sort((a, b) => {
      const diff = b.timestamp_ms - a.timestamp_ms;
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
  }, [httpLogs, state?.audit_logs]);

  const tabs = [
    ['versions', `${t('配置快照', 'Snapshots')} (${versions.length})`],
    ['audit', `${t('审计日志', 'Audit Log')} (${logs.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  const loadAll = useCallback(async () => {
    try {
      const [vRes, aRes, bundle] = await Promise.all([
        adminApiFetch<{ versions: ConfigVersionItem[] }>(apiConfig, '/api/admin/config/versions'),
        adminApiFetch<{
          logs?: AuditLogEntry[];
          entries?: AuditLogEntry[];
          audit_logs?: AuditLogEntry[];
        }>(apiConfig, '/api/admin/audit-logs'),
        fetchAdminConfigBundle(apiConfig),
      ]);
      setVersions(vRes.versions || []);
      setHttpLogs(aRes.logs ?? aRes.entries ?? aRes.audit_logs ?? []);
      if (bundle.config) {
        setSysConfig(bundle.config);
        setTrackedSymbolsDraft((bundle.config.symbols ?? []).join(', '));
      } else {
        setSysConfig(null);
      }
      if (bundle.tomlRaw && !tomlEditedByUserRef.current) {
        setTomlDraft(bundle.tomlRaw);
      }
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
      onToast(msg, true);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const rollbackTo = async (ver: number) => {
    if (busy) return;
    const ok = await onRequestConfirm({
      title: t(`确认原子回滚至配置版本 v${ver}`, `Rollback to Config Snapshot v${ver}`),
      message: t(
        `将立即以历史快照 v${ver} 替换当前运行时系统配置。确定回滚吗？`,
        `Atomically revert live system configuration to snapshot v${ver}?`
      ),
      confirmLabel: t('确认回滚', 'Rollback'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/config/rollback/${encodeURIComponent(String(ver))}`,
        { method: 'POST', body: '{}' }
      );
      onToast(t(`已原子回滚至配置版本 v${ver}`, `Rolled back to config v${ver}`));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleImportToml = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!tomlDraft.trim()) {
      onToast(t('请粘贴有效的 TOML 配置文本', 'Please paste valid TOML configuration'), true);
      return;
    }
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/config/import-toml', {
        method: 'POST',
        body: JSON.stringify({ toml: tomlDraft }),
      });
      onToast(t('TOML 配置快照已校验并热加载生效', 'TOML configuration imported & applied'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTrackedSymbols = async () => {
    if (busy || !sysConfig || loadError !== null) return;
    const symbols = trackedSymbolsDraft
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.includes('/'));
    if (symbols.length === 0) {
      onToast(
        t(
          '全局跟踪币对列表不能为空（须为 BASE/QUOTE 格式）',
          'Tracked symbols must contain at least one BASE/QUOTE pair'
        ),
        true
      );
      return;
    }
    setBusy(true);
    try {
      const payload = buildUpdateExchangesPayload(sysConfig, { symbols });
      await adminApiFetch(apiConfig, '/api/admin/config/exchanges', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      tomlEditedByUserRef.current = false;
      onToast(t('全局跟踪币池已通过网关配置热更新', 'Global tracked symbols updated'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStrategiesConfig = async () => {
    if (busy || !sysConfig?.strategies || loadError !== null) return;
    setBusy(true);
    try {
      const payload: StrategiesConfig = {
        spatial: sysConfig.strategies.spatial,
        funding: sysConfig.strategies.funding,
        triangular: sysConfig.strategies.triangular,
        dislocation: sysConfig.strategies.dislocation,
      };
      await adminApiFetch(apiConfig, '/api/admin/config/strategies', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      tomlEditedByUserRef.current = false;
      onToast(t('全局策略引擎参数已持久化热更新', 'Strategy engine parameters saved'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveExchangesConfig = async () => {
    if (busy || !sysConfig?.exchanges || loadError !== null) return;
    setBusy(true);
    try {
      const payload = buildUpdateExchangesPayload(sysConfig, {});
      await adminApiFetch(apiConfig, '/api/admin/config/exchanges', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      tomlEditedByUserRef.current = false;
      onToast(t('六所基础网关配置已同步持久化', 'Exchanges gateway config saved'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const handleFactoryResetConfig = async () => {
    if (busy) return;
    const ok = await onRequestConfirm({
      title: t('确认恢复默认系统配置', 'Reset System Config to Defaults'),
      message: t(
        '将创建新的默认配置版本（历史快照仍可回滚）。是否继续？',
        'Create a clean default config snapshot (prior versions remain rollbackable)?'
      ),
      confirmLabel: t('确认重置配置', 'Reset Config'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/config/reset', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('系统配置已重置为出厂安全基线', 'System config reset to baseline defaults'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const baselineSyncLocked = busy || sysConfig === null || loadError !== null;

  return (
    <section id="view-adm-config" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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

      {loadError ? (
        <div className="alert-banner tone-neg" role="alert">
          <span>
            <strong>
              {t('配置与审计数据拉取异常（已锁定基线覆写按钮）：', 'Config & Audit Fetch Error: ')}
            </strong>
            {loadError}
          </span>
          <button type="button" className="btn btn-xs" onClick={() => void loadAll()}>
            {t('重试加载', 'Retry')}
          </button>
        </div>
      ) : null}

      {tab === 'versions' ? (
        <>
          <form className="panel" onSubmit={handleImportToml}>
            <div className="panel-header">
              <h3 className="panel-title">
                {t('TOML 配置快照热导入与基线管理', 'TOML Configuration Snapshot Import & Baseline')}
              </h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={baselineSyncLocked}
                  onClick={handleSaveStrategiesConfig}
                >
                  {t('同步策略引擎基线', 'Sync Strategies Config')}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={baselineSyncLocked}
                  onClick={handleSaveExchangesConfig}
                >
                  {t('同步六所网关基线', 'Sync Exchanges Config')}
                </button>
                <button
                  type="button"
                  className="btn btn-xs btn-danger"
                  disabled={busy}
                  onClick={handleFactoryResetConfig}
                >
                  {t('恢复默认配置', 'Reset Config')}
                </button>
                <button
                  id="btn-import-toml"
                  type="submit"
                  className="btn btn-xs btn-primary"
                  disabled={busy}
                >
                  {t('导入并应用 TOML', 'Import TOML')}
                </button>
              </div>
            </div>
            <div
              className="panel-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="field">
                <label htmlFor="toml-import-textarea">
                  {t('TOML 配置内容', 'TOML Configuration Payload')}
                </label>
                <textarea
                  id="toml-import-textarea"
                  className="mono"
                  rows={5}
                  value={tomlDraft}
                  onChange={(e) => {
                    tomlEditedByUserRef.current = true;
                    setTomlDraft(e.target.value);
                  }}
                  placeholder={'execution_mode = "paper"\nfeed_mode = "hybrid_auto"'}
                />
              </div>

              {sysConfig ? (
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <div className="field" style={{ flex: 1, minWidth: 260 }}>
                    <label>{t('全局行情跟踪币对池（逗号分隔）', 'Global Tracked Symbols')}</label>
                    <input
                      className="mono"
                      disabled={baselineSyncLocked}
                      value={trackedSymbolsDraft}
                      onChange={(e) => setTrackedSymbolsDraft(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-tinted"
                    disabled={baselineSyncLocked}
                    onClick={handleSaveTrackedSymbols}
                  >
                    {t('更新全局币池', 'Save Tracked Pairs')}
                  </button>
                </div>
              ) : null}
            </div>
          </form>

          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {t('RCU 配置快照版本与一键回滚', 'RCU Config Snapshot Versions & Rollback')}
              </h3>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('版本号', 'Version')}</th>
                    <th>{t('保存时间', 'Saved At')}</th>
                    <th>{t('变更备注 / 操作人', 'Note / Actor')}</th>
                    <th>{t('回滚', 'Rollback')}</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.length > 0 ? (
                    versions.map((v) => (
                      <tr key={v.version}>
                        <td className="mono">
                          <strong>v{v.version}</strong>
                        </td>
                        <td className="mono muted">{fmtDateTime(v.timestamp_ms)}</td>
                        <td>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span>{v.note || '—'}</span>
                            {v.actor ? <span className="tag mono">{v.actor}</span> : null}
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={busy}
                            onClick={() => rollbackTo(v.version)}
                          >
                            {t('回滚至此版本', 'Rollback')}
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="muted">
                        {t('暂无配置历史快照版本', 'No configuration snapshot versions')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {tab === 'audit' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              {t('企业安全与交易管控操作审计日志', 'Enterprise Security & Control Audit Trail')}
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('时间', 'Timestamp')}</th>
                  <th>{t('操作人', 'Actor')}</th>
                  <th>{t('分类 / 动作', 'Category / Action')}</th>
                  <th>{t('配置版本', 'Version')}</th>
                  <th>{t('审计详情', 'Summary')}</th>
                </tr>
              </thead>
              <tbody>
                {logs.length > 0 ? (
                  logs.slice(0, 100).map((lg) => (
                    <tr key={lg.id}>
                      <td className="mono muted">{fmtDateTime(lg.timestamp_ms)}</td>
                      <td>
                        <strong className="mono">{lg.actor}</strong>
                      </td>
                      <td>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="tag tag-cyan mono">{lg.category}</span>
                          <span className="tag mono">{lg.action}</span>
                        </div>
                      </td>
                      <td className="mono muted">v{lg.config_version}</td>
                      <td>{lg.summary || '—'}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('暂无审计日志记录', 'No audit trail entries')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
