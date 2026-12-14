/**
 * TOML 配置快照导入/回滚、网关/全局策略更新、历史表导入与防篡改操作审计日志单页（`adm-config`）：
 * 严格对齐 `POST /api/admin/config/import-toml` `{ toml }`、`GET /api/admin/config/versions`、
 * `POST /api/admin/config/rollback/:version`、`POST /api/admin/config/reset`、`PUT /api/admin/config/exchanges`、
 * `PUT /api/admin/config/strategies`、`GET /api/admin/audit-logs` 与 `POST /api/admin/system/import-legacy-db`。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { fmtDateTime, useI18n } from '@arb/web-core';
import { buildUpdateExchangesPayload, fetchAdminConfigBundle } from '../../api/configApi';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { AuditLogEntry, StrategiesConfig, SystemConfig } from '../../types/domain';

interface ConfigVersionItem {
  version: number;
  updated_at_ms?: number;
  created_at_ms?: number;
  comment?: string;
  summary?: string;
}

export default function ConfigAuditPage({
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();
  const [versions, setVersions] = useState<ConfigVersionItem[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [sysConfig, setSysConfig] = useState<SystemConfig | null>(null);
  const [tomlDraft, setTomlDraft] = useState('');
  const [trackedSymbolsDraft, setTrackedSymbolsDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const tomlEditedByUserRef = useRef(false);

  const loadAll = useCallback(async () => {
    try {
      const [vRes, aRes, bundle] = await Promise.all([
        adminApiFetch<{ versions: ConfigVersionItem[] }>(apiConfig, '/api/admin/config/versions'),
        adminApiFetch<{ logs?: AuditLogEntry[]; entries?: AuditLogEntry[] }>(
          apiConfig,
          '/api/admin/audit-logs'
        ),
        fetchAdminConfigBundle(apiConfig),
      ]);
      setVersions(vRes.versions || []);
      setLogs(aRes.logs || aRes.entries || []);
      if (bundle.config) {
        setSysConfig(bundle.config);
        setTrackedSymbolsDraft((bundle.config.symbols ?? []).join(', '));
      }
      if (bundle.tomlRaw && !tomlEditedByUserRef.current) {
        setTomlDraft(bundle.tomlRaw);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const rollbackTo = async (ver: number) => {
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
    if (!sysConfig) return;
    const symbols = trackedSymbolsDraft
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.includes('/'));
    if (symbols.length === 0) {
      onToast(t('全局跟踪币对列表不能为空（须为 BASE/QUOTE 格式）', 'Tracked symbols must contain at least one BASE/QUOTE pair'), true);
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
    if (!sysConfig?.strategies) return;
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
    if (!sysConfig?.exchanges) return;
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
    const ok = await onRequestConfirm({
      title: t('确认恢复默认系统配置', 'Reset System Config to Defaults'),
      message: t('将创建新的默认配置版本（历史快照仍可回滚）。是否继续？', 'Create a clean default config snapshot (prior versions remain rollbackable)?'),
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

  const importLegacyTables = async () => {
    setBusy(true);
    try {
      const res = await adminApiFetch<{ message?: string }>(
        apiConfig,
        '/api/admin/system/import-legacy-db',
        { method: 'POST', body: '{}' }
      );
      onToast(res.message || t('PostgreSQL 历史表数据对账导入完成', 'Legacy PostgreSQL tables imported'));
      onRefresh();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="view-adm-config" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <form className="panel" onSubmit={handleImportToml}>
        <div className="panel-header">
          <h3 className="panel-title">{t('TOML 配置快照热导入与基线管理', 'TOML Configuration Snapshot Import & Baseline')}</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-xs" disabled={busy} onClick={handleSaveStrategiesConfig}>
              {t('同步策略引擎基线', 'Sync Strategies Config')}
            </button>
            <button type="button" className="btn btn-xs" disabled={busy} onClick={handleSaveExchangesConfig}>
              {t('同步六所网关基线', 'Sync Exchanges Config')}
            </button>
            <button type="button" className="btn btn-xs btn-danger" disabled={busy} onClick={handleFactoryResetConfig}>
              {t('恢复默认配置', 'Reset Config')}
            </button>
            <button id="btn-import-toml" type="submit" className="btn btn-xs btn-primary" disabled={busy}>
              {t('导入并应用 TOML', 'Import TOML')}
            </button>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label htmlFor="toml-import-textarea">{t('TOML 配置内容', 'TOML Configuration Payload')}</label>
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
                  value={trackedSymbolsDraft}
                  onChange={(e) => setTrackedSymbolsDraft(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn-xs btn-tinted"
                disabled={busy}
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
          <h3 className="panel-title">{t('RCU 配置快照版本与一键回滚', 'RCU Config Snapshot Versions & Rollback')}</h3>
          <button type="button" className="btn btn-xs btn-tinted" disabled={busy} onClick={importLegacyTables}>
            {t('从 PostgreSQL 旧版表导入存量数据', 'Import Legacy PostgreSQL Tables')}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('版本号', 'Version')}</th>
                <th>{t('保存时间', 'Saved At')}</th>
                <th>{t('变更备注', 'Note')}</th>
                <th>{t('回滚', 'Rollback')}</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.version}>
                  <td className="mono">
                    <strong>v{v.version}</strong>
                  </td>
                  <td className="mono muted">{fmtDateTime(v.updated_at_ms ?? v.created_at_ms)}</td>
                  <td>{v.comment || v.summary || 'Snapshot'}</td>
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
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('企业安全与交易管控操作审计日志', 'Enterprise Security & Control Audit Trail')}</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('时间', 'Timestamp')}</th>
                <th>{t('操作人 / 角色', 'Actor / Role')}</th>
                <th>{t('动作类型', 'Action')}</th>
                <th>{t('审计详情', 'Detail')}</th>
              </tr>
            </thead>
            <tbody>
              {logs.slice(0, 60).map((lg) => (
                <tr key={String(lg.seq_id ?? lg.id ?? `${lg.timestamp_ms}-${lg.actor}-${lg.action}`)}>
                  <td className="mono muted">{fmtDateTime(lg.timestamp_ms)}</td>
                  <td>
                    <strong className="mono">{lg.actor}</strong> ({lg.role})
                  </td>
                  <td>
                    <span className="tag mono">{lg.action}</span>
                  </td>
                  <td>{lg.detail || lg.target || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
