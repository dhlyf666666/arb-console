/**
 * 量化特征仓（50 列 Snappy Parquet）与 GBDT 自进化训练门禁单页（`adm-quant`）：
 * 对齐 `GET /api/admin/quant/feature-store`、`POST /api/admin/quant/auto-train` 与短效票据 Parquet 下载接口。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { fmtDateTime, fmtNum, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { validateAdminApiOriginInput } from '../../config/apiOrigin';
import type {
  DashboardStatePayload,
  FeatureStoreStatusView,
} from '../../types/domain';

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
  const [busy, setBusy] = useState(false);

  const loadFeatureStore = useCallback(async () => {
    try {
      const res = await adminApiFetch<{
        ok?: boolean;
        feature_store?: FeatureStoreStatusView;
      } & FeatureStoreStatusView>(apiConfig, '/api/admin/quant/feature-store');
      setFetchedStore(res.feature_store ?? res);
    } catch {
      // 回退至实时状态快照
    }
  }, [apiConfig]);

  useEffect(() => {
    void loadFeatureStore();
  }, [loadFeatureStore]);

  const store = fetchedStore ?? state?.quant_feature_store;
  const ml = store?.ml_auto_train;

  const triggerTrain = async () => {
    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/quant/auto-train', {
        method: 'POST',
        body: JSON.stringify({ action: 'train_now' }),
      });
      onToast(t('已触发 15 分钟隔离带 GBDT 原位重训练与 OOS 门禁评估', 'Purged-embargo GBDT training triggered'));
      onRefresh();
      await loadFeatureStore();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const downloadParquetFile = async (fileName: string) => {
    try {
      const ticketRes = await adminApiFetch<{ ok: boolean; ticket: string }>(
        apiConfig,
        '/api/auth/ws-ticket',
        { method: 'POST', body: '{}' }
      );
      const originCheck = validateAdminApiOriginInput(apiConfig.apiOrigin);
      if (!originCheck.ok) {
        throw new Error(originCheck.error);
      }
      const downloadUrl = `${originCheck.origin}/api/admin/quant/feature-store/download/${encodeURIComponent(
        fileName
      )}?ticket=${encodeURIComponent(ticketRes.ticket)}`;
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = fileName;
      link.rel = 'noopener';
      link.click();
      onToast(t(`已开始下载特征分片 ${fileName}`, `Downloading ${fileName}`));
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section id="view-adm-quant" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">{t('50 列 Parquet 成熟落盘样本数', 'Flushed Parquet Samples')}</span>
          <div className="kpi-value">{store?.matured_rows_flushed_total ?? 0}</div>
          <div className="kpi-sub">
            {t('待对齐窗口: ', 'Pending Horizon: ')}
            {store?.pending_alignment_rows ?? 0} · {store?.parquet_files_count ?? 0}{' '}
            {t('个分片文件', 'files')}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('当前激活 GBDT 模型代数', 'Active GBDT Generation')}</span>
          <div className="kpi-value">Gen #{ml?.active_generation ?? 0}</div>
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
          <h3 className="panel-title">{t('Apache Arrow / Parquet 特征文件与原位训练管控', 'Columnar Parquet Feature Store & In-Process Trainer')}</h3>
          <button type="button" className="btn btn-xs btn-primary" disabled={busy} onClick={triggerTrain}>
            {busy ? t('训练评估中...', 'Training...') : t('立即触发重训练与 OOS 验真', 'Train & Evaluate Now')}
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Parquet 分片文件名', 'File Name')}</th>
                <th>{t('样本行数', 'Rows')}</th>
                <th>{t('文件大小 / 更新时间', 'Size / Modified')}</th>
                <th>{t('下载', 'Download')}</th>
              </tr>
            </thead>
            <tbody>
              {(store?.files ?? []).length > 0 ? (
                (store?.files ?? []).map((f) => (
                  <tr key={f.file_name}>
                    <td className="mono">{f.file_name}</td>
                    <td className="mono">{f.rows_count}</td>
                    <td className="mono">
                      {fmtNum(f.size_bytes / 1024, 1)} KB · {fmtDateTime(f.modified_at_ms)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-xs btn-tinted"
                        onClick={() => downloadParquetFile(f.file_name)}
                      >
                        {t('下载 Parquet', 'Download')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('正在实时采样 50 维盘口微观特征，满批次自动刷写 Snappy Parquet 文件', 'Accumulating live 50-column orderbook features in memory buffer...')}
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
