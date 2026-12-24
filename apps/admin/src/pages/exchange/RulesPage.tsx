/**
 * 币对账户路由与单向风控规则单页（`adm-rules`）：对齐 `SymbolRoutingRule` 权威字段与 `DELETE /api/admin/rules?symbol=`。
 */

import React, { useState } from 'react';
import { getDepthLabel, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import type { DashboardStatePayload, SymbolRoutingRule } from '../../types/domain';

export default function RulesPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
  onOpenCreateRule,
  onOpenEditRule,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
  onOpenCreateRule: () => void;
  onOpenEditRule: (rule: SymbolRoutingRule) => void;
}): React.ReactElement {
  const { isEn, t } = useI18n();
  const [busyRuleKey, setBusyRuleKey] = useState<string | null>(null);
  const rules = state?.rules ?? [];

  /**
   * 删除指定币对账户池路由规则（`DELETE /api/admin/rules?symbol=`），确认后异步请求期间以 `busyRuleKey` 锁定按钮防止重复提交。
   */
  const handleDelete = async (sym: string) => {
    if (busyRuleKey === sym) return;
    const ok = await onRequestConfirm({
      title: t(`确认删除路由规则 ${sym}`, `Delete Routing Rule ${sym}`),
      message: t('删除后该币对将回退至全局默认账户池路由。', 'Pair will revert to default routing.'),
      confirmLabel: t('确认删除', 'Delete'),
      danger: true,
    });
    if (!ok) return;

    setBusyRuleKey(sym);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/rules?symbol=${encodeURIComponent(sym)}`,
        { method: 'DELETE' }
      );
      onToast(t(`已移除 ${sym} 路由规则`, `Removed routing rule for ${sym}`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyRuleKey(null);
    }
  };

  return (
    <section id="view-adm-rules" className="panel">
      <div className="panel-header">
        <h3 className="panel-title">
          {t('币对账户池路由与覆盖阈值矩阵', 'Per-Symbol Account Routing & Threshold Matrix')} ({rules.length})
        </h3>
        <button type="button" className="btn btn-xs btn-primary" onClick={onOpenCreateRule}>
          {t('+ 新增币对路由规则', '+ Add Routing Rule')}
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('币对 / 分类', 'Symbol / Category')}</th>
              <th>{t('状态', 'Status')}</th>
              <th>{t('深度 / 阈值覆盖', 'Depth & Overrides')}</th>
              <th>{t('现货账户池', 'Spot Accounts')}</th>
              <th>{t('永续账户池', 'Perp Accounts')}</th>
              <th>{t('操作', 'Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rules.length > 0 ? (
              rules.map((r) => (
                <tr key={r.symbol}>
                  <td className="mono">
                    <strong>{r.symbol}</strong>{' '}
                    <span className="tag">{(r.category_tag || 'major').toUpperCase()}</span>
                  </td>
                  <td>
                    <span className={`tag ${r.enabled ? 'tag-positive' : ''}`}>
                      {r.enabled ? t('启用', 'Enabled') : t('停用', 'Disabled')}
                    </span>
                  </td>
                  <td className="mono">
                    {r.depth_tier_override ? getDepthLabel(r.depth_tier_override, isEn) : t('默认', 'Default')}
                    {r.min_net_spread_bps_override != null
                      ? ` · ≥${r.min_net_spread_bps_override}bps`
                      : ''}
                    {r.max_order_usd_override != null
                      ? ` · ≤$${r.max_order_usd_override}`
                      : ''}
                  </td>
                  <td className="mono">{(r.spot_account_ids ?? []).join(', ') || '—'}</td>
                  <td className="mono">{(r.perp_account_ids ?? []).join(', ') || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={busyRuleKey === r.symbol}
                        onClick={() => onOpenEditRule(r)}
                      >
                        {t('编辑', 'Edit')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        disabled={busyRuleKey === r.symbol}
                        onClick={() => handleDelete(r.symbol)}
                      >
                        {t('删除', 'Delete')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="muted">
                  {t('尚未定义币对路由规则', 'No symbol routing rules configured')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
