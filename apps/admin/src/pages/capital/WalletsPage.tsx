/**
 * 多所资产库存、充提健康度与组合调仓/平仓管理单页（`adm-wallets`）：
 * 1. 全量不可逆资金/平仓/调拨动作配备二次确认弹窗与 `busy` 防连点互斥锁。
 * 2. 未水合钱包权益与保证金诚实展示 `'—'`，严禁用 `?? 0` 伪装成 `$0.00`。
 */

import React, { useState } from 'react';
import {
  fmtNum,
  fmtUsd,
  parseStrictFiniteNumber,
  PnlAmount,
  useI18n,
  usePageTab,
} from '@arb/web-core';
import { adminApiFetch, type ApiClientConfig } from '../../api/httpClient';
import type { ConfirmDialogState } from '../../components/ConfirmDialog';
import {
  ALL_EXCHANGES,
  type DashboardStatePayload,
  type ExchangeId,
} from '../../types/domain';

export default function WalletsPage({
  state,
  apiConfig,
  onToast,
  onRefresh,
  onRequestConfirm,
}: {
  state: DashboardStatePayload | null;
  apiConfig: ApiClientConfig;
  onToast: (msg: string, isError?: boolean) => void;
  onRefresh: () => void;
  onRequestConfirm: (opts: Omit<ConfirmDialogState, 'open'>) => Promise<boolean>;
}): React.ReactElement {
  const { t } = useI18n();

  const [balEx, setBalEx] = useState<ExchangeId>('binance');
  const [balAsset, setBalAsset] = useState('USDT');
  const [balAmount, setBalAmount] = useState('10000');

  const [rebFrom, setRebFrom] = useState<ExchangeId>('binance');
  const [rebTo, setRebTo] = useState<ExchangeId>('hyperliquid');
  const [rebAsset, setRebAsset] = useState('USDT');
  const [rebAmount, setRebAmount] = useState('1000');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const wallets = state?.wallets;
  const openPositions = (state?.positions ?? []).filter((p) => p.status === 'open');
  const isBusy = busyKey !== null;

  const updateWalletChannelStatus = async (
    exchange: ExchangeId,
    symbolOrAsset: string,
    depositEnabled: boolean,
    withdrawEnabled: boolean
  ) => {
    if (isBusy) return;
    if (!depositEnabled || !withdrawEnabled) {
      const ok = await onRequestConfirm({
        title: t('确认标记币种停充提护盾', 'Confirm Freezing Asset D/W Shield'),
        subject: {
          label: t('交易所 / 币种', 'Exchange / Asset'),
          value: `${exchange.toUpperCase()} · ${symbolOrAsset}`,
        },
        message: t(
          '标为停充提后，跨所现货策略将自动规避该场所该币种的开仓路由。确定继续吗？',
          'Freezing D/W blocks cross-venue spot routing into this asset on the selected exchange. Proceed?'
        ),
        confirmLabel: t('确认标为停充提', 'Freeze D/W'),
        danger: true,
      });
      if (!ok) return;
    }

    setBusyKey(`dw:${exchange}:${symbolOrAsset}`);
    try {
      await adminApiFetch(apiConfig, '/api/admin/catalog/wallet-status', {
        method: 'POST',
        body: JSON.stringify({
          exchange,
          symbol_or_asset: symbolOrAsset,
          deposit_enabled: depositEnabled,
          withdraw_enabled: withdrawEnabled,
        }),
      });
      onToast(t('已更新该交易所资产充提健康护盾状态', 'Exchange wallet status updated'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSetBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const amt = parseStrictFiniteNumber(balAmount);
    if (amt === null || amt < 0) {
      onToast(t('余额必须为非负有效数字', 'Balance amount must be non-negative'), true);
      return;
    }
    const cleanAsset = balAsset.trim().toUpperCase();
    const ok = await onRequestConfirm({
      title: t('确认覆写仿真账户现货余额', 'Confirm Updating Paper Spot Balance'),
      subject: {
        label: t('目标资产', 'Target Balance'),
        value: `${balEx.toUpperCase()} · ${amt} ${cleanAsset}`,
      },
      message: t(
        `确定将 ${balEx.toUpperCase()} 的 ${cleanAsset} 仿真余额覆写为 ${amt} 吗？`,
        `Overwrite ${balEx.toUpperCase()} ${cleanAsset} paper balance to ${amt}?`
      ),
      confirmLabel: t('确认应用余额', 'Apply Balance'),
      danger: false,
    });
    if (!ok) return;

    setBusyKey('set-balance');
    try {
      await adminApiFetch(apiConfig, '/api/admin/portfolio/balance', {
        method: 'POST',
        body: JSON.stringify({
          exchange: balEx,
          asset: cleanAsset,
          amount: amt,
        }),
      });
      onToast(t('组合余额已更新', 'Portfolio balance updated'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRebalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const amt = parseStrictFiniteNumber(rebAmount);
    if (amt === null || amt <= 0) {
      onToast(t('调仓金额必须大于 0', 'Rebalance amount must be positive'), true);
      return;
    }
    const cleanAsset = rebAsset.trim().toUpperCase();
    const ok = await onRequestConfirm({
      title: t('确认跨所资产调拨', 'Confirm Cross-Venue Portfolio Rebalance'),
      subject: {
        label: t('调拨路径与数量', 'Rebalance Route'),
        value: `${rebFrom.toUpperCase()} → ${rebTo.toUpperCase()} · ${amt} ${cleanAsset}`,
      },
      message: t(
        `将从 ${rebFrom.toUpperCase()} 扣减并调拨 ${amt} ${cleanAsset} 至 ${rebTo.toUpperCase()}。确定继续吗？`,
        `Transfer ${amt} ${cleanAsset} from ${rebFrom.toUpperCase()} to ${rebTo.toUpperCase()}?`
      ),
      confirmLabel: t('确认执行调拨', 'Execute Rebalance'),
      danger: false,
    });
    if (!ok) return;

    setBusyKey('rebalance');
    try {
      await adminApiFetch(apiConfig, '/api/admin/portfolio/rebalance', {
        method: 'POST',
        body: JSON.stringify({
          from_exchange: rebFrom,
          to_exchange: rebTo,
          asset: cleanAsset,
          amount: amt,
        }),
      });
      onToast(t('跨所组合调仓已执行', 'Paper portfolio rebalance completed'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetPortfolio = async () => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认重置仿真组合资金池', 'Reset Paper Portfolio'),
      message: t('将恢复默认初始仿真余额并清空虚拟持仓。是否继续？', 'Restore default paper balances?'),
      confirmLabel: t('确认重置', 'Reset'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey('reset-portfolio');
    try {
      await adminApiFetch(apiConfig, '/api/admin/portfolio/reset', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('仿真组合已重置为初始资金状态', 'Paper portfolio reset'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleClosePosition = async (id: string, symbol?: string) => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认单笔对冲持仓平仓', 'Confirm Closing Hedged Position'),
      subject: {
        label: t('目标持仓', 'Position'),
        value: symbol ? `${symbol} (${id})` : id,
      },
      message: t(
        '将立即对该在途双腿组合下发减仓平仓委托。确定继续吗？',
        'Dispatch close orders for both legs of this hedged position?'
      ),
      consequence: t(
        '平仓将锁定当前浮动盈亏并产生双腿交易所成交手续费。',
        'Closing locks in current floating PnL and incurs venue trading fees.'
      ),
      confirmLabel: t('确认平仓', 'Close Position'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey(`close:${id}`);
    try {
      await adminApiFetch(
        apiConfig,
        `/api/admin/positions/${encodeURIComponent(id)}/close`,
        { method: 'POST', body: '{}' }
      );
      onToast(t(`已发送持仓 ${id} 平仓指令`, `Closed position ${id}`));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleCloseAllPositions = async () => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认一键平仓全部组合持仓', 'Confirm Close All Positions'),
      subject: {
        label: t('在途组合总数', 'Open Positions'),
        value: `${openPositions.length}`,
      },
      message: t(
        '将立即对全部在途组合下发批量平仓指令。确定执行全量清仓吗？',
        'Dispatch batch close orders across all open hedged positions immediately?'
      ),
      consequence: t(
        '高危不可逆操作：全量市价/IOC 平仓可能产生滑点与手续费成本。',
        'Irreversible live action: batch closing all positions may incur market impact and taker fees.'
      ),
      confirmLabel: t('确认平仓全部持仓', 'Close All Positions'),
      danger: true,
    });
    if (!ok) return;

    setBusyKey('close-all');
    try {
      await adminApiFetch(apiConfig, '/api/admin/positions/close-all', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('已发送全部持仓平仓指令', 'All positions close dispatched'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSettleFunding = async () => {
    if (isBusy) return;
    const ok = await onRequestConfirm({
      title: t('确认触发资金费结算入账', 'Confirm Settling Funding'),
      message: t(
        '将立即按最新永续资金费率快照同步结算在途对冲组合资金费。确定执行吗？',
        'Settle accrued perpetual funding across open hedged positions now?'
      ),
      confirmLabel: t('确认结算', 'Settle Funding'),
      danger: false,
    });
    if (!ok) return;

    setBusyKey('settle-funding');
    try {
      await adminApiFetch(apiConfig, '/api/admin/positions/settle-funding', {
        method: 'POST',
        body: '{}',
      });
      onToast(t('资金费已结算入账', 'Funding settled'));
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyKey(null);
    }
  };

  const tabs = [
    ['wallets', t('六所钱包与充提护盾', 'Venue Wallets & D/W Shield')],
    ['portfolio', t('仿真资金注入与跨所调仓', 'Paper Portfolio & Rebalance')],
    ['positions', `${t('在途组合持仓与资金费结算', 'Positions & Funding')} (${openPositions.length})`],
  ] as const;
  const [tab, setTab] = usePageTab(tabs);

  return (
    <section id="view-adm-wallets" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="segmented" role="tablist">
        {tabs.map(([k, labelTxt]) => (
          <button
            key={k}
            id={`adm-wallets-tab-${k}`}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`seg-btn ${tab === k ? 'is-active' : ''}`}
            onClick={() => setTab(k)}
          >
            {labelTxt}
          </button>
        ))}
      </div>

      {tab === 'wallets' ? (
        <div className="grid-3">
          {wallets && wallets.length > 0 ? (
            wallets.map((w) => (
              <div key={w.account_id ? `${w.exchange}-${w.account_id}` : w.exchange} className="panel">
                <div className="panel-header">
                  <h3 className="panel-title">{w.exchange.toUpperCase()}</h3>
                  <span className="mono pos">
                    {fmtUsd(w.estimated_total_usd ?? w.estimated_equity_usd, 2)}
                  </span>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="muted" style={{ fontSize: 'var(--text-caption-1)' }}>
                    {t('合约可用保证金: ', 'Perp Collateral: ')}
                    <strong className="mono">{fmtUsd(w.perp_collateral_usdt, 2)}</strong>
                  </div>

                  {Object.entries(w.spot_balances || {}).map(([asset, amt]) => (
                    <div
                      key={asset}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 'var(--text-footnote)',
                        borderTop: '0.5px solid var(--separator)',
                        paddingTop: 6,
                      }}
                    >
                      <span className="mono">
                        <strong>{asset}</strong>: {amt}
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={isBusy}
                          onClick={() => updateWalletChannelStatus(w.exchange, asset, false, false)}
                        >
                          {t('标为停充提', 'Freeze D/W')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-tinted"
                          disabled={isBusy}
                          onClick={() => updateWalletChannelStatus(w.exchange, asset, true, true)}
                        >
                          {t('恢复正常', 'Restore D/W')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="panel">
              <div className="panel-body muted">
                {wallets === undefined
                  ? t('等待钱包资产余额同步...', 'Waiting for exchange wallet balance sync...')
                  : t('当前暂无已水合的交易所钱包记录', 'No wallet records available')}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'portfolio' ? (
        <div className="grid-2">
          <form className="panel" onSubmit={handleSetBalance}>
            <div className="panel-header">
              <h3 className="panel-title">{t('设置仿真现货余额', 'Set Paper Spot Balance')}</h3>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                disabled={isBusy}
                onClick={handleResetPortfolio}
              >
                {t('重置全部仿真资金', 'Reset Portfolio')}
              </button>
            </div>
            <div className="panel-body form-grid">
              <div className="field">
                <label>{t('交易所', 'Exchange')}</label>
                <select value={balEx} onChange={(e) => setBalEx(e.target.value as ExchangeId)}>
                  {ALL_EXCHANGES.map((ex) => (
                    <option key={ex} value={ex}>
                      {ex.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t('币种', 'Asset')}</label>
                <input className="mono" value={balAsset} onChange={(e) => setBalAsset(e.target.value)} />
              </div>
              <div className="field">
                <label>{t('数量', 'Amount')}</label>
                <input
                  className="mono"
                  type="number"
                  step="0.01"
                  value={balAmount}
                  onChange={(e) => setBalAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="panel-body" style={{ paddingTop: 0 }}>
              <button type="submit" className="btn btn-xs btn-primary" disabled={isBusy}>
                {busyKey === 'set-balance'
                  ? t('更新中...', 'Updating...')
                  : t('应用余额', 'Update Balance')}
              </button>
            </div>
          </form>

          <form className="panel" onSubmit={handleRebalance}>
            <div className="panel-header">
              <h3 className="panel-title">{t('跨所仿真资产调拨', 'Paper Cross-Venue Rebalance')}</h3>
            </div>
            <div className="panel-body form-grid">
              <div className="field">
                <label>{t('源交易所', 'From')}</label>
                <select value={rebFrom} onChange={(e) => setRebFrom(e.target.value as ExchangeId)}>
                  {ALL_EXCHANGES.map((ex) => (
                    <option key={ex} value={ex}>
                      {ex.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t('目标交易所', 'To')}</label>
                <select value={rebTo} onChange={(e) => setRebTo(e.target.value as ExchangeId)}>
                  {ALL_EXCHANGES.map((ex) => (
                    <option key={ex} value={ex}>
                      {ex.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>{t('币种', 'Asset')}</label>
                <input className="mono" value={rebAsset} onChange={(e) => setRebAsset(e.target.value)} />
              </div>
              <div className="field">
                <label>{t('调拨数量', 'Amount')}</label>
                <input
                  className="mono"
                  type="number"
                  step="0.01"
                  value={rebAmount}
                  onChange={(e) => setRebAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="panel-body" style={{ paddingTop: 0 }}>
              <button type="submit" className="btn btn-xs btn-primary" disabled={isBusy}>
                {busyKey === 'rebalance'
                  ? t('调拨中...', 'Rebalancing...')
                  : t('执行跨所调拨', 'Execute Rebalance')}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {tab === 'positions' ? (
        <div className="panel">
          <div className="panel-header">
            <h3 className="panel-title">{t('在途对冲组合持仓与资金费结算', 'Open Hedged Positions & Funding Settlement')}</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-xs"
                disabled={isBusy}
                onClick={handleSettleFunding}
              >
                {t('结算资金费', 'Settle Funding')}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-danger"
                disabled={isBusy || openPositions.length === 0}
                onClick={handleCloseAllPositions}
              >
                {t('一键全部平仓', 'Close All')}
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('组合 ID / 币对', 'ID / Symbol')}</th>
                  <th>{t('多空场所', 'Venues')}</th>
                  <th>{t('数量 / 名义价值', 'Qty / Notional')}</th>
                  <th>{t('净盈亏 / 参考 APR', 'Net PnL / APR')}</th>
                  <th>{t('操作', 'Action')}</th>
                </tr>
              </thead>
              <tbody>
                {openPositions.length > 0 ? (
                  openPositions.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">
                        <strong>{p.symbol}</strong> · {p.id}
                      </td>
                      <td className="mono">
                        {p.exchange.toUpperCase()} → {(p.short_exchange || p.exchange).toUpperCase()}
                      </td>
                      <td className="mono">
                        {p.base_qty} · {fmtUsd(p.notional_usd, 2)}
                      </td>
                      <td className="mono">
                        <PnlAmount value={p.net_pnl_usd} />
                        {p.current_apr_pct != null ? ` · ${fmtNum(p.current_apr_pct, 2)}%` : ''}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          disabled={isBusy}
                          onClick={() => handleClosePosition(p.id, p.symbol)}
                        >
                          {busyKey === `close:${p.id}`
                            ? t('平仓中...', 'Closing...')
                            : t('单笔平仓', 'Close')}
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="muted">
                      {t('当前无在途对冲持仓', 'No open hedged positions')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
