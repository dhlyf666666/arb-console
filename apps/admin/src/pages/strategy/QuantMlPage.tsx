/**
 * 量化特征仓（50 列 Snappy Parquet）、专职采集舰队（`arb-data-node`）与 OSS 归档管控单页（`adm-quant`）：
 * 1. 全面对齐 `@arb/web-core` Apple HIG 标准语义标签类（`tag` / `tag-positive` / `tag-warning` / `tag-negative`），零孤儿 `.badge-*` 样式。
 * 2. 闭环一次性短效 `?ticket=` Parquet 下载鉴权链路、防连点票据竞争互斥锁与明确错误提示。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, fmtNum, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { validateAdminApiOriginInput } from '../../config/apiOrigin';
import type {
  DashboardStatePayload,
  DataLakeStatusView,
  DiskWatermarkStateView,
  FeatureStoreStatusView,
  LakeArchivedObjectView,
} from '../../types/domain';

function watermarkLabel(
  wm: DiskWatermarkStateView | undefined,
  t: (zh: string, en: string) => string
): { text: string; tagClass: string } {
  if (wm === 'critical_pause_tape') {
    return {
      text: t('≥85% 已熔断暂停录盘口', '≥85% Tape Paused'),
      tagClass: 'tag tag-negative',
    };
  }
  if (wm === 'elevated_evict_verified') {
    return {
      text: t('70% 提前回收已验签分片', '70% Evicting Verified'),
      tagClass: 'tag tag-warning',
    };
  }
  return { text: t('正常 (<70%)', 'Normal (<70%)'), tagClass: 'tag tag-positive' };
}

function fmtSizeMb(bytes: number | undefined): string {
  if (bytes === undefined || bytes === null) return '—';
  if (bytes >= 1024 * 1024) {
    return `${fmtNum(bytes / (1024 * 1024), 2)} MB`;
  }
  return `${fmtNum(bytes / 1024, 1)} KB`;
}

function triggerBrowserDownload(url: string, fileName: string, openInNewTab = false): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  if (openInNewTab) {
    link.target = '_blank';
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function QuantMlPage({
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
  const [fetchedStore, setFetchedStore] = useState<FeatureStoreStatusView | null>(null);
  const [fetchedLake, setFetchedLake] = useState<DataLakeStatusView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const loadFeatureStore = useCallback(async () => {
    try {
      const res = await adminApiFetch<
        {
          ok?: boolean;
          feature_store?: FeatureStoreStatusView;
          data_lake?: DataLakeStatusView;
        } & FeatureStoreStatusView
      >(apiConfig, '/api/admin/quant/feature-store');
      setFetchedStore(res.feature_store ?? res);
      if (res.data_lake) {
        setFetchedLake(res.data_lake);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadFeatureStore();
  }, [loadFeatureStore]);

  const store = fetchedStore ?? state?.quant_feature_store;
  const lake = fetchedLake ?? state?.data_lake;
  const ml = store?.ml_auto_train;
  const wmBadge = watermarkLabel(lake?.watermark_state, t);

  const triggerTrain = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/quant/auto-train', {
        method: 'POST',
        body: JSON.stringify({ action: 'train_now' }),
      });
      onToast(
        t(
          '已派发 15 分钟隔离带 GBDT 重训练与 OOS 门禁评估',
          'Dispatched purged-embargo GBDT training'
        )
      );
      onRefresh();
      await loadFeatureStore();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  /**
   * 申请一次性短效鉴权 Ticket 并拼接 `?ticket=` 查询参数触发 Parquet 分片下载。
   */
  const downloadParquetFile = async (fileName: string) => {
    const cleanName = String(fileName || '').trim();
    if (!cleanName) {
      onToast(t('Parquet 分片文件名为空，无法下载', 'Parquet file name is empty'), true);
      return;
    }
    if (downloadingKey !== null) return;
    setDownloadingKey(cleanName);
    try {
      const originCheck = validateAdminApiOriginInput(apiConfig.apiOrigin);
      if (!originCheck.ok) {
        throw new Error(originCheck.error);
      }
      const ticketRes = await adminApiFetch<{ ok?: boolean; ticket?: string }>(
        apiConfig,
        '/api/auth/ws-ticket',
        { method: 'POST', body: '{}' }
      );
      const ticket = typeof ticketRes?.ticket === 'string' ? ticketRes.ticket.trim() : '';
      if (!ticket) {
        throw new Error(
          t('一次性下载票据签发失败（未返回有效 ticket）', 'Failed to obtain one-time download ticket')
        );
      }
      const downloadUrl = `${
        originCheck.origin
      }/api/admin/quant/feature-store/download/${encodeURIComponent(
        cleanName
      )}?ticket=${encodeURIComponent(ticket)}`;
      triggerBrowserDownload(downloadUrl, cleanName, false);
      onToast(t(`已签发短效票据并开始下载特征分片 ${cleanName}`, `Downloading ${cleanName}`));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDownloadingKey(null);
    }
  };

  const downloadLakeObject = async (obj: LakeArchivedObjectView) => {
    if (downloadingKey !== null) return;
    setDownloadingKey(obj.object_key);
    try {
      const res = await adminApiFetch<{ ok?: boolean; url?: string; expires_in_secs?: number }>(
        apiConfig,
        `/api/admin/quant/lake/presign?key=${encodeURIComponent(obj.object_key)}`
      );
      if (!res?.url) {
        throw new Error(t('OSS 预签名下载链接为空', 'Empty OSS presigned URL'));
      }
      triggerBrowserDownload(res.url, obj.file_name, true);
      onToast(
        t(
          `已签发 ${res.expires_in_secs ?? 60}s OSS 预签名直链下载 ${obj.file_name}`,
          `Issued ${res.expires_in_secs ?? 60}s OSS presigned URL for ${obj.file_name}`
        )
      );
      setDownloadingKey(null);
    } catch (presignErr) {
      setDownloadingKey(null);
      if (obj.dataset === 'feature_store' && obj.file_name) {
        await downloadParquetFile(obj.file_name);
      } else {
        onToast(
          presignErr instanceof Error ? presignErr.message : String(presignErr),
          true
        );
      }
    }
  };

  return (
    <section id="view-adm-quant" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {loadError && !store && !lake ? (
        <div className="alert-banner tone-warn" role="status">
          <span>
            {t('量化特征仓接口读取失败：', 'Feature store fetch warning: ')}
            {loadError}
          </span>
          <button type="button" className="btn btn-xs" onClick={() => void loadFeatureStore()}>
            {t('重试', 'Retry')}
          </button>
        </div>
      ) : null}

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">
            {t('50 列 Parquet 成熟落盘样本数', 'Flushed Parquet Samples')}
          </span>
          <div className="kpi-value">{store?.matured_rows_flushed_total ?? '—'}</div>
          <div className="kpi-sub">
            {t('待对齐窗口: ', 'Pending Horizon: ')}
            {store?.pending_alignment_rows ?? '—'} · {store?.parquet_files_count ?? '—'}{' '}
            {t('个分片文件', 'files')}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">
            {t('当前激活 GBDT 模型代数', 'Active GBDT Generation')}
          </span>
          <div className="kpi-value">
            {ml?.active_generation !== undefined || lake?.active_gbdt_generation !== undefined
              ? `Gen #${Math.max(ml?.active_generation ?? 0, lake?.active_gbdt_generation ?? 0)}`
              : '—'}
          </div>
          <div className="kpi-sub">
            {ml?.gate_passed
              ? t('已通过 OOS 统计门禁', 'OOS Gate Passed')
              : ml?.gate_summary || t('样本积累或门禁待验真', 'Awaiting OOS gate')}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('样本外 (OOS) 信号方向胜率', 'OOS Win Rate')}</span>
          <div className="kpi-value pos">
            {ml?.last_oos_win_rate_pct != null ? `${fmtNum(ml.last_oos_win_rate_pct, 2)}%` : '—'}
          </div>
          <div className="kpi-sub">
            OOS IC: {ml?.last_oos_ic != null ? fmtNum(ml.last_oos_ic, 4) : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('样本外扣费平均净收益', 'OOS Net Post-Fee Edge')}</span>
          <div className="kpi-value">
            {ml?.last_oos_avg_net_bps != null ? `${fmtNum(ml.last_oos_avg_net_bps, 2)} bps` : '—'}
          </div>
          <div className="kpi-sub">
            {t('最近训练: ', 'Last Train: ')}
            {fmtDateTime(ml?.last_train_at_ms)}
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3 className="panel-title">
              {t(
                'OSS 统一数据湖与专职采集舰队 (arb-data-node)',
                'OSS Data Lake & Dedicated Ingestion Nodes'
              )}
            </h3>
            <span className={wmBadge.tagClass}>{wmBadge.text}</span>
          </div>
          <span className="mono muted" style={{ fontSize: 12 }}>
            {lake?.oss_enabled
              ? lake.oss_bucket_masked || 'OSS Enabled'
              : t('OSS 未启用（本地缓冲模式）', 'OSS Disabled (Local Spool)')}
            {' · '}
            {t('97 列 Top-20 + ±10~100bps 剖面', '97-col Top-20 + ±10~100bps')}
            {' · '}
            {t('在线节点 ', 'Online ')}
            {lake?.online_data_nodes ?? '—'}
            {' · '}
            {t('已归档 ', 'Archived ')}
            {lake?.total_uploaded_objects ?? '—'} ({fmtSizeMb(lake?.total_uploaded_bytes)})
            {' · '}
            {t('待传 ', 'Spool ')}
            {fmtSizeMb(lake?.total_spool_pending_bytes)}
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('采集节点 / 地域', 'Node / Region')}</th>
                <th>{t('主采租约 (Epoch / 交易所)', 'Lease (Epoch / Venues)')}</th>
                <th>{t('已录盘口 / 丢帧', 'Recorded / Dropped')}</th>
                <th>{t('已验签上传 / 磁盘水位', 'Verified Uploads / Disk')}</th>
              </tr>
            </thead>
            <tbody>
              {(lake?.data_nodes ?? []).length > 0 ? (
                (lake?.data_nodes ?? []).map((node) => {
                  const nw = watermarkLabel(node.watermark_state, t);
                  return (
                    <tr key={node.node_id}>
                      <td className="mono">
                        {node.node_id} · {node.region} ({node.status})
                      </td>
                      <td className="mono">
                        #{node.lease_epoch} ·{' '}
                        {node.assigned_exchanges.length > 0
                          ? node.assigned_exchanges.join(', ')
                          : t('热备待命', 'Standby')}
                      </td>
                      <td className="mono">
                        {node.recorded_book_frames_total} / {node.dropped_tape_frames_total}
                      </td>
                      <td className="mono">
                        {node.crc64_verified_total} ({fmtSizeMb(node.uploaded_bytes_total)}) ·{' '}
                        {fmtNum(node.disk_used_pct, 1)}%{' '}
                        <span className={nw.tagClass}>{nw.text}</span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t(
                      '暂无在线 arb-data-node 采集节点；执行节点 (arb-worker) 已物理剥离 Parquet 写盘与 OSS 权限。',
                      'No online arb-data-node registered; execution workers remain disk-free and OSS-isolated.'
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">
            {t(
              'OSS 已验签归档对象与短效票据安全下载',
              'Verified OSS Lake Objects & Ticketed Parquet Downloads'
            )}
          </h3>
          <button
            type="button"
            className="btn btn-xs btn-primary"
            disabled={busy}
            onClick={triggerTrain}
          >
            {busy
              ? t('训练评估中...', 'Training...')
              : t('触发重训练与 OOS 验真', 'Train & Evaluate Now')}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('数据集 / 文件名', 'Dataset / File Name')}</th>
                <th>{t('行数 / 校验', 'Rows / Verification')}</th>
                <th>{t('大小 / 时间', 'Size / Created')}</th>
                <th>{t('操作', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {(lake?.recent_objects ?? []).length > 0 ? (
                (lake?.recent_objects ?? []).map((obj) => (
                  <tr key={obj.object_key}>
                    <td className="mono">
                      <span className="tag tag-cyan">{obj.dataset}</span> {obj.file_name}
                    </td>
                    <td className="mono">
                      {obj.rows_count} ·{' '}
                      <span className={obj.verified_on_oss ? 'tag tag-positive' : 'tag tag-warning'}>
                        {obj.verified_on_oss ? 'CRC64 OK' : t('待验签', 'Pending')}
                      </span>
                    </td>
                    <td className="mono">
                      {fmtSizeMb(obj.size_bytes)} · {fmtDateTime(obj.created_at_ms)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-xs btn-tinted"
                        disabled={downloadingKey !== null}
                        onClick={() => downloadLakeObject(obj)}
                      >
                        {downloadingKey === obj.object_key
                          ? t('签发票据...', 'Issuing...')
                          : t('下载预签名直链', 'Download URL')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (store?.files ?? []).length > 0 ? (
                (store?.files ?? []).map((f) => (
                  <tr key={f.file_name}>
                    <td className="mono">{f.file_name}</td>
                    <td className="mono">{f.rows_count}</td>
                    <td className="mono">
                      {fmtSizeMb(f.size_bytes)} · {fmtDateTime(f.modified_at_ms)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-xs btn-tinted"
                        disabled={downloadingKey !== null}
                        onClick={() => downloadParquetFile(f.file_name)}
                      >
                        {downloadingKey === f.file_name
                          ? t('签发票据...', 'Issuing...')
                          : t('下载 Parquet', 'Download')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t(
                      '正在实时采样 50 维盘口微观特征与 L2 深度，满批次自动原子封片并验签上传 OSS。',
                      'Accumulating live 50-column features and L2 tape prior to atomic OSS upload...'
                    )}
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
