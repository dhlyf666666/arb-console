import React, { useEffect, useMemo, useState } from 'react';
import {
  ALL_STRATEGY_ARCHETYPES,
  getArchetypeLabel,
  GUIDE_CATEGORY_GROUPS,
  STRATEGY_DEPLOY_SPECS,
} from '@arb/web-core';
import { useI18n } from '@arb/web-core';
import type { StrategyArchetype } from '../../types/domain';

interface StrategyGuideModalProps {
  open: boolean;
  initialArchetype?: string;
  onClose: () => void;
}

/**
 * 18 大套利与量化策略生产部署指南弹窗：
 * 按 4 大策略分类一键切换，清晰展示适用场景、不适用（建议停用）边界、前置资金准备与延迟目标。
 */
export function StrategyGuideModal({
  open,
  initialArchetype = 'lead_lag_maker_basis_mr',
  onClose,
}: StrategyGuideModalProps): React.ReactElement | null {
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

  const activeCategory = useMemo(() => {
    return (
      GUIDE_CATEGORY_GROUPS.find((g) => g.archetypes.includes(selectedArch)) ||
      GUIDE_CATEGORY_GROUPS[0]
    );
  }, [selectedArch]);

  if (!open) return null;

  const spec = STRATEGY_DEPLOY_SPECS[selectedArch];

  return (
    <div
      id="modal-strategy-guide"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 780 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 className="modal-title">
            {t('18 大量化与套利策略生产部署指南', '18-Strategy Production Deployment Guide')}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div id="modal-guide-cat-tabs" className="segmented">
          {GUIDE_CATEGORY_GROUPS.map((cat) => {
            const active = cat.key === activeCategory.key;
            return (
              <button
                key={cat.key}
                type="button"
                className={`seg-btn ${active ? 'is-active' : ''}`}
                aria-selected={active}
                onClick={() => setSelectedArch(cat.archetypes[0])}
              >
                {isEn ? cat.en : cat.zh}
              </button>
            );
          })}
        </div>

        <div id="modal-seg-strategy-guide" className="segmented">
          {activeCategory.archetypes.map((arch) => {
            const active = arch === selectedArch;
            return (
              <button
                key={arch}
                type="button"
                className={`seg-btn ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setSelectedArch(arch)}
              >
                {getArchetypeLabel(arch, isEn)}
              </button>
            );
          })}
        </div>

        <div className="panel" style={{ background: 'var(--bg-2)' }}>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 'var(--text-headline)' }}>
                {getArchetypeLabel(selectedArch, isEn)}
              </strong>
              <span className="tag tag-cyan mono">{selectedArch}</span>
            </div>

            <p style={{ margin: 0 }}>{isEn ? spec.oneLinerEn : spec.oneLinerZh}</p>

            <div className="grid-3">
              <div className="kpi-card" style={{ padding: 12 }}>
                <span className="kpi-label">{t('推荐网络延迟', 'Target RTT')}</span>
                <strong className="mono">{spec.latencyTarget}</strong>
              </div>
              <div className="kpi-card" style={{ padding: 12 }}>
                <span className="kpi-label">{t('建议起步资金', 'Min Capital')}</span>
                <strong className="mono">{spec.minCapitalUsd}</strong>
              </div>
              <div className="kpi-card" style={{ padding: 12 }}>
                <span className="kpi-label">{t('推荐净利门槛', 'Suggested Edge')}</span>
                <strong className="mono">{spec.recommendedSpreadBps}</strong>
              </div>
            </div>

            <div className="grid-2">
              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title pos">
                    {t('适用场景（何时开启有优势）', 'Best-Fit Scenarios')}
                  </span>
                </div>
                <div className="panel-body">
                  {isEn ? spec.bestFitEn : spec.bestFitZh}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <span className="panel-title warn-text">
                    {t('不适用场景（受费率/行情约束何时应停用）', 'When to Pause / Avoid')}
                  </span>
                </div>
                <div className="panel-body">
                  {isEn ? spec.avoidWhenEn : spec.avoidWhenZh}
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <span className="panel-title">
                  {t('前置账户与资金准备', 'Account & Margin Prerequisites')}
                </span>
              </div>
              <div className="panel-body">
                {isEn ? spec.prereqEn : spec.prereqZh}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('知道了', 'Done')}
          </button>
        </div>
      </div>
    </div>
  );
}
