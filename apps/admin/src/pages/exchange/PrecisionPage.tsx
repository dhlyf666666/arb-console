/**
 * 合约乘数、价格 Tick 与数量步长量化精度表及单条规格校准单页（`adm-precision`）：
 * 对齐 `InstrumentSpec`（`price_tick`, `qty_step`, `min_qty`, `min_notional_usd`, `contract_multiplier`）与 `PUT /api/admin/catalog/spec`。
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { parseStrictFiniteNumber, useI18n } from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import { VirtualTable } from '../../components/VirtualTableBody';
import type { InstrumentSpec } from '../../types/domain';

export default function PrecisionPage({
  apiConfig,
  onToast,
}: {
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const [specs, setSpecs] = useState<InstrumentSpec[]>([]);
  const [query, setQuery] = useState('');
  const [editingSpec, setEditingSpec] = useState<InstrumentSpec | null>(null);
  const [priceTick, setPriceTick] = useState('');
  const [qtyStep, setQtyStep] = useState('');
  const [minQty, setMinQty] = useState('');
  const [minNotional, setMinNotional] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSpecs = useCallback(async () => {
    try {
      const res = await adminApiFetch<{ specs?: InstrumentSpec[] }>(
        apiConfig,
        '/api/admin/catalog'
      );
      setSpecs(res.specs || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [apiConfig, onToast]);

  useEffect(() => {
    void loadSpecs();
  }, [loadSpecs]);

  const openEdit = (sp: InstrumentSpec) => {
    setEditingSpec(sp);
    setPriceTick(String(sp.price_tick));
    setQtyStep(String(sp.qty_step));
    setMinQty(String(sp.min_qty));
    setMinNotional(String(sp.min_notional_usd));
  };

  const saveSpecOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSpec) return;
    if (
      parseStrictFiniteNumber(priceTick) === null ||
      parseStrictFiniteNumber(qtyStep) === null ||
      parseStrictFiniteNumber(minQty) === null ||
      parseStrictFiniteNumber(minNotional) === null
    ) {
      onToast(t('步长与最小金额必须为有效正数', 'Precision fields must be valid numbers'), true);
      return;
    }

    setBusy(true);
    try {
      await adminApiFetch(apiConfig, '/api/admin/catalog/spec', {
        method: 'PUT',
        body: JSON.stringify({
          ...editingSpec,
          price_tick: priceTick.trim(),
          qty_step: qtyStep.trim(),
          min_qty: minQty.trim(),
          min_notional_usd: minNotional.trim(),
        }),
      });
      onToast(t('交易对量化步长规格已覆盖保存', 'Instrument precision spec updated'));
      setEditingSpec(null);
      await loadSpecs();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return q
      ? specs.filter(
          (s) =>
            s.symbol.toUpperCase().includes(q) || s.exchange.toUpperCase().includes(q)
        )
      : specs;
  }, [specs, query]);

  return (
    <section id="view-adm-precision" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {editingSpec ? (
        <form className="panel" onSubmit={saveSpecOverride}>
          <div className="panel-header">
            <h3 className="panel-title">
              {t('校准交易对量化精度', 'Calibrate Instrument Spec')} ·{' '}
              <span className="mono">
                {editingSpec.exchange.toUpperCase()} {editingSpec.symbol} ({editingSpec.instrument})
              </span>
            </h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-xs" onClick={() => setEditingSpec(null)}>
                {t('取消', 'Cancel')}
              </button>
              <button type="submit" className="btn btn-xs btn-primary" disabled={busy}>
                {busy ? t('保存中...', 'Saving...') : t('保存规格', 'Save Spec')}
              </button>
            </div>
          </div>
          <div className="panel-body form-grid">
            <div className="field">
              <label>{t('价格最小跳动 (Price Tick)', 'Price Tick')}</label>
              <input className="mono" value={priceTick} onChange={(e) => setPriceTick(e.target.value)} />
            </div>
            <div className="field">
              <label>{t('数量最小步长 (Qty Step)', 'Qty Step')}</label>
              <input className="mono" value={qtyStep} onChange={(e) => setQtyStep(e.target.value)} />
            </div>
            <div className="field">
              <label>{t('单笔最小数量 (Min Qty)', 'Min Qty')}</label>
              <input className="mono" value={minQty} onChange={(e) => setMinQty(e.target.value)} />
            </div>
            <div className="field">
              <label>{t('最小名义金额 (Min Notional USD)', 'Min Notional USD')}</label>
              <input className="mono" value={minNotional} onChange={(e) => setMinNotional(e.target.value)} />
            </div>
          </div>
        </form>
      ) : null}

      <div className="panel">
        <div className="panel-header">
          <h3 className="panel-title">{t('双腿最大公约数 (LCM) 数量步长与合约张数换算规格', 'Dual-Leg Step Quantization & Contract Multiplier Specs')}</h3>
          <input
            type="search"
            className="nav-search-input mono"
            style={{ width: 220 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('检索币对...', 'Filter pair...')}
          />
        </div>
        <VirtualTable
          items={filtered}
          colSpan={7}
          emptyMessage={t('加载规格目录中...', 'Loading precision table...')}
          renderHeader={() => (
            <tr>
              <th>{t('交易所 / 市场', 'Venue / Market')}</th>
              <th>{t('币对', 'Symbol')}</th>
              <th>{t('价格最小变动 (Price Tick)', 'Price Tick')}</th>
              <th>{t('数量最小步长 (Qty Step)', 'Qty Step')}</th>
              <th>{t('最小下单量', 'Min Qty')}</th>
              <th>{t('合约乘数 (ctVal)', 'Contract Multiplier')}</th>
              <th>{t('校准', 'Edit')}</th>
            </tr>
          )}
          getRowKey={(sp) => `${sp.exchange}-${sp.instrument}-${sp.symbol}`}
          renderRowCells={(sp) => (
            <>
              <td className="mono">
                <strong>{sp.exchange.toUpperCase()}</strong> · {sp.instrument.toUpperCase()}
              </td>
              <td className="mono">{sp.symbol}</td>
              <td className="mono">{sp.price_tick}</td>
              <td className="mono">{sp.qty_step}</td>
              <td className="mono">{sp.min_qty}</td>
              <td className="mono">{sp.contract_multiplier ?? '1'}</td>
              <td>
                <button type="button" className="btn btn-xs" onClick={() => openEdit(sp)}>
                  {t('校准', 'Edit')}
                </button>
              </td>
            </>
          )}
        />
      </div>
    </section>
  );
}
