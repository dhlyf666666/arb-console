import React, { useEffect, useState } from 'react';
import { getDepthLabel, parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { DepthTier, ExchangeAccount, SymbolRoutingRule } from '../../types/domain';

export interface RuleModalProps {
  open: boolean;
  editingRule: SymbolRoutingRule | null;
  accounts: readonly ExchangeAccount[];
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
}

const CATEGORY_TAGS = ['major', 'alt', 'meme', 'stable'] as const;
const DEPTH_OPTIONS: readonly DepthTier[] = ['bbo', 'l2_top5', 'l2_top20', 'l2_incremental50'];

/**
 * 币对账户路由绑定、滑点覆盖与单向禁行规则 CAS 编辑弹窗（`#modal-rule`）。
 */
export function RuleModal({
  open,
  editingRule,
  accounts,
  apiConfig,
  onToast,
  onSaved,
  onClose,
}: RuleModalProps): React.ReactElement | null {
  const { isEn, t } = useI18n();
  const [symbol, setSymbol] = useState('BTC/USDT');
  const [enabled, setEnabled] = useState(true);
  const [categoryTag, setCategoryTag] = useState('major');
  const [depthOverride, setDepthOverride] = useState<string>('');
  const [minSpreadOverride, setMinSpreadOverride] = useState('');
  const [maxOrderOverride, setMaxOrderOverride] = useState('');
  const [slippageOverride, setSlippageOverride] = useState('');
  const [blockedDirsText, setBlockedDirsText] = useState('');
  const [spotIds, setSpotIds] = useState<string[]>([]);
  const [perpIds, setPerpIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  // 仅在弹窗打开或切换目标编辑币对时初始化表单，绝不因 1s WS 推送 accounts 引用刷新重置用户输入
  useEffect(() => {
    if (!open) return;
    if (editingRule) {
      setSymbol(editingRule.symbol);
      setEnabled(editingRule.enabled);
      setCategoryTag(editingRule.category_tag || 'major');
      setDepthOverride(editingRule.depth_tier_override || '');
      setMinSpreadOverride(
        editingRule.min_net_spread_bps_override != null
          ? String(editingRule.min_net_spread_bps_override)
          : ''
      );
      setMaxOrderOverride(
        editingRule.max_order_usd_override != null
          ? String(editingRule.max_order_usd_override)
          : ''
      );
      setSlippageOverride(
        editingRule.slippage_bps_override != null
          ? String(editingRule.slippage_bps_override)
          : ''
      );
      setBlockedDirsText((editingRule.blocked_directions ?? []).join(', '));
      setSpotIds([...(editingRule.spot_account_ids ?? [])]);
      setPerpIds([...(editingRule.perp_account_ids ?? [])]);
    } else {
      setSymbol('ETH/USDT');
      setEnabled(true);
      setCategoryTag('major');
      setDepthOverride('');
      setMinSpreadOverride('');
      setMaxOrderOverride('');
      setSlippageOverride('');
      setBlockedDirsText('');
      setSpotIds([]);
      setPerpIds(accounts.map((a) => a.account_id));
    }
  }, [open, editingRule?.symbol]);

  if (!open) return null;

  const isEdit = Boolean(editingRule);

  const toggleId = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const parseOptionalOverride = (raw: string): number | null | 'invalid' => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = parseStrictFiniteNumber(trimmed);
    return parsed === null || parsed < 0 ? 'invalid' : parsed;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const minSpread = parseOptionalOverride(minSpreadOverride);
    const maxOrder = parseOptionalOverride(maxOrderOverride);
    const slippage = parseOptionalOverride(slippageOverride);
    if (minSpread === 'invalid' || maxOrder === 'invalid' || slippage === 'invalid') {
      onToast(t('覆盖阈值必须为非负有效数字或留空', 'Override thresholds must be valid non-negative numbers or blank'), true);
      return;
    }

    setBusy(true);
    try {
      const mode = isEdit ? 'edit' : 'create';
      const blockedDirections = blockedDirsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await adminApiFetch(
        apiConfig,
        `/api/admin/rules?mode=${encodeURIComponent(mode)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            symbol: symbol.trim().toUpperCase(),
            enabled,
            category_tag: categoryTag,
            spot_account_ids: spotIds,
            perp_account_ids: perpIds,
            blocked_directions: blockedDirections,
            depth_tier_override: (depthOverride || null) as DepthTier | null,
            min_net_spread_bps_override: minSpread,
            max_order_usd_override: maxOrder,
            slippage_bps_override: slippage,
            expected_version: isEdit ? (editingRule?.version ?? 1) : 0,
          }),
        }
      );
      onToast(t('币对路由规则已生效', 'Symbol routing rule updated'));
      onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="modal-rule" className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 className="modal-title">
            {isEdit
              ? t(`编辑路由规则 · ${editingRule?.symbol}`, `Edit Rule · ${editingRule?.symbol}`)
              : t('新增币对路由规则', 'Create Symbol Routing Rule')}
          </h2>
          <button type="button" className="btn btn-xs" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>{t('标准币对符号', 'Normalized Pair')}</label>
            <input
              className="mono"
              required
              disabled={isEdit}
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="SOL/USDT"
            />
          </div>

          <div className="field">
            <label>{t('板块分类标签', 'Category Tag')}</label>
            <select value={categoryTag} onChange={(e) => setCategoryTag(e.target.value)}>
              {CATEGORY_TAGS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>{t('盘口深度档位覆盖 (可选)', 'Depth Tier Override')}</label>
            <select value={depthOverride} onChange={(e) => setDepthOverride(e.target.value)}>
              <option value="">{t('跟随全局默认', 'Use Default')}</option>
              {DEPTH_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {getDepthLabel(d, isEn)}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>{t('最低净差价覆盖 (bps, 可选)', 'Min Net Spread Override (bps)')}</label>
            <input
              className="mono"
              type="number"
              step="0.5"
              value={minSpreadOverride}
              onChange={(e) => setMinSpreadOverride(e.target.value)}
              placeholder={t('留空跟随策略', 'Optional')}
            />
          </div>

          <div className="field">
            <label>{t('单笔金额上限覆盖 (USD, 可选)', 'Max Order USD Override')}</label>
            <input
              className="mono"
              type="number"
              step="10"
              value={maxOrderOverride}
              onChange={(e) => setMaxOrderOverride(e.target.value)}
              placeholder={t('留空跟随风控', 'Optional')}
            />
          </div>

          <div className="field">
            <label>{t('滑点缓冲覆盖 (bps, 可选)', 'Slippage Buffer Override (bps)')}</label>
            <input
              className="mono"
              type="number"
              step="0.5"
              value={slippageOverride}
              onChange={(e) => setSlippageOverride(e.target.value)}
              placeholder={t('留空跟随默认', 'Optional')}
            />
          </div>
        </div>

        <div className="field">
          <label>{t('单向禁行路由（逗号分隔，如 binance->okx）', 'Blocked Directions (comma-separated)')}</label>
          <input
            className="mono"
            value={blockedDirsText}
            onChange={(e) => setBlockedDirsText(e.target.value)}
            placeholder="astralx->binance"
          />
        </div>

        <div className="field">
          <label>{t('允许参与现货腿的账户', 'Allowed Spot Accounts')}</label>
          <div className="account-options">
            {accounts.map((acc) => (
              <label key={acc.account_id} className="account-option">
                <input
                  type="checkbox"
                  checked={spotIds.includes(acc.account_id)}
                  onChange={() => toggleId(spotIds, acc.account_id, setSpotIds)}
                />
                <span>
                  {acc.label} ({acc.exchange})
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="field">
          <label>{t('允许参与永续合约腿的账户', 'Allowed Perpetual Accounts')}</label>
          <div className="account-options">
            {accounts.map((acc) => (
              <label key={acc.account_id} className="account-option">
                <input
                  type="checkbox"
                  checked={perpIds.includes(acc.account_id)}
                  onChange={() => toggleId(perpIds, acc.account_id, setPerpIds)}
                />
                <span>
                  {acc.label} ({acc.exchange})
                </span>
              </label>
            ))}
          </div>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-footnote)' }}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t('启用此币对自动套利路由', 'Enable routing for this trading pair')}
        </label>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('取消', 'Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('保存中...', 'Saving...') : t('保存规则', 'Save Rule')}
          </button>
        </div>
      </form>
    </div>
  );
}
