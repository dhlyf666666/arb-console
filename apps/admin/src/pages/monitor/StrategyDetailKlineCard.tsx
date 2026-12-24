/**
 * K 线信号策略技术指标与风控档案子面板：
 * 从 `StrategyDetailPage` 抽离，负责渲染 K 线参数摘要、最新闭合 K 线指标、策略权益、净盈亏与回撤熔断线，
 * 严格保持未水合字段 `'—'` 诚实展示，严禁以 `?? 0` 伪装为 `$0.0000`。
 */

import React from 'react';
import {
  fmtNum,
  fmtSignedUsd,
  fmtUsd,
  parseStrictFiniteNumber,
  useI18n,
} from '@arb/web-core';
import { fmtKlineTf } from '../../components/modals/KlineTrialEditModal';
import type { KlineInstanceProfile } from '../../types/domain';

export function StrategyDetailKlineCard({
  klineProfile,
}: {
  klineProfile: KlineInstanceProfile;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const totalNetRaw = klineProfile.total_net_pnl_usd ?? klineProfile.net_pnl_usd;
  const totalNetNum = parseStrictFiniteNumber(totalNetRaw);

  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">
          {t('K线技术指标与风控档案', 'Kline Signal Indicators & Risk')}
        </h3>
        <span className="tag mono">
          {isEn ? klineProfile.family_label_en : klineProfile.family_label_zh} ·{' '}
          {fmtKlineTf(klineProfile.timeframe)} · {klineProfile.venue.toUpperCase()}
        </span>
      </div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 'var(--text-footnote)' }}>
          <strong>{t('规则参数：', 'Parameters: ')}</strong>
          {klineProfile.param_summary_zh}
        </div>
        <div className="mono muted" style={{ fontSize: 'var(--text-caption-1)' }}>
          {t('最新已闭合 K 线指标：', 'Latest Closed Bar: ')}
          {klineProfile.latest_indicator_summary}
        </div>
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">{t('策略权益 / 本金', 'Equity / Capital')}</div>
            <div className="kpi-value mono">{fmtUsd(klineProfile.equity_usd, 2)}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t('总净盈亏 (含浮盈)', 'Total Net PnL')}</div>
            <div
              className={`kpi-value mono ${
                totalNetNum === null ? '' : totalNetNum >= 0 ? 'pos' : 'neg'
              }`}
            >
              {fmtSignedUsd(totalNetRaw, 4)}
            </div>
            <div className="kpi-sub">
              {t('已落袋', 'Realized')} {fmtSignedUsd(klineProfile.net_pnl_usd, 4)} ·{' '}
              {t('浮盈', 'uPnL')} {fmtSignedUsd(klineProfile.unrealized_pnl_usd, 4)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t('资金费净额 / 手续费', 'Funding / Fees')}</div>
            <div className="kpi-value mono">
              {fmtSignedUsd(klineProfile.funding_net_usd, 3)} /{' '}
              {fmtUsd(klineProfile.fees_paid_usd, 3)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">{t('当前回撤 / 硬熔断线', 'Drawdown / Breaker')}</div>
            <div className="kpi-value mono">
              {fmtNum(klineProfile.current_drawdown_pct, 2)}% /{' '}
              {fmtNum(klineProfile.max_drawdown_circuit_breaker_pct, 0)}%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
