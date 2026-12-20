/**
 * 观测台量化特征仓、OSS 数据湖健康态与 GBDT 样本外评估指标只读单页（`desk-quant`）：
 * 仅消费脱敏只读快照（`quant_feature_store` + `data_lake`），零管理接口、零 Bucket 内网地址。
 */

import React from 'react';
import { fmtNum, useI18n } from '@arb/web-core';
import type { DeskStatePayload } from '../../types/deskDomain';

export default function QuantPage({
  state,
}: {
  state: DeskStatePayload | null;
}): React.ReactElement {
  const { t } = useI18n();
  const store = state?.quant_feature_store;
  const lake = state?.data_lake;
  const ml = store?.ml_auto_train;
  const watermarkText =
    lake?.watermark_state === 'critical_pause_tape'
      ? t('≥85% 保护暂停', '≥85% Paused')
      : lake?.watermark_state === 'elevated_evict_verified'
        ? t('70% 回收已验签', '70% Evicting')
        : t('正常 (<70%)', 'Normal (<70%)');

  return (
    <section id="view-desk-quant" className="kpi-grid">
      <div className="kpi-card">
        <span className="kpi-label">{t('50 维特征库已落盘样本数', 'Parquet Samples')}</span>
        <div className="kpi-value">{store?.matured_rows_flushed_total ?? 0}</div>
        <div className="kpi-sub">
          {t('待对齐窗口: ', 'Pending: ')}
          {store?.pending_alignment_rows ?? 0}
        </div>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">{t('GBDT 在线模型代数', 'GBDT Generation')}</span>
        <div className="kpi-value">
          Gen #{Math.max(ml?.active_generation ?? 0, lake?.active_gbdt_generation ?? 0)}
        </div>
        <div className="kpi-sub">
          {ml?.gate_passed ? t('OOS 门禁已通过', 'OOS Gate Passed') : t('待验真', 'Pending Gate')}
        </div>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">{t('样本外 (OOS) 方向胜率', 'OOS Win Rate')}</span>
        <div className="kpi-value pos">
          {ml?.last_oos_win_rate_pct != null ? `${fmtNum(ml.last_oos_win_rate_pct, 2)}%` : '—'}
        </div>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">{t('样本外扣费期望净利', 'OOS Net Return')}</span>
        <div className="kpi-value">
          {ml?.last_oos_avg_net_bps != null ? `${fmtNum(ml.last_oos_avg_net_bps, 2)} bps` : '—'}
        </div>
      </div>
      <div className="kpi-card">
        <span className="kpi-label">{t('OSS 数据湖归档健康态', 'OSS Data Lake Health')}</span>
        <div className="kpi-value">{lake?.total_uploaded_objects ?? 0}</div>
        <div className="kpi-sub">
          {t('采集节点 ', 'Nodes ')}
          {lake?.online_data_nodes ?? 0}
          {' · '}
          {t('水位: ', 'Disk: ')}
          {watermarkText}
        </div>
      </div>
    </section>
  );
}
