/**
 * 策略运行状态结构化横幅组件（管理端与观测台共用）：
 * 明确分栏展示「当前状态」「触发原因」与「解决办法」，避免将部署阶段与运行开关混作一句话。
 */

import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { StrategyStatusPresentation } from '../utils/reconciliationMath';

export interface StrategyStatusBannerProps {
  id?: string;
  status: StrategyStatusPresentation;
  metaText: string;
}

/** 渲染单策略当前执行状态、触发原因与可执行解决办法。 */
export function StrategyStatusBanner({
  id,
  status,
  metaText,
}: StrategyStatusBannerProps): React.ReactElement {
  const { t } = useI18n();
  return (
    <div
      id={id}
      className={`alert-banner strategy-status-banner tone-${status.tone}`}
      role="status"
    >
      <div className="strategy-status-banner-head">
        <div className="strategy-status-banner-title">
          <strong>{status.label}</strong>
          {status.globalRestrictions ? (
            <span className="tag tag-warning">{status.globalRestrictions}</span>
          ) : null}
        </div>
        <span className="mono strategy-status-banner-meta">{metaText}</span>
      </div>
      <div className="strategy-status-banner-body">
        <div>
          <span className="strategy-status-banner-key">{t('当前原因：', 'Cause: ')}</span>
          <span>{status.reason}</span>
        </div>
        {status.resolution ? (
          <div>
            <span className="strategy-status-banner-key">{t('解决办法：', 'How to Resolve: ')}</span>
            <span>{status.resolution}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
