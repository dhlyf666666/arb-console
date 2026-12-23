import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_STRATEGY_ARCHETYPES,
  bpsToPctText,
  bytesToBase64Url,
  classifyExecutionKind,
  computeAnnualizedFundingPct,
  computeRealizedCashLedger,
  decimalToScaledBigInt,
  expandScientificDecimal,
  extractOrderBookTopMetrics,
  extractSpkiAndAuthDataFromAttestation,
  fmtDateTime,
  fmtNum,
  fmtSignedUsd,
  fmtUptime,
  fmtUsd,
  groupStrategyRecords,
  hedgeTotals,
  I18nProvider,
  type InstanceLiveMonitorView,
  invokeBrowserPasskeyLogin,
  invokeBrowserPasskeyRegistration,
  liquidationDistance,
  matchesRecord,
  netBaseQuantity,
  paginateStrategyRows,
  QR_QUIET_ZONE_MODULES,
  reconcileLivePositions,
  resolveStrategyStatusPresentation,
  STRATEGY_ALGO_META,
  STRATEGY_DEPLOY_SPECS,
  trimQuantityZeros,
} from '@arb/web-core';
import { App } from '../src/App';
import type { DashboardStatePayload, ExchangeAccount } from '../src/types/domain';
import {
  buildAdminWsSubscribeFrame,
  ingestAdminWsRawMessage,
  mergeIncomingWsFrame,
  WS_FRAME_STALE_TIMEOUT_MS,
} from '../src/api/wsClient';
import { AuthGate } from '../src/components/AuthGate';
import { ConfirmActionModal } from '../src/components/ConfirmActionModal';
import { TopToolbar } from '../src/components/TopToolbar';
import { VirtualTable } from '../src/components/VirtualTableBody';
import { AccountModal } from '../src/components/modals/AccountModal';
import { InstanceModal } from '../src/components/modals/InstanceModal';
import { RuleModal } from '../src/components/modals/RuleModal';
import { UserCreateModal } from '../src/components/modals/UserModals';
import {
  ADMIN_SESSION_STORAGE_KEY,
  computeDefaultAdminApiOrigin,
  validateAdminApiOriginInput,
} from '../src/config/apiOrigin';
import {
  ADMIN_MENU_GROUPS,
  ADMIN_PAGE_INDEX,
  findMenuMatches,
} from '../src/config/navigation';
import TreasuryPage from '../src/pages/capital/TreasuryPage';
import ClusterShardsPage from '../src/pages/cluster/ClusterShardsPage';
import FleetNodesPage from '../src/pages/cluster/FleetNodesPage';
import PlacementPage from '../src/pages/cluster/PlacementPage';
import AccountsPage from '../src/pages/exchange/AccountsPage';
import CatalogPage from '../src/pages/exchange/CatalogPage';
import LiveMonitorPage from '../src/pages/monitor/LiveMonitorPage';
import OpportunitiesPage from '../src/pages/monitor/OpportunitiesPage';
import OverviewPage from '../src/pages/monitor/OverviewPage';
import AlertsWebhookPage from '../src/pages/risk/AlertsWebhookPage';
import DailyRiskLimitsPage from '../src/pages/risk/DailyRiskLimitsPage';
import GlobalStatusPage from '../src/pages/risk/GlobalStatusPage';
import InstancesPage from '../src/pages/strategy/InstancesPage';
import BacktestPage from '../src/pages/strategy/BacktestPage';
import WizardPage from '../src/pages/strategy/WizardPage';
import ConfigAuditPage from '../src/pages/system/ConfigAuditPage';
import UsersSessionsPage from '../src/pages/system/UsersSessionsPage';
import { enqueueCoalescedAdminWsFrame, useAdminTelemetryStore } from '../src/store/telemetryStore';
import {
  defaultOptimalLeverageForArchetype,
  evaluateAccountAccessStatus,
  resolveAccountRegionView,
} from '../src/utils/adminAccountMath';
import { computeLocalQrSvgData } from '../src/utils/totpQrSvg';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|css|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function linearizeChannel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

function blendRgba(
  fg: [number, number, number, number],
  bg: [number, number, number]
): [number, number, number] {
  const a = fg[3];
  return [
    a * fg[0] + (1 - a) * bg[0],
    a * fg[1] + (1 - a) * bg[1],
    a * fg[2] + (1 - a) * bg[2],
  ];
}

function contrastRatio(
  c1: [number, number, number],
  c2: [number, number, number]
): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  delete window.__ARB_RUNTIME_CONFIG__;
  useAdminTelemetryStore.getState().resetTelemetry();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Admin Console Physical Isolation, Security & Apple HIG Contrast', () => {
  const allFiles = [
    path.join(ROOT, 'index.html'),
    ...collectSourceFiles(path.join(ROOT, 'src')),
    ...collectSourceFiles(path.resolve(ROOT, '../../packages/web-core/src')),
  ];
  const combinedSource = allFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

  it('enforces physical isolation: zero desk views, zero window.confirm/prompt, zero URL ?api= hijack, zero external QR leaks', () => {
    for (const forbidden of [
      'view-desk-',
      'rbac-role-select',
      'X-Simulated-Role',
      'portal-switcher',
      'switchPortal',
      'id="db-driver"',
      'id="db-url"',
      '/api/admin/database/test',
      '/api/admin/database/config',
      "searchParams.get('api')",
      'qrserver.com',
      'chart.googleapis.com',
      'window.confirm(',
      'window.prompt(',
      'latestRawFrame',
    ]) {
      expect(combinedSource).not.toContain(forbidden);
    }

    expect(combinedSource).toContain('Authorization');
    expect(combinedSource).toContain('/api/auth/ws-ticket');
    expect(combinedSource).toContain('sys-storage-badge');
    expect(combinedSource).toContain('side-db-badge');
    expect(combinedSource).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('ignores ?api= query parameter and strictly validates API origin URLs', () => {
    const origUrl = window.location.href;
    window.history.replaceState({}, '', '/?api=https://evil-attacker.example.com');
    const origin = computeDefaultAdminApiOrigin();
    expect(origin).not.toContain('evil-attacker');
    window.history.replaceState({}, '', origUrl);

    expect(validateAdminApiOriginInput('https://control.example.com').ok).toBe(true);
    expect(validateAdminApiOriginInput('127.0.0.1:8080')).toEqual({
      ok: true,
      origin: 'http://127.0.0.1:8080',
    });
    expect(validateAdminApiOriginInput('control.example.com')).toEqual({
      ok: true,
      origin: 'https://control.example.com',
    });
    expect(validateAdminApiOriginInput('javascript:alert(1)').ok).toBe(false);
    expect(validateAdminApiOriginInput('ftp://control.example.com').ok).toBe(false);
    expect(validateAdminApiOriginInput('https://user:pass@control.example.com').ok).toBe(false);
    expect(validateAdminApiOriginInput('https://control.example.com/evil/subpath').ok).toBe(false);
    expect(validateAdminApiOriginInput('https://control.example.com?token=1').ok).toBe(false);
  });

  it('satisfies Apple HIG >= 4.5:1 WCAG contrast ratios in both light and dark schemes', () => {
    const lightCell: [number, number, number] = [255, 255, 255];
    const lightGrouped: [number, number, number] = [245, 245, 247];
    expect(contrastRatio([29, 29, 31], lightCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([60, 60, 67, 0.78], lightCell), lightCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([60, 60, 67, 0.78], lightGrouped), lightGrouped)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([60, 60, 67, 0.76], lightCell), lightCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio([255, 255, 255], [0, 113, 227])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio([0, 102, 204], lightCell)).toBeGreaterThanOrEqual(4.5);

    const darkCell: [number, number, number] = [28, 28, 30];
    const darkGrouped: [number, number, number] = [0, 0, 0];
    expect(contrastRatio([245, 245, 247], darkCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([235, 235, 245, 0.72], darkCell), darkCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([235, 235, 245, 0.72], darkGrouped), darkGrouped)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blendRgba([235, 235, 245, 0.68], darkCell), darkCell)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio([255, 255, 255], [9, 116, 223])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio([77, 163, 255], darkCell)).toBeGreaterThanOrEqual(4.5);

    // .btn-danger WCAG AA >= 5.3:1 contrast in both light (#d70015) and dark (#c91f16) themes
    expect(contrastRatio([255, 255, 255], [215, 0, 21])).toBeGreaterThanOrEqual(5.3);
    expect(contrastRatio([255, 255, 255], [201, 31, 22])).toBeGreaterThanOrEqual(5.3);

    // Vercel CSP connect-src must not contain wildcard "https: wss:"
    const vercelJson = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
    expect(vercelJson).not.toContain('connect-src \'self\' https: wss:');
    expect(vercelJson).toContain('Strict-Transport-Security');
  });
});

describe('Scientific Notation Decimal Math & Fail-Closed Formatting (@arb/web-core)', () => {
  it('expands scientific notation deterministically without corrupting exponents', () => {
    expect(expandScientificDecimal('1.5e-10')).toBe('0.00000000015');
    expect(expandScientificDecimal(1.5e-10)).toBe('0.00000000015');
    expect(expandScientificDecimal('-2.5E-8')).toBe('-0.000000025');
    expect(expandScientificDecimal('1e6')).toBe('1000000');

    expect(trimQuantityZeros('1.5e-10')).toBe('0.00000000015');
    expect(trimQuantityZeros(1.5e-10)).toBe('0.00000000015');
    expect(trimQuantityZeros('-2.5e-8')).toBe('-0.000000025');
    expect(trimQuantityZeros('1e6')).toBe('1000000');
    expect(trimQuantityZeros('0.00100')).toBe('0.001');
    expect(trimQuantityZeros('-0.0000')).toBe('0');
    expect(trimQuantityZeros(null)).toBe('—');

    expect(decimalToScaledBigInt('1.5e-10', 18)).toBe(150_000_000n);
    expect(decimalToScaledBigInt('-2.5e-8', 18)).toBe(-25_000_000_000n);
    expect(decimalToScaledBigInt('1e6', 18)).toBe(1_000_000n * 10n ** 18n);
    expect(decimalToScaledBigInt('0.00100', 18)).toBe(1_000_000_000_000_000n);
    expect(decimalToScaledBigInt('', 18)).toBeNull();

    expect(netBaseQuantity('1.5e-10', '0.5e-10')).toBe('+0.0000000001');
    expect(netBaseQuantity('410.00000000000000001', '410')).toBe('+0.00000000000000001');
    expect(netBaseQuantity(null, '410')).toBe('—');
  });

  it('enforces fail-closed formatting on null, undefined, empty string, booleans, and NaN', () => {
    for (const invalid of [null, undefined, '', '   ', false, true, Number.NaN, Number.POSITIVE_INFINITY, {}]) {
      expect(fmtNum(invalid, 2)).toBe('—');
      expect(fmtUsd(invalid, 2)).toBe('—');
      expect(fmtSignedUsd(invalid, 4)).toBe('—');
      expect(bpsToPctText(invalid, 2)).toBe('—');
    }

    expect(fmtNum(0, 2)).toBe('0.00');
    expect(fmtNum('1234.5', 2)).toBe('1,234.50');
    expect(fmtSignedUsd('12.34', 4)).toBe('+$12.3400');
    expect(fmtSignedUsd('-1.0109', 4)).toBe('−$1.0109');
    expect(bpsToPctText('6.5', 2)).toBe('6.50 bps (+0.065%)');
  });

  it('derives OrderBook BBO from bids/asks arrays and annualized funding APR accurately', () => {
    const top = extractOrderBookTopMetrics({
      bids: [{ price: '2999.0', quantity: '5' }],
      asks: [{ price: '3001.0', quantity: '4' }],
    });
    expect(top.bestBid).toBe(2999);
    expect(top.bestAsk).toBe(3001);
    expect(top.spreadBps).toBeCloseTo((2 / 3000) * 10000, 4);

    expect(computeAnnualizedFundingPct({ exchange: 'binance', funding_rate: '0.0001' })).toBeCloseTo(
      0.0001 * 3 * 365 * 100,
      4
    );
    expect(computeAnnualizedFundingPct({ exchange: 'hyperliquid', funding_rate: '0.0001' })).toBeCloseTo(
      0.0001 * 24 * 365 * 100,
      4
    );
  });

  it('deducts allocated spot inventory across multiple hedges on the same exchange without double-counting', () => {
    const h1 = {
      id: 'h1',
      status: 'open',
      symbol: 'ETH/USDT',
      exchange: 'binance' as const,
      short_exchange: 'binance' as const,
      long_instrument: 'spot' as const,
      base_qty: '1.0',
      notional_usd: '3000',
    };
    const h2 = { ...h1, id: 'h2' };

    const rec = reconcileLivePositions(
      [h1, h2],
      [{ exchange: 'binance', spot_balances: { ETH: '1.0' } }],
      {
        last_synced_at_ms: 100,
        positions: [
          { exchange: 'binance', symbol: 'ETH/USDT', instrument: 'perp', direction: 'SHORT', quantity: '1.0', notional_usd: '3000', margin_used_usd: '1000' },
          { exchange: 'binance', symbol: 'ETH/USDT', instrument: 'perp', direction: 'SHORT', quantity: '1.0', notional_usd: '3000', margin_used_usd: '1000' },
        ],
      }
    );
    expect(rec.groups[0].legs[0].check[0]).toBe('positive');
    expect(rec.groups[1].legs[0].check[0]).toBe('warning');
  });

  it('extracts ES256 P-256 SPKI public key from CBOR attestationObject fallback', () => {
    // Minimal CBOR map {"authData": h'...'} with 55-byte header + 4-byte credId + COSE EC2 P-256 map {-2: 32B x, -3: 32B y}
    const x = new Uint8Array(32).fill(0x11);
    const y = new Uint8Array(32).fill(0x22);
    const coseMap = new Uint8Array([
      0xa2,
      0x21, 0x58, 0x20, ...x, // -2: 32-byte x
      0x22, 0x58, 0x20, ...y, // -3: 32-byte y
    ]);
    const authData = new Uint8Array(55 + 4 + coseMap.length);
    authData[53] = 0;
    authData[54] = 4; // 4-byte credential ID
    authData.set([1, 2, 3, 4], 55);
    authData.set(coseMap, 59);

    const keyBytes = new TextEncoder().encode('authData');
    const cborRoot = new Uint8Array([
      0xa1,
      0x68, ...keyBytes,
      0x58, authData.length, ...authData,
    ]);
    const extracted = extractSpkiAndAuthDataFromAttestation(cborRoot.buffer);
    expect(extracted.spkiBytes).toHaveLength(91); // 27-byte P-256 DER SPKI header + 64-byte XY
    expect(bytesToBase64Url(extracted.spkiBytes).length).toBeGreaterThan(100);
  });
});

describe('Domain Engines: QR, Cash Ledger, Strategy Status & Multi-Frame WS Coalescing', () => {
  it('generates local ISO/IEC 18004 QR SVG and computes cash-ledger / dual-leg reconciliation', () => {
    const svg = computeLocalQrSvgData(
      'otpauth://totp/ArbitrageOS:admin?secret=JBSWY3DPEHPK3PXP&issuer=ArbitrageOS'
    );
    expect(QR_QUIET_ZONE_MODULES).toBe(4);
    expect(svg.quietZoneModules).toBe(4);
    expect(svg.viewSize).toBe(svg.moduleCount + 8);
    expect(svg.viewSize).toBeGreaterThanOrEqual(41);
    expect(svg.pathD).toMatch(/^M\d+,\d+h1v1h-1z/);

    expect(fmtUptime(null)).toBe('—');
    expect(fmtUptime(undefined)).toBe('—');

    expect(liquidationDistance({ direction: 'LONG', mark_price: '76', liquidation_price: '80' })).toBeCloseTo(-5.2631, 3);
    expect(liquidationDistance({ direction: 'SHORT', mark_price: '120', liquidation_price: '112' })).toBeCloseTo(-6.6667, 3);

    const summary = computeRealizedCashLedger({
      realized_pnl: {
        start_ms: 1700000000000,
        through_ms: 1701000000000,
        venues: ['binance', 'hyperliquid'],
        trading_usd: '-0.3000',
        funding_usd: '-0.0123',
        fees_usd: '0.6986',
        net_usd: '-1.0109',
      },
    });
    expect(summary.ready).toBe(true);
    expect(summary.netText).toBe('−$1.0109');

    expect(liquidationDistance({ direction: 'LONG', mark_price: '100', liquidation_price: '80' })).toBe(20);
    expect(liquidationDistance({ direction: 'SHORT', mark_price: '100', liquidation_price: '112' })).toBe(12);

    const rec = reconcileLivePositions(
      [
        {
          id: 'pair-1',
          status: 'open',
          symbol: 'OP/USDT',
          exchange: 'binance',
          short_exchange: 'hyperliquid',
          long_instrument: 'perp',
          base_qty: '410',
          notional_usd: '50.02',
        },
      ],
      [],
      {
        last_synced_at_ms: 1,
        positions: [
          {
            exchange: 'binance',
            symbol: 'OP/USDT',
            instrument: 'perp',
            direction: 'LONG',
            quantity: '410',
            notional_usd: '25.01',
            margin_used_usd: '8.3367',
          },
          {
            exchange: 'hyperliquid',
            symbol: 'OP/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '410',
            notional_usd: '25.01',
            margin_used_usd: '8.3367',
          },
        ],
      }
    );
    const totals = hedgeTotals(rec.groups[0].legs);
    expect(totals.gross).toBe('$50.02');
    expect(totals.margin).toBe('$16.67');
    expect(totals.net).toBe('0');

    expect(
      resolveStrategyStatusPresentation(
        { instance_id: 's1', name: 'S1', enabled: false, loss_guard_tripped: true },
        {}
      ).code
    ).toBe('loss_tripped');
    expect(
      resolveStrategyStatusPresentation(
        { instance_id: 's2', name: 'S2', enabled: true, pause_new_orders: true },
        {}
      ).code
    ).toBe('draining');
    expect(
      resolveStrategyStatusPresentation(
        { instance_id: 's3', name: 'S3', enabled: true, stage: 'production_live', bound_exchanges: ['binance'] },
        { risk: { isolated_venues: ['binance'] } }
      ).code
    ).toBe('risk_suspended');

    expect(ALL_STRATEGY_ARCHETYPES).toHaveLength(25);
    expect(STRATEGY_DEPLOY_SPECS.lead_lag_maker_basis_mr.bestFitZh.length).toBeGreaterThan(5);
    expect(STRATEGY_DEPLOY_SPECS.quant_adaptive_grid.bestFitZh.length).toBeGreaterThan(5);
    expect(STRATEGY_DEPLOY_SPECS.quant_pair_mean_reversion.bestFitZh.length).toBeGreaterThan(5);
    expect(STRATEGY_DEPLOY_SPECS.quant_bollinger_limit_fade.bestFitZh.length).toBeGreaterThan(5);
    expect(STRATEGY_DEPLOY_SPECS.quant_as_market_maker.bestFitZh.length).toBeGreaterThan(5);
    expect(Object.keys(STRATEGY_ALGO_META)).toHaveLength(24);
    expect(ADMIN_MENU_GROUPS).toHaveLength(7);
    expect(ADMIN_PAGE_INDEX.size).toBe(29);
    expect(defaultOptimalLeverageForArchetype('spatial_maker_taker')).toBe(5);
    expect(resolveAccountRegionView({ exchange: 'hyperliquid' }).regionCode).toBe('ap-northeast-1');

    const [match] = findMenuMatches('回滚');
    expect(match.view).toBe('adm-strategy-records');
    expect(match.tab).toBe('executions');

    const grouped = groupStrategyRecords({
      attribution: 'execution',
      executions: [
        {
          execution_id: 'ex-1',
          execution_instance_id: 'strat-b',
          timestamp_ms: 100,
          strategy: 'carry',
          status: 'rolled_back',
          leg_results: [
            {
              exchange: 'okx',
              symbol: 'ETH/USDT',
              instrument: 'perp',
              side: 'sell',
              avg_fill_price: '3000',
              filled_qty: '1',
              latency_us: 1200,
            },
          ],
        },
      ],
    });
    expect(matchesRecord(grouped.executions[0], { strategy: 'strat-b', venue: 'okx', query: 'ETHUSDT' })).toBe(true);
    expect(paginateStrategyRows(Array.from({ length: 40 }, (_, i) => i), 5, 8).range).toBe('33–40 / 40');
    expect(
      mergeIncomingWsFrame(
        { stats: { execution_mode: 'live', config_version: 3 } },
        { _partial: true, stats: { trades_filled: 9 } }
      ).stats?.execution_mode
    ).toBe('live');
  });

  it('preserves ALL 3 different _partial WS slices arriving within a single 16ms rAF frame', async () => {
    useAdminTelemetryStore.getState().applyFullSnapshot({
      stats: { execution_mode: 'live', trades_filled: 1 },
    });

    ingestAdminWsRawMessage(
      JSON.stringify({ _partial: true, _view: 'adm-overview', stats: { trades_filled: 15 } })
    );
    ingestAdminWsRawMessage(
      JSON.stringify({ _partial: true, _view: 'adm-risk', risk: { circuit_breaker_active: true } })
    );
    ingestAdminWsRawMessage(
      JSON.stringify({ _partial: true, _view: 'adm-fleet', fleet: { online_workers_count: 3 } })
    );

    await waitFor(() => {
      const snap = useAdminTelemetryStore.getState().snapshot;
      expect(snap?.stats?.execution_mode).toBe('live');
      expect(snap?.stats?.trades_filled).toBe(15);
      expect(snap?.risk?.circuit_breaker_active).toBe(true);
      expect(snap?.fleet?.online_workers_count).toBe(3);
    });
  });
});

/** 用同一份脱敏账户快照核对账户和策略视图。 */
const testExchangeAccount = {
  account_id: 'bn-1',
  label: 'BN',
  exchange: 'binance',
  environment: 'mainnet',
  enabled: true,
  has_api_key: true,
  api_key_masked: '****',
  credential_access: null,
  withdraw_permission_warning: false,
  spot_enabled: true,
  perp_enabled: true,
  max_leverage: 5,
  margin_mode: 'cross',
  spot_maker_bps: 2,
  spot_taker_bps: 5,
  perp_maker_bps: 1.5,
  perp_taker_bps: 4.5,
  order_rate_limit_per_sec: 10,
  query_rate_limit_per_sec: 20,
  ws_user_stream_enabled: true,
} as const;

describe('账户编辑分段', () => {
  it('整组凭据只显示一次核验提示，解密失败时直接显示重填字段', () => {
    const props = { open: true, apiConfig: { apiOrigin: '', token: null }, onToast: vi.fn(), onSaved: vi.fn(), onClose: vi.fn() };
    const rejected = { ...testExchangeAccount, credential_access: { authenticated: false, checked_at_ms: Date.now() } };
    const { rerender } = render(<AccountModal {...props} editingAccount={rejected} />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toContain('上次验证未通过');
    expect(screen.queryByRole('button', { name: /更换|清空/ })).toBeNull();
    rerender(<AccountModal {...props} editingAccount={{ ...rejected, last_verify_outcome: 'transport_unreachable' }} />);
    expect(screen.getByRole('status').textContent).toContain('连接超时');
    rerender(<AccountModal {...props} editingAccount={{ ...rejected, credentials_decryptable: false }} />);
    expect(screen.getByRole('status').textContent).toContain('无法读取已存密钥');
    expect((screen.getByLabelText('API Secret') as HTMLInputElement).type).toBe('password');
    expect(screen.queryByText(testExchangeAccount.api_key_masked)).toBeNull();
  });

  it('清空需要二次确认，取消保留原环境，确认只发送空凭据与本地模拟环境', async () => {
    const onSaved = vi.fn();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }));
    const account = { ...testExchangeAccount, exchange: 'okx' as const, has_passphrase: true, version: 8 };
    render(
      <AccountModal open editingAccount={account} apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: null }}
        onToast={vi.fn()} onSaved={onSaved} onClose={vi.fn()} />
    );
    const selectAction = (value: string) => fireEvent.change(screen.getByLabelText('密钥操作'), { target: { value } });
    selectAction('replace');
    fireEvent.change(screen.getByLabelText('OKX Passphrase'), { target: { value: 'draft' } });
    selectAction('clear');
    expect((screen.getByLabelText('网络环境') as HTMLSelectElement).value).toBe('local_paper');
    expect(screen.queryByText('测试凭据与时钟偏移')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '交易与费率' }));
    expect(screen.queryByText('自动读取费率')).toBeNull();
    expect((screen.getByLabelText('现货 Maker (bps)') as HTMLInputElement).value).toBe('2');
    fireEvent.click(screen.getByText('清空并保存…'));
    expect(screen.getByRole('alertdialog').textContent).toContain(account.account_id);
    expect(document.activeElement?.id).toBe('btn-confirm-cancel');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect((screen.getByLabelText('网络环境') as HTMLSelectElement).value).toBe('mainnet');
    expect(fetchMock).not.toHaveBeenCalled();

    selectAction('clear');
    fireEvent.click(screen.getByText('清空并保存…'));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('确认清空并保存'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toMatch(/accounts\?mode=edit$/);
    expect(request?.method).toBe('PUT');
    expect(JSON.parse(String(request?.body))).toMatchObject({
      account_id: account.account_id,
      environment: 'local_paper',
      expected_version: 8,
      clear_credentials: true,
      raw_api_key: null,
      raw_api_secret: null,
      raw_passphrase: null,
    });
  });

  it('只更新填写的凭据，留空时不会清除其他密钥或切换主网环境', async () => {
    const onSaved = vi.fn();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }));
    render(
      <AccountModal open editingAccount={testExchangeAccount} apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: null }}
        onToast={vi.fn()} onSaved={onSaved} onClose={vi.fn()} />
    );
    fireEvent.change(screen.getByLabelText('密钥操作'), { target: { value: 'replace' } });
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByText('保存账户'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const [, request] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      clear_credentials: false,
      raw_api_key: 'draft',
      raw_api_secret: null,
      raw_passphrase: null,
      environment: 'mainnet',
    });
  });

  it('实盘与测试网费率只读展示自动同步状态，切换本地模拟后可编辑自定义费率', () => {
    const { rerender } = render(
      <AccountModal open editingAccount={{ ...testExchangeAccount, fee_source: 'exchange_api', fee_synced_at_ms: Date.now() }}
        apiConfig={{ apiOrigin: '', token: null }}
        onToast={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />
    );
    expect(screen.getByRole('tab', { name: '账户与密钥', selected: true })).toBeTruthy();
    expect(screen.getByText(testExchangeAccount.api_key_masked)).toBeTruthy();
    const action = screen.getByLabelText('密钥操作');
    fireEvent.change(action, { target: { value: 'replace' } });
    expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
    fireEvent.change(action, { target: { value: 'keep' } });
    expect(screen.getByText(testExchangeAccount.api_key_masked)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('显示别名'), { target: { value: '主账户' } });
    fireEvent.click(screen.getByRole('tab', { name: '交易与费率' }));
    expect(screen.getByRole('tabpanel', { name: '交易与费率' })).toBeTruthy();
    expect(screen.queryByText('自动读取费率')).toBeNull();
    expect(screen.getByText('交易所精准同步')).toBeTruthy();
    expect(screen.queryByLabelText('现货 Maker (bps)')).toBeNull();
    expect(screen.getByText('2 bps')).toBeTruthy();
    expect(screen.getByText('5 bps')).toBeTruthy();
    expect(screen.getByText('1.5 bps')).toBeTruthy();
    expect(screen.getByText('4.5 bps')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('tab', { selected: true }), { key: 'ArrowLeft' });
    expect((screen.getByLabelText('显示别名') as HTMLInputElement).value).toBe('主账户');
    fireEvent.change(screen.getByLabelText('网络环境'), { target: { value: 'local_paper' } });
    fireEvent.click(screen.getByRole('tab', { name: '交易与费率' }));
    expect(screen.getByText('本地模拟自定义')).toBeTruthy();
    expect((screen.getByLabelText('现货 Maker (bps)') as HTMLInputElement).value).toBe('2');
    fireEvent.change(screen.getByLabelText('VIP 档位'), { target: { value: 'VIP1' } });
    expect((screen.getByLabelText('VIP 档位') as HTMLInputElement).value).toBe('VIP1');
    rerender(
      <AccountModal open editingAccount={null} apiConfig={{ apiOrigin: '', token: null }}
        onToast={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />
    );
    expect(screen.getByRole('tab', { name: '账户与密钥', selected: true })).toBeTruthy();
    expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
  });

  it('无事前费率接口账户显示 VIP0 保守基线与成交校准标签，并展示币对专属覆盖表', () => {
    const hotcoinAccount: ExchangeAccount = {
      ...testExchangeAccount,
      account_id: 'hotcoin-live',
      label: 'Hotcoin 主网',
      exchange: 'hotcoin',
      environment: 'mainnet',
      spot_maker_bps: 20,
      spot_taker_bps: 20,
      perp_maker_bps: 2,
      perp_taker_bps: 6,
      fee_source: 'venue_default',
      spot_fee_origin: 'vip0_baseline',
      perp_fee_origin: 'vip0_baseline',
      symbol_fee_overrides: [],
    };
    const { rerender } = render(
      <AccountModal open editingAccount={hotcoinAccount}
        apiConfig={{ apiOrigin: '', token: null }}
        onToast={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('tab', { name: '交易与费率' }));
    expect(screen.getByText('VIP0 保守基线 + 成交校准')).toBeTruthy();
    expect(screen.getAllByText('20 bps').length).toBeGreaterThanOrEqual(2);

    rerender(
      <AccountModal
        open
        editingAccount={{
          ...hotcoinAccount,
          perp_fee_origin: 'fill_harvested',
          symbol_fee_overrides: [
            {
              symbol: 'USDC/USDT',
              instrument: 'spot',
              maker_bps: 0,
              taker_bps: 0,
              origin: 'exchange_api',
            },
            {
              symbol: 'BTC/USDT',
              instrument: 'perp',
              maker_bps: 2,
              taker_bps: 4.8,
              origin: 'fill_harvested',
            },
          ],
        }}
        apiConfig={{ apiOrigin: '', token: null }}
        onToast={vi.fn()} onSaved={vi.fn()} onClose={vi.fn()}
      />
    );
    expect(screen.getByText('VIP0 基线 · 已成交校准 1 币对')).toBeTruthy();
    expect(screen.getByText('币对专属与成交校准费率 (2)')).toBeTruthy();
    expect(screen.getByText('API 精准')).toBeTruthy();
    expect(screen.getByText('成交回执校准')).toBeTruthy();
    expect(screen.getByText('0 / 0 bps')).toBeTruthy();
    expect(screen.getByText('2 / 4.8 bps')).toBeTruthy();
  });
});

describe('实盘运行看板策略标识', () => {
  it('无持仓时按快照显示唯一启用实例，打开正确详情，停用或断开后移除旧名称', () => {
    const inspect = vi.fn();
    const instances = Array.from({ length: 5 }, (_, index) => ({
      instance_id: `live-${index}`, name: `实盘策略 ${index}`, enabled: index === 3,
      status_code: index === 3 ? 'running' : 'manually_stopped',
    }));
    const board = (rows?: InstanceLiveMonitorView[]) => (
      <I18nProvider>
        <LiveMonitorPage state={rows ? { positions: [], live_strategies: rows } : null} apiConfig={{ apiOrigin: '', token: null }}
          onToast={vi.fn()} onRefresh={vi.fn()} onRequestConfirm={vi.fn()} onOpenStrategyDetail={inspect} />
      </I18nProvider>
    );
    const { rerender } = render(board(instances));
    expect(screen.getByText('1 / 5 已启用')).toBeTruthy();
    expect(screen.getByText('实盘运行中').hasAttribute('title')).toBe(false);
    expect(screen.queryByText('实盘策略 0')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '实盘策略 3' }));
    expect(inspect).toHaveBeenCalledWith('live-3');

    rerender(board([{ ...instances[3], status_code: 'risk_suspended', status_reason_zh: '账户杠杆冲突' }]));
    expect(screen.getByText('风控挂起').title).toBe('账户杠杆冲突');
    expect(screen.queryByText('实盘运行中')).toBeNull();
    rerender(board([instances[0]]));
    expect(screen.getByText('0 / 1 已启用')).toBeTruthy();
    expect(screen.queryByText('实盘策略 3')).toBeNull();
    rerender(board(instances));
    rerender(board());
    expect(screen.queryByRole('group', { name: '已启用的实盘策略' })).toBeNull();
  });

  it('区分执行状态、节点心跳与配置开关，未确认时不显示实盘运行中', () => {
    const instance = { instance_id: 'live-1', name: '费率差', enabled: true, node_online: true };
    const status = (fields: Partial<InstanceLiveMonitorView>) => resolveStrategyStatusPresentation({ ...instance, ...fields }, {});
    expect(status({}).code).toBe('unconfirmed');
    expect(status({ status_code: 'unknown' }).code).toBe('unconfirmed');
    expect(status({ status_code: 'paused_new_orders' }).code).toBe('draining');
    expect(status({ status_code: 'running_guarded' }).code).toBe('running_guarded');
    expect(status({ status_code: 'running', node_online: false }).code).toBe('node_offline');
    expect(status({ status_code: 'running', stage: 'shadow_paper' }).code).toBe('paper_mode');
    expect(status({ status_code: 'running', loss_guard_tripped: true }).code).toBe('loss_tripped');
    const paused = status({
      status_code: 'paused_new_orders',
      status_reason_zh: '未绑定实盘模型封条',
      status_resolution_zh: '请点击「仅停用策略」并在列表中删除',
    });
    expect(paused.reason).toBe('未绑定实盘模型封条');
    expect(paused.resolution).toBe('请点击「仅停用策略」并在列表中删除');
    expect(status({ status_code: 'running' }).resolution).toBeNull();
  });
});

describe('实盘运行看板历史仓位', () => {
  it('隔离在途和历史操作，保留同币对组合与单腿各自的数量和盈亏', () => {
    const hedge = {
      id: 'open', exchange: 'binance', short_exchange: 'bybit', symbol: 'BTC/USDT', base_qty: '0.0010', status: 'open',
    } as const;
    const archived = {
      uid: 'single', symbol: 'ETH/USDT', exchange: 'bybit', direction: 'SHORT', instrument: 'perp',
      closed_qty: '0.0250', closed_at_ms: 1700000030000, realized_pnl_usd: '0',
    } as const;
    const state = {
      positions: [
        hedge,
        { ...hedge, id: 'closed', symbol: archived.symbol, status: 'closed', closed_at_ms: 1700000020000,
          net_pnl_usd: '-0.125', close_reason: '价差收敛' },
        { ...hedge, id: 'unknown', symbol: 'OP/USDT', status: 'closed', closed_at_ms: null },
      ],
      exchange_ledger: { closed_positions: [archived] },
    };
    const { container } = render(
      <I18nProvider>
        <LiveMonitorPage state={state} apiConfig={{ apiOrigin: '', token: null }}
          onToast={vi.fn()} onRefresh={vi.fn()} onRequestConfirm={vi.fn()} onOpenStrategyDetail={vi.fn()} />
      </I18nProvider>
    );
    const openTab = screen.getByRole('tab', { name: /对冲持仓\s*1/ });
    expect(screen.queryByText(archived.symbol)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /历史仓位\s*3/ }));
    expect(screen.queryByText(hedge.symbol)).toBeNull();
    expect(screen.queryByRole('button', { name: /平仓|结算/ })).toBeNull();
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('0.025');
    expect(rows[0].textContent).toContain('$0.0000');
    expect(rows[1].textContent).toContain('价差收敛');
    expect(rows[1].textContent).toContain('−$0.1250');
    expect(rows[2].querySelector('td:last-child strong')?.textContent).toBe('—');
    fireEvent.change(screen.getByRole('combobox', { name: '记录来源' }), { target: { value: 'venue' } });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByText(archived.symbol)).toBeTruthy();
    fireEvent.click(openTab);
    expect(screen.getByRole('button', { name: '平仓' })).toBeTruthy();
  });
});

describe('交易所账户与密钥', () => {
  const actions = {
    apiConfig: { apiOrigin: 'http://127.0.0.1:8080', token: '' },
    onToast: vi.fn(),
    onRefresh: vi.fn(),
    onRequestConfirm: vi.fn(),
    onOpenCreateAccount: vi.fn(),
    onOpenEditAccount: vi.fn(),
  };

  // 账户池快照仅通过账户编号关联交易所，可能早于账户列表到达。
  const usage = [
    {
      account_id: 'bn-1',
      physical_identity: 'private-marker',
      duplicate_of_account_ids: ['bn-2'],
      active_instances: [{
        instance_id: 's-1',
        instance_name: '基差策略',
        target_leverage: '3',
        claimed_symbols: ['ATOM/USDT', 'ETH/USDT'],
        pause_new_orders: true,
      }],
    },
    { account_id: 'bn-2', duplicate_of_account_ids: ['bn-1'], active_instances: [] },
  ];

  it('区分未配置、模拟、未核验和过期核验', () => {
    const expired = { authenticated: true, checked_at_ms: Date.now() - 360_000 };
    expect(evaluateAccountAccessStatus({ ...testExchangeAccount, has_api_key: false }).label).toBe('未配置');
    expect(evaluateAccountAccessStatus({ ...testExchangeAccount, environment: 'local_paper' }).label).toBe('无需验证');
    expect(evaluateAccountAccessStatus(testExchangeAccount).label).toBe('待验证');
    expect(evaluateAccountAccessStatus({ ...testExchangeAccount, credential_access: expired }).label).toBe('待复查');
    expect(
      evaluateAccountAccessStatus({
        ...testExchangeAccount,
        credentials_decryptable: false,
        credential_access: { authenticated: false, checked_at_ms: Date.now() },
      }).label
    ).toBe('密钥需重存');
    expect(
      evaluateAccountAccessStatus({
        ...testExchangeAccount,
        last_verify_outcome: 'transport_unreachable',
        last_verify_error: 'operation timed out',
      }).label
    ).toBe('连接超时');
  });

  it('账户页按编号关联占用信息，切换标签和刷新快照保留核验结果', () => {
    const checked = { authenticated: true, checked_at_ms: Date.now() };
    const accounts = [
      { ...testExchangeAccount, account_id: 'bn-2', label: '备用', credential_access: { ...checked, authenticated: false } },
      { ...testExchangeAccount, credential_access: checked },
      { ...testExchangeAccount, account_id: 'bn-3', label: '受限', withdraw_permission_warning: true },
    ];
    const { rerender } = render(
      <I18nProvider>
        <AccountsPage {...actions} state={{ accounts, account_pool_usage: usage }} />
      </I18nProvider>
    );
    const verifiedRow = screen.getByText('正常').closest('tr');
    expect(verifiedRow?.textContent).toContain('****');
    expect(verifiedRow?.textContent).toContain(fmtDateTime(checked.checked_at_ms));
    expect(screen.getByText('访问异常').closest('tr')?.textContent).toContain('备用');
    expect(screen.getByText('禁提币违规阻断').closest('tr')?.textContent).toContain('受限');
    fireEvent.click(screen.getByRole('button', { name: '账户池占用' }));
    const row = screen.getByText('基差策略').closest('tr');
    expect(row?.textContent).toContain('BINANCE · bn-1');
    expect(row?.textContent).toContain('BN');
    rerender(
      <I18nProvider>
        <AccountsPage {...actions} state={{ accounts, account_pool_usage: [] }} />
      </I18nProvider>
    );
    expect(screen.getByText('暂无账户池记录')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '交易所账户 (3)' }));
    expect(screen.getByText('正常')).toBeTruthy();
  });

  it('非空账户池先到时仍可查看账户编号、占用策略与重复配置', () => {
    const { container } = render(
      <I18nProvider>
        <AccountsPage {...actions} state={{ account_pool_usage: usage }} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: '账户池占用' }));
    const [occupied, idle] = container.querySelectorAll('tbody tr');
    expect(occupied.textContent).toContain('bn-1');
    expect(occupied.textContent).toContain('基差策略');
    expect(occupied.textContent).toContain('3x');
    expect(occupied.textContent).toContain('2 个币对');
    expect(occupied.textContent).toContain('暂停新单');
    expect(occupied.textContent).toContain('bn-2');
    expect(idle.textContent).toContain('暂无占用');
    expect(container.innerHTML).not.toContain('private-marker');
    expect(container.textContent).not.toContain('配额健康');
  });
});

describe('Authoritative Admin Route, Payload, Passkey & Session Isolation Contracts', () => {
  beforeEach(() => {
    class StubWebSocket {
      public readyState = 1;
      public send = vi.fn();
      public close = vi.fn();
    }
    vi.stubGlobal('WebSocket', StubWebSocket);
  });

  it('supports Passkey login rp_id + totp_required 2-step challenge and confirms initial TOTP QR setup via POST /api/auth/totp/verify', async () => {
    const authCalls: Array<{ url: string; method: string; body: unknown; credentials?: RequestCredentials }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
      authCalls.push({ url, method: init?.method || 'GET', body, credentials: init?.credentials });
      if (url.endsWith('/api/auth/totp/verify')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            ok: true,
            token: 'totp-verified-token',
            session: {
              session_id: 'sid-totp',
              token: 'totp-verified-token',
              username: 'admin',
              display_name: 'Admin',
              role: 'super_admin',
              portal: 'admin',
              created_at_ms: Date.now(),
              expires_at_ms: Date.now() + 3600_000,
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          ok: true,
          totp_setup_required: true,
          challenge_token: 'chal-123',
          totp_setup: {
            secret_base32: 'JBSWY3DPEHPK3PXP',
            otpauth_uri: 'otpauth://totp/ArbitrageOS:admin?secret=JBSWY3DPEHPK3PXP&issuer=ArbitrageOS',
            issuer: 'ArbitrageOS',
            account_name: 'admin',
          },
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const onAuthed = vi.fn();
    const { container } = render(
      <I18nProvider>
        <AuthGate apiOrigin="http://127.0.0.1:8080" onAuthenticated={onAuthed} />
      </I18nProvider>
    );

    fireEvent.change(container.querySelector('#login-username')!, { target: { value: 'admin' } });
    fireEvent.change(container.querySelector('#login-password')!, { target: { value: 'StrongPass123!' } });
    fireEvent.click(container.querySelector('#btn-login-submit')!);

    await waitFor(() => {
      const svgEl = container.querySelector('#totp-qr-svg-wrap svg');
      expect(svgEl).not.toBeNull();
      expect(container.querySelector('#totp-qr-svg-wrap svg rect')?.getAttribute('fill')).toBe('#ffffff');
    });

    fireEvent.change(container.querySelector('#login-totp')!, { target: { value: '123456' } });
    fireEvent.submit(container.querySelector('#login-totp')!.closest('form')!);

    await waitFor(() => {
      expect(onAuthed).toHaveBeenCalledTimes(1);
      const verifyCall = authCalls.find((c) => c.url.endsWith('/api/auth/totp/verify'));
      expect(verifyCall?.method).toBe('POST');
      expect(verifyCall?.credentials).toBe('include');
      expect(verifyCall?.body).toEqual({
        challenge_token: 'chal-123',
        totp_code: '123456',
      });
      expect(authCalls.some((c) => c.url.includes('confirm-setup'))).toBe(false);
    });
  });

  it('renders LIVE badge from state.stats.execution_mode, trips & resets Kill-Switch via /api/control/circuit-breaker, keeps zero tokens in localStorage, and wipes session on API origin switch', async () => {
    localStorage.setItem(ADMIN_SESSION_STORAGE_KEY, '{"legacy":"must-be-purged"}');
    sessionStorage.setItem(
      ADMIN_SESSION_STORAGE_KEY,
      JSON.stringify({
        session: {
          session_id: 'sid-1',
          token: 'tok-secret',
          username: 'admin',
          display_name: 'Super Admin',
          role: 'super_admin',
          portal: 'admin',
          created_at_ms: Date.now(),
          expires_at_ms: Date.now() + 3600_000,
        },
        permissions: {
          can_access_admin: true,
          can_access_desk: true,
          can_manage_accounts_and_users: true,
          can_edit_risk_ceilings: true,
          can_trade_or_edit_strategies: true,
          can_mutate_anything: true,
        },
      })
    );

    let breakerActive = false;
    const calls: Array<{ url: string; method: string; body: unknown; auth: string | null }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers || {});
        const body =
          typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
        calls.push({
          url,
          method: init?.method || 'GET',
          body,
          auth: headers.get('Authorization'),
        });

        const jsonResp = (data: unknown) => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => data,
        });

        if (url.endsWith('/api/auth/me')) {
          return jsonResp({
            ok: true,
            authenticated: true,
            session_id: 'sid-1',
            username: 'admin',
            display_name: 'Super Admin',
            role: 'super_admin',
            portal: 'admin',
            expires_at_ms: Date.now() + 3600_000,
            permissions: {
              can_access_admin: true,
              can_access_desk: true,
              can_manage_accounts_and_users: true,
              can_edit_risk_ceilings: true,
              can_trade_or_edit_strategies: true,
              can_mutate_anything: true,
            },
          });
        }
        if (url.endsWith('/api/auth/ws-ticket')) {
          return jsonResp({ ok: true, ticket: 'tkt-1' });
        }
        if (url.endsWith('/api/control/circuit-breaker')) {
          breakerActive = (body as { action?: string })?.action === 'trip';
          return jsonResp({ ok: true, circuit_breaker_active: breakerActive });
        }
        return jsonResp({
          persistent_sql: true,
          stats: { execution_mode: 'live', config_version: 7, uptime_secs: 120 },
          risk: { circuit_breaker_active: breakerActive },
          fleet: { online_workers_count: 2 },
        });
      })
    );

    const { container } = render(
      <I18nProvider>
        <App />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(localStorage.getItem(ADMIN_SESSION_STORAGE_KEY)).toBeNull();
      expect(container.querySelector('#mode-pill')?.textContent).toContain('LIVE');
      expect(container.querySelector('#btn-kill-switch')).not.toBeNull();
    });

    // Trip Kill-Switch
    fireEvent.click(container.querySelector('#btn-kill-switch')!);
    await waitFor(() => {
      expect(container.querySelector('#btn-confirm-accept')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('#btn-confirm-accept')!);

    await waitFor(() => {
      const tripCall = calls.find((c) => c.url.endsWith('/api/control/circuit-breaker'));
      expect(tripCall?.method).toBe('POST');
      expect(tripCall?.body).toEqual({
        action: 'trip',
        reason: 'Operator manual emergency stop',
      });
      expect(container.querySelector('#btn-reset-breaker')).not.toBeNull();
    });

    // Reset Kill-Switch
    fireEvent.click(container.querySelector('#btn-reset-breaker')!);
    await waitFor(() => {
      expect(container.querySelector('#btn-confirm-accept')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('#btn-confirm-accept')!);

    await waitFor(() => {
      const resetCall = calls
        .filter((c) => c.url.endsWith('/api/control/circuit-breaker'))
        .find((c) => (c.body as { action?: string })?.action === 'reset');
      expect(resetCall?.body).toEqual({ action: 'reset' });
    });

    // Switch API Origin -> must immediately wipe active Bearer session & return to AuthGate!
    fireEvent.click(screen.getByTitle(/配置管控面后端 Origin/));
    const originInput = screen.getByPlaceholderText('https://control.example.com');
    fireEvent.change(originInput, { target: { value: 'https://other-control.example.com' } });
    fireEvent.submit(originInput.closest('form')!);

    await waitFor(() => {
      expect(container.querySelector('#auth-gate')).not.toBeNull();
      expect(localStorage.getItem(ADMIN_SESSION_STORAGE_KEY)).toBeNull();
      expect(sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY)).toBeNull();
    });
    expect(
      calls.some((c) => c.url.startsWith('https://other-control.example.com') && c.auth !== null)
    ).toBe(false);
  });

  it('verifies Strategy toggle/upsert/preset, Account/Rule CAS upsert, Fleet drain/assign/policy, RBAC reset-password modal, and Config TOML { toml } payloads', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body =
          typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
        calls.push({ url, method: init?.method || 'GET', body });
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            ok: true,
            users: [
              {
                username: 'trader1',
                display_name: 'Trader One',
                role: 'quant_operator',
                enabled: true,
                totp_enabled: true,
                passkey_count: 0,
                created_at_ms: 1,
              },
            ],
            sessions: [],
            versions: [],
            logs: [],
            presets: [
              {
                template_id: 'tpl-lead-lag-maker-basis-mr',
                archetype: 'lead_lag_maker_basis_mr',
              },
            ],
          }),
        };
      })
    );

    const apiCfg = { apiOrigin: 'http://127.0.0.1:8080', token: 'adm-tok' };
    const noop = () => {};
    const autoConfirm = async () => true;

    // 1. Strategy toggle & stage CAS promotion
    const inst = {
      instance_id: 'inst-1',
      name: 'Lead Lag MR',
      archetype: 'lead_lag_maker_basis_mr' as const,
      stage: 'shadow_paper' as const,
      enabled: true,
      allocated_capital_usd: 1000,
      order_notional_usd: 50,
      min_net_spread_bps: 6.5,
      depth_tier: 'l2_top5' as const,
      symbols: ['ETH/USDT'],
      account_ids: ['bn-1'],
      target_account_ids: [],
      version: 4,
    };
    const { unmount: u1 } = render(
      <I18nProvider>
        <InstancesPage
          state={{ instances: [inst] }}
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
          onRequestConfirm={autoConfirm}
          onOpenCreateInstance={noop}
          onOpenEditInstance={noop}
          onOpenStrategyDetail={noop}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('停用'));
    await waitFor(() => {
      const toggleCall = calls.find((c) => c.url.endsWith('/api/admin/instances/inst-1/toggle'));
      expect(toggleCall?.method).toBe('POST');
      expect(toggleCall?.body).toMatchObject({ enabled: false });
    });
    u1();

    // 2. Preset instantiate (defaults safely to canary_live, $250 cap, enabled: false)
    const { unmount: u2 } = render(
      <I18nProvider>
        <WizardPage
          state={{ accounts: [] }}
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
          onRequestConfirm={autoConfirm}
          onOpenGuide={noop}
          onNavigateInstances={noop}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getAllByText('一键实例化部署')[0]);
    await waitFor(() => {
      const presetCall = calls.find((c) =>
        c.url.endsWith('/api/admin/presets/tpl-lead-lag-maker-basis-mr/instantiate')
      );
      expect(presetCall?.method).toBe('POST');
      expect(presetCall?.body).toMatchObject({
        stage: 'canary_live',
        allocated_capital_usd: 250,
        enabled: false,
      });
    });
    u2();

    // 3. Account & Rule & Instance CAS modals
    const { unmount: u3 } = render(
      <I18nProvider>
        <AccountModal
          open={true}
          editingAccount={{
            account_id: 'bn-1',
            label: 'BN Main',
            exchange: 'binance',
            environment: 'exchange_testnet',
            enabled: true,
            has_api_key: true,
            api_key_masked: '****',
            credential_access: null,
            withdraw_permission_warning: false,
            spot_enabled: true,
            perp_enabled: true,
            max_leverage: 5,
            margin_mode: 'cross',
            spot_maker_bps: 1,
            spot_taker_bps: 4,
            perp_maker_bps: -0.2,
            perp_taker_bps: 3.5,
            order_rate_limit_per_sec: 10,
            query_rate_limit_per_sec: 20,
            ws_user_stream_enabled: true,
            version: 6,
          }}
          apiConfig={apiCfg}
          onToast={noop}
          onSaved={noop}
          onClose={noop}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('保存账户'));
    await waitFor(() => {
      const accCall = calls.find((c) => c.url.endsWith('/api/admin/accounts?mode=edit'));
      expect(accCall?.method).toBe('PUT');
      expect(accCall?.body).toMatchObject({
        account_id: 'bn-1',
        environment: 'exchange_testnet',
        perp_maker_bps: -0.2,
        expected_version: 6,
      });
    });
    u3();

    const { unmount: u4 } = render(
      <I18nProvider>
        <RuleModal
          open={true}
          editingRule={{
            symbol: 'SOL/USDT',
            enabled: true,
            category_tag: 'major',
            spot_account_ids: ['bn-1'],
            perp_account_ids: ['bn-1'],
            blocked_directions: [],
            version: 3,
          }}
          accounts={[]}
          apiConfig={apiCfg}
          onToast={noop}
          onSaved={noop}
          onClose={noop}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('保存规则'));
    await waitFor(() => {
      const ruleCall = calls.find((c) => c.url.endsWith('/api/admin/rules?mode=edit'));
      expect(ruleCall?.method).toBe('PUT');
      expect(ruleCall?.body).toMatchObject({
        symbol: 'SOL/USDT',
        category_tag: 'major',
        expected_version: 3,
      });
    });
    u4();

    const { unmount: u4b } = render(
      <I18nProvider>
        <InstanceModal
          open={true}
          editingInstance={inst}
          accounts={[]}
          apiConfig={apiCfg}
          onToast={noop}
          onSaved={noop}
          onClose={noop}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('保存策略实例'));
    await waitFor(() => {
      const instCall = calls.find((c) => c.url.endsWith('/api/admin/instances?mode=edit'));
      expect(instCall?.method).toBe('PUT');
      expect(instCall?.body).toMatchObject({
        instance_id: 'inst-1',
        expected_version: 4,
      });
    });
    u4b();

    // 4. Fleet drain, placement assign & cluster PUT shards
    const { unmount: u5 } = render(
      <I18nProvider>
        <FleetNodesPage
          state={{
            fleet: {
              nodes: [
                {
                  node_id: 'tyo-01',
                  region: 'ap-northeast-1',
                  status: 'online',
                  draining: false,
                  node_lease_epoch: 2,
                  assigned_instance_ids: ['inst-1'],
                  last_heartbeat_ms: Date.now(),
                },
              ],
            },
          }}
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
          onRequestConfirm={autoConfirm}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('排空维护'));
    await waitFor(() => {
      const drainCall = calls.find((c) => c.url.endsWith('/api/admin/fleet/nodes/tyo-01/drain'));
      expect(drainCall?.body).toEqual({ drain: true });
    });
    u5();

    const { unmount: u6 } = render(
      <I18nProvider>
        <PlacementPage
          state={{
            fleet: {
              nodes: [
                {
                  node_id: 'tyo-01',
                  region: 'ap-northeast-1',
                  status: 'online',
                  node_lease_epoch: 2,
                  assigned_instance_ids: [],
                  last_heartbeat_ms: 1,
                },
              ],
              assignments: [
                {
                  instance_id: 'inst-1',
                  assigned_node_id: 'sg-01',
                  lease_epoch: 1,
                  placement_policy: 'latency_affinity',
                },
              ],
            },
          }}
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
        />
      </I18nProvider>
    );
    fireEvent.change(screen.getByDisplayValue('自动按最低 RTT 就近分配'), {
      target: { value: 'tyo-01' },
    });
    await waitFor(() => {
      const assignCall = calls.find((c) => c.url.endsWith('/api/admin/fleet/assign'));
      expect(assignCall?.body).toEqual({
        instance_id: 'inst-1',
        placement_policy: 'manual_pin',
        target_node_id: 'tyo-01',
      });
    });
    u6();

    const { unmount: u7 } = render(
      <I18nProvider>
        <ClusterShardsPage
          state={{ cluster: { worker_shards_count: 4 } }}
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
          onRequestConfirm={autoConfirm}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('调整分片数'));
    await waitFor(() => {
      const shardCall = calls.find((c) => c.url.endsWith('/api/admin/cluster/shards'));
      expect(shardCall?.method).toBe('PUT');
      expect(shardCall?.body).toEqual({ worker_shards: 4 });
    });
    u7();

    // 5. RBAC Reset-Password accessible modal (>= 10 chars)
    const { container: usersContainer, unmount: u8 } = render(
      <I18nProvider>
        <UsersSessionsPage
          apiConfig={apiCfg}
          onToast={noop}
          onRequestConfirm={autoConfirm}
        />
      </I18nProvider>
    );
    await waitFor(() => {
      expect(screen.getByText('重置密码')).not.toBeNull();
    });
    fireEvent.click(screen.getByText('重置密码'));
    await waitFor(() => {
      expect(usersContainer.querySelector('#modal-reset-password')).not.toBeNull();
    });
    fireEvent.change(usersContainer.querySelector('#reset-pwd-input')!, {
      target: { value: 'NewStrongPass99!' },
    });
    fireEvent.change(usersContainer.querySelector('#reset-pwd-confirm')!, {
      target: { value: 'NewStrongPass99!' },
    });
    fireEvent.click(usersContainer.querySelector('#btn-confirm-reset-pwd')!);
    await waitFor(() => {
      const resetPwdCall = calls.find((c) =>
        c.url.endsWith('/api/admin/users/trader1/reset-password')
      );
      expect(resetPwdCall?.method).toBe('POST');
      expect(resetPwdCall?.body).toEqual({ new_password: 'NewStrongPass99!' });
    });
    u8();

    // 6. Config TOML import with exact { toml } key
    const { container: cfgContainer, unmount: u9 } = render(
      <I18nProvider>
        <ConfigAuditPage
          apiConfig={apiCfg}
          onToast={noop}
          onRefresh={noop}
          onRequestConfirm={autoConfirm}
        />
      </I18nProvider>
    );
    fireEvent.change(cfgContainer.querySelector('#toml-import-textarea')!, {
      target: { value: 'execution_mode = "live"\n' },
    });
    fireEvent.click(cfgContainer.querySelector('#btn-import-toml')!);
    await waitFor(() => {
      const tomlCall = calls.find((c) => c.url.endsWith('/api/admin/config/import-toml'));
      expect(tomlCall?.method).toBe('POST');
      expect(tomlCall?.body).toEqual({ toml: 'execution_mode = "live"\n' });
    });
    u9();
  });

  it('virtualizes 400-row tables inside a bounded scroll container and coalesces Zustand WS bursts', async () => {
    const items = Array.from({ length: 400 }, (_, i) => ({
      id: `row-${i}`,
      symbol: `SYM${i}/USDT`,
    }));
    const { container } = render(
      <VirtualTable
        items={items}
        colSpan={2}
        emptyMessage="Empty"
        renderHeader={() => (
          <tr>
            <th>ID</th>
            <th>Symbol</th>
          </tr>
        )}
        getRowKey={(it) => it.id}
        renderRowCells={(it) => (
          <>
            <td>{it.id}</td>
            <td>{it.symbol}</td>
          </>
        )}
      />
    );
    const wrap = container.querySelector('.table-wrap--virtual') as HTMLElement | null;
    expect(wrap).not.toBeNull();
    expect(wrap?.style.overflowY).toBe('auto');

    const mountedRows = container.querySelectorAll('tbody tr[data-index]');
    expect(mountedRows.length).toBeGreaterThan(0);
    expect(mountedRows.length).toBeLessThan(45);

    enqueueCoalescedAdminWsFrame({ stats: { config_version: 10, execution_mode: 'live' } });
    enqueueCoalescedAdminWsFrame({ _partial: true, stats: { trades_filled: 42 } });
    await waitFor(() => {
      const snap = useAdminTelemetryStore.getState().snapshot;
      expect(snap?.stats?.config_version).toBe(10);
      expect(snap?.stats?.execution_mode).toBe('live');
      expect(snap?.stats?.trades_filled).toBe(42);
    });
  });

  it('enforces WS { op: "subscribe", view } protocol, > 6,000ms WS staleness watchdog, and monotonic HTTP vs WS snapshot guard', async () => {
    expect(JSON.parse(buildAdminWsSubscribeFrame('adm-overview'))).toEqual({
      op: 'subscribe',
      view: 'adm-overview',
    });
    expect(WS_FRAME_STALE_TIMEOUT_MS).toBe(6_000);

    // Monotonic snapshot guard: slow HTTP /api/state (ts=1000, config_version=2) must NOT overwrite newer WS state (ts=2000, config_version=3)
    const store = useAdminTelemetryStore.getState();
    store.resetTelemetry();
    const requestWsSeq = useAdminTelemetryStore.getState().wsSeq;
    const requestStartedAtMs = Date.now() - 500;
    store.applyMergedFrame({
      timestamp_ms: 2_000,
      stats: { execution_mode: 'live', config_version: 3, trades_filled: 88 },
    });
    store.applyFullSnapshot(
      {
        timestamp_ms: 1_000,
        stats: { execution_mode: 'paper', config_version: 2, trades_filled: 5 },
        accounts: [testExchangeAccount],
      },
      { requestWsSeq, requestStartedAtMs }
    );
    const guarded = useAdminTelemetryStore.getState().snapshot;
    expect(guarded?.stats?.execution_mode).toBe('live');
    expect(guarded?.stats?.config_version).toBe(3);
    expect(guarded?.stats?.trades_filled).toBe(88);
    expect(guarded?.accounts).toHaveLength(1); // Backfilled missing slice without reverting stats!

    // WS subscribe frame & > 6,000ms staleness watchdog test
    vi.useFakeTimers();
    const createdSockets: Array<{
      url: string;
      sent: string[];
      closed: boolean;
      onopen: (() => void) | null;
      onmessage: ((ev: { data: string }) => void) | null;
      onclose: (() => void) | null;
    }> = [];
    class WatchdogMockWs {
      public readyState = 1;
      public sent: string[] = [];
      public closed = false;
      public onopen: (() => void) | null = null;
      public onmessage: ((ev: { data: string }) => void) | null = null;
      public onclose: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      constructor(public url: string) {
        createdSockets.push(this);
      }
      send(frame: string) {
        this.sent.push(frame);
      }
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal('WebSocket', WatchdogMockWs);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ ok: true, authenticated: true, ticket: 'ws-tkt-99', stats: { execution_mode: 'paper' } }),
      }))
    );
    sessionStorage.setItem(
      ADMIN_SESSION_STORAGE_KEY,
      JSON.stringify({
        session: {
          session_id: 'sid-ws',
          token: 'tok-ws',
          username: 'admin',
          display_name: 'Admin',
          role: 'super_admin',
          portal: 'admin',
          created_at_ms: Date.now(),
          expires_at_ms: Date.now() + 3600_000,
        },
        permissions: null,
      })
    );

    const { container } = render(
      <I18nProvider>
        <App />
      </I18nProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(createdSockets.length).toBeGreaterThanOrEqual(1);
    const sock = createdSockets[0];
    act(() => {
      sock.onopen?.();
    });
    expect(JSON.parse(sock.sent[0])).toEqual({ op: 'subscribe', view: 'adm-overview' });
    expect(container.querySelector('#ws-pill')?.textContent).toBe('已连接');

    // Advance > 6,000ms with zero WS frames -> watchdog marks status 'stale' and closes dead socket!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_500);
    });
    expect(sock.closed).toBe(true);
    expect(container.querySelector('#ws-pill')?.textContent).toBe('数据已过期');
  });

  it('supports canonical Rust WebAuthn options.publicKey and __ARB_RUNTIME_CONFIG__.controlPlaneOrigin + Vite 5173 dev port', async () => {
    const getCredMock = vi.fn(async () => ({
      id: 'cred-1',
      rawId: new Uint8Array([1, 2, 3, 4]).buffer,
      response: {
        authenticatorData: new Uint8Array([9, 8, 7]).buffer,
        clientDataJSON: new Uint8Array([6, 5, 4]).buffer,
        signature: new Uint8Array([3, 2, 1]).buffer,
      },
    }));
    const createCredMock = vi.fn(async () => ({
      id: 'cred-2',
      rawId: new Uint8Array([4, 3, 2, 1]).buffer,
      response: {
        clientDataJSON: new Uint8Array([1, 1, 1]).buffer,
        attestationObject: new Uint8Array([2, 2, 2]).buffer,
        getPublicKey: () => new Uint8Array(91).fill(7).buffer,
        getAuthenticatorData: () => new Uint8Array(37).fill(5).buffer,
      },
    }));
    vi.stubGlobal('PublicKeyCredential', class MockPublicKeyCredential {});
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: { get: getCredMock, create: createCredMock },
    });

    const loginRes = await invokeBrowserPasskeyLogin({
      challenge_id: 'ch-login-1',
      publicKey: {
        challenge: bytesToBase64Url(new Uint8Array([10, 20, 30])),
        rpId: 'localhost',
        timeout: 60000,
        userVerification: 'preferred',
        allowCredentials: [{ type: 'public-key', id: bytesToBase64Url(new Uint8Array([1, 2, 3, 4])) }],
      },
    });
    expect(loginRes.challenge_id).toBe('ch-login-1');
    expect(getCredMock).toHaveBeenCalledTimes(1);

    const regRes = await invokeBrowserPasskeyRegistration(
      {
        challenge_id: 'ch-reg-1',
        publicKey: {
          challenge: bytesToBase64Url(new Uint8Array([40, 50, 60])),
          rp: { name: 'ArbitrageOS', id: 'localhost' },
          user: { id: bytesToBase64Url(new Uint8Array([7, 7])), name: 'admin', displayName: 'Admin' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      },
      'YubiKey 5C'
    );
    expect(regRes.challenge_id).toBe('ch-reg-1');
    expect(regRes.label).toBe('YubiKey 5C');

    // Runtime config key alignment: window.__ARB_RUNTIME_CONFIG__.controlPlaneOrigin
    window.__ARB_RUNTIME_CONFIG__ = { controlPlaneOrigin: 'https://cp.arbitrageos.com' };
    expect(computeDefaultAdminApiOrigin()).toBe('https://cp.arbitrageos.com');
    const writeScript = fs.readFileSync(path.join(ROOT, 'scripts/write-runtime-config.mjs'), 'utf8');
    expect(writeScript).toContain('__ARB_RUNTIME_CONFIG__');
    expect(writeScript).toContain('controlPlaneOrigin');
  });

  it('verifies all remediated Rust endpoints, RBAC roles, LossProtectionAction, Account credential warnings, Wizard auto_graph_triangular, DTO leg_results, single-leg reconciliation math, fail-closed UI, and ConfirmActionModal', async () => {
    // 1. Single-leg notional reconciliation math & account_id scoping
    const okxMatched = reconcileLivePositions(
      [
        {
          id: 'okx-h1',
          status: 'open',
          symbol: 'ETH/USDT',
          exchange: 'binance',
          account_id: 'bn-sub-a',
          short_exchange: 'okx',
          short_account_id: 'okx-sub-1',
          long_instrument: 'spot',
          base_qty: '1.0',
          notional_usd: '3000',
        },
        {
          id: 'okx-h2-unfunded-sub',
          status: 'open',
          symbol: 'ETH/USDT',
          exchange: 'binance',
          account_id: 'bn-sub-b',
          short_exchange: 'okx',
          short_account_id: 'okx-sub-2',
          long_instrument: 'spot',
          base_qty: '1.0',
          notional_usd: '3000',
        },
      ],
      [
        { exchange: 'binance', account_id: 'bn-sub-a', spot_balances: { ETH: '1.0' } },
        { exchange: 'binance', account_id: 'bn-sub-b', spot_balances: { ETH: '0' } },
      ],
      {
        last_synced_at_ms: 100,
        positions: [
          // OKX reports 10 contracts (0.1 ETH/contract) -> single-leg notional_usd = $3000 (100% matched!)
          {
            exchange: 'okx',
            account_id: 'okx-sub-1',
            symbol: 'ETH/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '10',
            mark_price: '3000',
            notional_usd: '3000',
            margin_used_usd: '600',
          },
          // Half-filled 50% leg ($1500 vs expected $3000) MUST be flagged as Qty drift, NEVER Verified!
          {
            exchange: 'okx',
            account_id: 'okx-sub-2',
            symbol: 'ETH/USDT',
            instrument: 'perp',
            direction: 'SHORT',
            quantity: '5',
            mark_price: '3000',
            notional_usd: '1500',
            margin_used_usd: '300',
          },
        ],
      },
      true
    );
    expect(okxMatched.groups[0].legs[0].check).toEqual(['positive', 'Spot verified']);
    expect(okxMatched.groups[0].legs[1].check).toEqual(['positive', 'Verified']);
    // Sub-account bn-sub-b has 0 ETH (must not steal bn-sub-a's 1.0 ETH!) and half-filled OKX leg is Qty drift!
    expect(okxMatched.groups[1].legs[0].check).toEqual(['warning', 'Spot shortfall']);
    expect(okxMatched.groups[1].legs[1].check).toEqual(['warning', 'Qty drift']);

    // 2. Fail-closed unhydrated TopToolbar & OverviewPage + RBAC Kill-Switch reset gating
    const { container: unhydContainer, unmount: uUnhyd } = render(
      <I18nProvider>
        <TopToolbar
          session={{
            session_id: 's-q',
            token: 't',
            username: 'quant1',
            display_name: 'Quant Op',
            role: 'quant_operator',
            portal: 'admin',
            created_at_ms: 1,
            expires_at_ms: Date.now() + 99_000,
          }}
          permissions={{
            can_access_admin: true,
            can_access_desk: true,
            can_manage_accounts_and_users: false,
            can_edit_risk_ceilings: false,
            can_trade_or_edit_strategies: true,
            can_mutate_anything: true,
          }}
          onOpenGlobalStatus={() => {}}
          wsStatus="connecting"
          state={null}
          apiOrigin=""
          onChangeApiOrigin={() => {}}
          onTripCircuitBreaker={() => {}}
          onResetCircuitBreaker={() => {}}
          onOpenPasskeys={() => {}}
          onLogout={() => {}}
        />
        <OverviewPage state={null} onNavigate={() => {}} />
      </I18nProvider>
    );
    expect(unhydContainer.querySelector('#mode-pill')?.textContent).toContain('同步中 (UNSYNCED)');
    expect(unhydContainer.querySelector('#mode-pill')?.textContent).not.toContain('PAPER');
    expect(unhydContainer.querySelector('#view-adm-overview')?.textContent).not.toContain('$0.00');
    uUnhyd();

    // 3. ConfirmActionModal Escape dismissal & Cancel auto-focus
    const onResolve = vi.fn();
    const { container: confirmContainer, unmount: uConfirm } = render(
      <I18nProvider>
        <ConfirmActionModal
          dialog={{
            title: '高危操作确认',
            message: '确定执行吗？',
            consequence: '不可逆实盘影响',
            confirmLabel: '确认平仓',
            danger: true,
          }}
          onResolve={onResolve}
        />
      </I18nProvider>
    );
    expect(confirmContainer.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(document.activeElement?.id).toBe('btn-confirm-cancel');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onResolve).toHaveBeenCalledWith(false);
    uConfirm();

    // 4. AccountModal credential verify failures & Zero-Withdrawal-Key block warning
    let credReport = {
      exchange: 'binance',
      environment: 'mainnet',
      authenticated: false,
      spot_ready: false,
      perp_ready: false,
      withdraw_enabled_warning: false,
      latency_ms: 45,
      balance_summary: '',
      balances: {},
      summary: 'Auth failed',
      detail: 'Invalid API-key, IP, or permissions for action',
      error: 'Invalid API-key, IP, or permissions for action',
    };
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
        calls.push({ url, method: init?.method || 'GET', body });
        const jsonResp = (data: unknown) => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => data,
        });
        if (url.endsWith('/api/admin/accounts/test-credentials')) {
          return jsonResp({ ok: true, report: credReport });
        }
        if (url.endsWith('/api/admin/catalog')) {
          return jsonResp({
            specs: [
              {
                exchange: 'binance',
                instrument: 'perp',
                symbol: 'BTC/USDT',
                price_tick: '0.1',
                qty_step: '0.001',
                min_qty: '0.001',
                min_notional_usd: '5',
                deposit_enabled: true,
                withdraw_enabled: true,
              },
            ],
            venue_sync_statuses: [
              {
                exchange: 'binance',
                spot_pairs_count: 120,
                perp_pairs_count: 85,
                coins_count: 90,
                last_sync_ms: 1700000000000,
              },
            ],
          });
        }
        if (url.endsWith('/api/admin/config')) {
          return jsonResp({
            ok: true,
            version: 9,
            toml_raw: 'execution_mode = "paper"\nfeed_mode = "hybrid_auto"\n',
            config: {
              execution_mode: 'paper',
              feed_mode: 'hybrid_auto',
              symbols: ['BTC/USDT', 'ETH/USDT'],
              exchanges: {
                binance: { enabled: true, spot_ws_url: 'wss://b', perp_ws_url: 'wss://bp', spot_rest_url: 'https://b', perp_rest_url: 'https://bp', maker_fee_bps: 2, taker_fee_bps: 5, perp_taker_fee_bps: 4 },
                okx: { enabled: true, spot_ws_url: 'wss://o', perp_ws_url: 'wss://op', spot_rest_url: 'https://o', perp_rest_url: 'https://op', maker_fee_bps: 2, taker_fee_bps: 5, perp_taker_fee_bps: 4 },
                bybit: { enabled: true, spot_ws_url: 'wss://by', perp_ws_url: 'wss://byp', spot_rest_url: 'https://by', perp_rest_url: 'https://byp', maker_fee_bps: 2, taker_fee_bps: 5, perp_taker_fee_bps: 4 },
                astralx: { enabled: true, spot_ws_url: 'wss://a', perp_ws_url: 'wss://ap', spot_rest_url: 'https://a', perp_rest_url: 'https://ap', maker_fee_bps: 2, taker_fee_bps: 5, perp_taker_fee_bps: 4 },
                hotcoin: { enabled: true, spot_ws_url: 'wss://h', perp_ws_url: 'wss://hp', spot_rest_url: 'https://h', perp_rest_url: 'https://hp', maker_fee_bps: 2, taker_fee_bps: 5, perp_taker_fee_bps: 4 },
                hyperliquid: { enabled: true, spot_ws_url: 'wss://hl', perp_ws_url: 'wss://hlp', spot_rest_url: 'https://hl', perp_rest_url: 'https://hlp', maker_fee_bps: 1.5, taker_fee_bps: 7, perp_taker_fee_bps: 4.5 },
              },
              strategies: {
                spatial: { enabled: true, min_net_spread_bps: 5, target_notional_usd: 100, slippage_buffer_bps: 1, min_depth_coverage_ratio: 1.5, inventory_skew_bias_bps: 1.8, symbols: ['BTC/USDT'] },
                funding: { enabled: true, min_funding_rate_bps: 2, min_annualized_yield_pct: 15, auto_exit_annualized_yield_pct: 5, max_adverse_basis_bps: 10, target_notional_usd: 200, max_open_positions: 6, symbols: ['BTC/USDT'] },
                triangular: { enabled: true, min_net_profit_bps: 6, target_notional_usd: 100, cycles: [] },
                dislocation: { enabled: true, max_anchor_divergence_bps: 25, min_dislocation_bps: 160, max_dislocation_bps: 1200, target_notional_usd: 200, hedge_with_anchor_perp: true, symbols: ['BTC/USDT'] },
              },
              risk: {
                max_order_notional_usd: 250,
                max_total_exposure_usd: 3000,
                max_daily_drawdown_usd: 450,
                max_inventory_skew_pct: 75,
                max_book_staleness_ms: 2500,
                max_consecutive_failures: 3,
                cooldown_ms_per_route: 500,
                simulated_leg_failure_rate: 0,
              },
              alerts: {
                enabled: true,
                feishu_webhook_url: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc',
                slack_webhook_url: 'https://hooks.slack.com/services/T/B/X',
                telegram_bot_token: '',
                telegram_chat_id: '10001',
                notify_on_rollback: true,
                notify_on_circuit_breaker: true,
                notify_on_skew: false,
              },
            },
          });
        }
        if (url.endsWith('/api/admin/instances')) {
          return jsonResp({ presets: [] });
        }
        return jsonResp({ ok: true, versions: [], logs: [] });
      })
    );

    const apiCfg = { apiOrigin: 'http://127.0.0.1:8080', token: 'adm-tok' };
    const toasts: Array<{ msg: string; isError?: boolean }> = [];
    const pushToast = (msg: string, isError?: boolean) => toasts.push({ msg, isError });
    const confirmRequests: Array<{ title: string; consequence?: string }> = [];
    const recordConfirm = async (opts: { title: string; consequence?: string }) => {
      confirmRequests.push({ title: opts.title, consequence: opts.consequence });
      return true;
    };

    const { container: accModalEl, unmount: uAcc } = render(
      <I18nProvider>
        <AccountModal
          open={true}
          editingAccount={null}
          apiConfig={apiCfg}
          onToast={pushToast}
          onSaved={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('测试凭据与时钟偏移'));
    await waitFor(() => {
      expect(accModalEl.querySelector('#account-verify-error')?.textContent).toContain('Invalid API-key');
      expect(toasts).toHaveLength(0);
    });

    credReport = {
      ...credReport,
      authenticated: true,
      withdraw_enabled_warning: true,
      summary: 'Connected with withdraw scope',
    };
    fireEvent.click(screen.getByText('测试凭据与时钟偏移'));
    await waitFor(() => {
      expect(accModalEl.querySelector('#account-withdraw-warning')?.textContent).toContain(
        'Zero-Withdrawal-Key'
      );
      expect(toasts).toHaveLength(0);
    });
    uAcc();

    // 4b. Regression: editing local_paper account normalizes credentialed account to mainnet,
    // and typing API key on unconfigured local_paper account auto-switches dropdown to mainnet.
    calls.length = 0;
    const { container: paperKeyEl, unmount: uPaperKey } = render(
      <I18nProvider>
        <AccountModal
          open={true}
          editingAccount={{
            account_id: 'astralx-sim',
            label: 'AstralX',
            exchange: 'astralx',
            environment: 'local_paper',
            enabled: true,
            has_api_key: true,
            api_key_masked: 'LCc****gfR',
            credential_access: null,
            withdraw_permission_warning: false,
            spot_enabled: true,
            perp_enabled: true,
            max_leverage: 5,
            margin_mode: 'cross',
            spot_maker_bps: 2,
            spot_taker_bps: 5,
            perp_maker_bps: 1.5,
            perp_taker_bps: 5,
            order_rate_limit_per_sec: 10,
            query_rate_limit_per_sec: 20,
            ws_user_stream_enabled: true,
            version: 1,
          }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onSaved={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>
    );
    const envSelect1 = paperKeyEl.querySelector('select') as HTMLSelectElement;
    // Note: first select is exchange, second is environment
    const allSelects1 = paperKeyEl.querySelectorAll('select');
    const envSel1 = allSelects1[1] as HTMLSelectElement;
    expect(envSelect1).toBeTruthy();
    expect(envSel1.value).toBe('mainnet');
    fireEvent.click(screen.getByText('保存账户'));
    await waitFor(() => {
      const saveCall = calls.find((c) => c.url.endsWith('/api/admin/accounts?mode=edit'));
      expect(saveCall?.body).toMatchObject({ account_id: 'astralx-sim', environment: 'mainnet' });
    });
    uPaperKey();

    calls.length = 0;
    const { container: paperEmptyEl, unmount: uPaperEmpty } = render(
      <I18nProvider>
        <AccountModal
          open={true}
          editingAccount={{
            account_id: 'bybit-sim',
            label: 'Bybit',
            exchange: 'bybit',
            environment: 'local_paper',
            enabled: true,
            has_api_key: false,
            api_key_masked: '',
            credential_access: null,
            withdraw_permission_warning: false,
            spot_enabled: true,
            perp_enabled: true,
            max_leverage: 5,
            margin_mode: 'cross',
            spot_maker_bps: 2,
            spot_taker_bps: 5,
            perp_maker_bps: 2,
            perp_taker_bps: 5.5,
            order_rate_limit_per_sec: 10,
            query_rate_limit_per_sec: 20,
            ws_user_stream_enabled: true,
            version: 1,
          }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onSaved={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>
    );
    const envSel2 = paperEmptyEl.querySelectorAll('select')[1] as HTMLSelectElement;
    expect(envSel2.value).toBe('local_paper');
    const keyInput = screen.getByLabelText('API Key') as HTMLInputElement;
    fireEvent.change(keyInput, { target: { value: 'new-bybit-key' } });
    expect(envSel2.value).toBe('mainnet');
    fireEvent.click(screen.getByText('保存账户'));
    await waitFor(() => {
      const saveCall = calls.find((c) => c.url.endsWith('/api/admin/accounts?mode=edit'));
      expect(saveCall?.body).toMatchObject({ account_id: 'bybit-sim', environment: 'mainnet' });
    });
    uPaperEmpty();

    // 5. InstanceModal stop_and_unwind / stop_only & UserCreateModal risk_officer / quant_operator
    const { container: instModalEl, unmount: uInst } = render(
      <I18nProvider>
        <InstanceModal
          open={true}
          editingInstance={null}
          accounts={[]}
          apiConfig={apiCfg}
          onToast={pushToast}
          onSaved={() => {}}
          onClose={() => {}}
        />
        <UserCreateModal
          open={true}
          apiConfig={apiCfg}
          onToast={pushToast}
          onSaved={() => {}}
          onClose={() => {}}
        />
      </I18nProvider>
    );
    expect(instModalEl.querySelector('option[value="stop_and_unwind"]')?.textContent).toBe('停止并自动平仓');
    expect(instModalEl.querySelector('option[value="stop_only"]')?.textContent).toBe(
      '仅停止开新单（保留存量持仓）'
    );
    expect(instModalEl.querySelector('option[value="close_and_stop"]')).toBeNull();
    expect(instModalEl.querySelector('option[value="risk_officer"]')).not.toBeNull();
    expect(instModalEl.querySelector('option[value="quant_operator"]')).not.toBeNull();
    expect(instModalEl.querySelector('option[value="risk_auditor"]')).toBeNull();
    uInst();

    // 6. GlobalStatusPage + AccountsPage + TreasuryPage + DailyRiskLimitsPage + AlertsWebhookPage + ConfigAuditPage
    const { unmount: uPages } = render(
      <I18nProvider>
        <GlobalStatusPage
          state={{ stats: { execution_mode: 'paper', feed_mode: 'hybrid_auto' } }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
          onTripCircuitBreaker={() => {}}
          onResetCircuitBreaker={() => {}}
        />
        <AccountsPage
          state={{ stats: { execution_mode: 'paper', feed_mode: 'hybrid_auto' }, accounts: [] }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
          onOpenCreateAccount={() => {}}
          onOpenEditAccount={() => {}}
        />
        <TreasuryPage
          state={{ treasury: { hlp_vault: { can_withdraw: true } }, accounts: [] }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
        />
        <DailyRiskLimitsPage
          state={{}}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
        />
        <AlertsWebhookPage
          state={{}}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
        />
        <ConfigAuditPage
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
        />
      </I18nProvider>
    );

    fireEvent.click(screen.getByText('LIVE 真实实盘'));
    await waitFor(() => {
      const exPut = calls.find(
        (c) =>
          c.url.endsWith('/api/admin/config/exchanges') &&
          (c.body as { execution_mode?: string })?.execution_mode === 'live'
      );
      expect(exPut?.method).toBe('PUT');
      expect(exPut?.body).toMatchObject({
        execution_mode: 'live',
        feed_mode: 'hybrid_auto',
        symbols: ['BTC/USDT', 'ETH/USDT'],
      });
    });

    fireEvent.click(screen.getByText('纯主网 WS (Live)'));
    await waitFor(() => {
      const feedPut = calls.find(
        (c) =>
          c.url.endsWith('/api/admin/config/exchanges') &&
          (c.body as { feed_mode?: string })?.feed_mode === 'live'
      );
      expect(feedPut?.method).toBe('PUT');
    });

    fireEvent.click(screen.getByText('刷新状态'));
    await waitFor(() => {
      expect(calls.some((c) => c.url.endsWith('/api/admin/treasury/hlp-vault/refresh'))).toBe(true);
    });

    fireEvent.click(screen.getByText('申购划入 HLP'));
    await waitFor(() => {
      expect(confirmRequests.some((r) => r.consequence?.includes('96 小时'))).toBe(true);
      expect(calls.some((c) => c.url.endsWith('/api/admin/treasury/hlp-vault/transfer'))).toBe(true);
    });

    fireEvent.click(screen.getByText('热更新风控限额'));
    await waitFor(() => {
      const riskPut = calls.find((c) => c.url.endsWith('/api/admin/config/risk'));
      expect(riskPut?.method).toBe('PUT');
      expect(riskPut?.body).toEqual({
        max_order_notional_usd: 250,
        max_total_exposure_usd: 3000,
        max_daily_drawdown_usd: 450,
        max_inventory_skew_pct: 75,
        max_book_staleness_ms: 2500,
        max_consecutive_failures: 3,
        cooldown_ms_per_route: 500,
        simulated_leg_failure_rate: 0,
      });
    });

    fireEvent.click(screen.getByText('保存通道配置'));
    await waitFor(() => {
      const alertsPut = calls.find((c) => c.url.endsWith('/api/admin/config/alerts'));
      expect(alertsPut?.method).toBe('PUT');
      expect(alertsPut?.body).toEqual({
        enabled: true,
        feishu_webhook_url: 'https://open.feishu.cn/open-apis/bot/v2/hook/abc',
        slack_webhook_url: 'https://hooks.slack.com/services/T/B/X',
        telegram_bot_token: '',
        telegram_chat_id: '10001',
        notify_on_rollback: true,
        notify_on_circuit_breaker: true,
        notify_on_skew: false,
        notify_on_kline_trial: true,
        notify_on_kline_screening: true,
      });
    });

    fireEvent.click(screen.getByText('同步策略引擎基线'));
    await waitFor(() => {
      const stratPut = calls.find((c) => c.url.endsWith('/api/admin/config/strategies'));
      expect(stratPut?.method).toBe('PUT');
      expect(stratPut?.body).toHaveProperty('spatial');
      expect(stratPut?.body).toHaveProperty('triangular');
    });
    uPages();

    // 7. WizardPage auto_graph_triangular cross-pair symbols + CatalogPage spot+perp count + DTO leg_results/notional_usd
    const { container: dtoEl, unmount: uDto } = render(
      <I18nProvider>
        <WizardPage
          state={{ accounts: [testExchangeAccount] }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
          onOpenGuide={() => {}}
          onNavigateInstances={() => {}}
        />
        <CatalogPage apiConfig={apiCfg} onToast={pushToast} />
        <LiveMonitorPage
          state={{
            recent_executions: [
              {
                execution_id: 'exec-dto-1',
                timestamp_ms: 1700000000000,
                strategy: 'Spatial',
                status: 'filled',
                realized_pnl_usd: '1.2500',
                total_latency_us: 4120,
                leg_results: [
                  {
                    exchange: 'binance',
                    symbol: 'ETH/USDT',
                    instrument: 'spot',
                    side: 'buy',
                    avg_fill_price: '3001.2500',
                    filled_qty: '0.5',
                    latency_us: 1850,
                  },
                ],
              },
            ],
          }}
          apiConfig={apiCfg}
          onToast={pushToast}
          onRefresh={() => {}}
          onRequestConfirm={recordConfirm}
          onOpenStrategyDetail={() => {}}
        />
        <OpportunitiesPage
          state={{
            recent_opportunities: [
              {
                id: 'opp-dto-1',
                detected_at_ms: 1700000000000,
                strategy: 'Spatial',
                algorithm: 'spatial_classic',
                route_key: 'spatial:ETH/USDT:binance->okx',
                raw_spread_bps: '9.2',
                estimated_cost_bps: '3.0',
                factor_score_bps: '6.2',
                notional_usd: '1500',
                calibrated_ev_usd: null,
              },
            ],
          }}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(dtoEl.querySelector('#view-adm-catalog')?.textContent).toContain('205');
    });

    // Switch Wizard category to Cycle & Sniper (contains auto_graph_triangular -> tpl-auto-graph-triangular)
    fireEvent.click(screen.getByText(/环路、汇率与插针/));
    expect(dtoEl.querySelector('#view-adm-wizard')?.textContent).toContain(
      'tpl-auto-graph-triangular'
    );
    const triCard = Array.from(dtoEl.querySelectorAll('#view-adm-wizard article')).find((el) =>
      el.textContent?.includes('tpl-auto-graph-triangular')
    );
    expect(triCard).not.toBeUndefined();
    const triDeployBtn = Array.from(triCard!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('一键实例化部署')
    );
    fireEvent.click(triDeployBtn!);
    await waitFor(() => {
      const createTriCall = calls.find((c) =>
        c.url.endsWith('/api/admin/instances?mode=create')
      );
      expect(createTriCall?.body).toMatchObject({
        archetype: 'auto_graph_triangular',
        stage: 'canary_live',
        allocated_capital_usd: 250,
        enabled: false,
        symbols: ['BTC/USDT', 'ETH/USDT', 'ETH/BTC', 'SOL/USDT', 'SOL/BTC'],
      });
    });

    // Verify LiveMonitorPage leg_results (avg_fill_price, latency_us, total_latency_us) & OpportunitiesPage notional_usd
    fireEvent.click(screen.getByRole('tab', { name: /成交与回滚/ }));
    expect(dtoEl.querySelector('#view-adm-live-monitor')?.textContent).toContain('3,001.2500');
    expect(dtoEl.querySelector('#view-adm-live-monitor')?.textContent).toContain('1850µs');
    expect(dtoEl.querySelector('#view-adm-live-monitor')?.textContent).toContain('4120µs');
    expect(dtoEl.querySelector('#view-adm-opportunities')?.textContent).toContain('$1,500');
    uDto();
  });

  it('submits full ScreeningRunConfig with gates on run-screening and renders leaderboard inside BacktestPage kline tab', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const mockReport = {
      run_id: 'run-test-1',
      venue: 'binance',
      lookback_days: 190,
      generated_at_ms: 1700000000000,
      split_timestamp_ms: 1695000000000,
      total_candidates: 213,
      funnel_counts: [213, 115, 76, 60, 47, 21, 17],
      family_summaries: [
        {
          family: 'ema_trend',
          label_zh: 'EMA 趋势跟踪',
          round: 1,
          tested_count: 28,
          passed_first_four: 2,
          passed_all_six: 0,
          median_is_return_pct: '8.42',
          median_oos_return_pct: '18.53',
        },
        {
          family: 'signal1_oscillation_ladder',
          label_zh: '信号一：主力震荡铺单',
          round: 3,
          tested_count: 18,
          passed_first_four: 10,
          passed_all_six: 5,
          median_is_return_pct: '4.10',
          median_oos_return_pct: '6.25',
        },
        {
          family: 'donchian_breakout',
          label_zh: 'Donchian 突破',
          round: 1,
          tested_count: 25,
          passed_first_four: 9,
          passed_all_six: 2,
          median_is_return_pct: '-6.11',
          median_oos_return_pct: '1.64',
        },
      ],
      leaderboard: [
        {
          strategy_id: 'ETH_4h_sig1_142',
          title_zh: 'ETH 4h 信号一：主力震荡铺单',
          family: 'signal1_oscillation_ladder',
          symbols: ['ETH/USDT'],
          timeframe: '4h',
          param_summary_zh: 'BB(20,2.0) + StochRSI 20/80 + ADX<20',
          is_return_pct: '12.5',
          oos_return_pct: '18.09',
          oos_benchmark_return_pct: '4.1',
          oos_sharpe: '1.82',
          oos_max_drawdown_pct: '6.2',
          full_max_drawdown_pct: '9.1',
          full_trades: 30,
          oos_trades: 10,
          oos_max_single_win_share_pct: '28.5',
          gate_results: [true, true, true, true, true, true],
          gates_passed: 6,
          passed_first_four: true,
          passed_all_six: true,
          total_fees_usd: '1.25',
          funding_net_usd: '0.42',
          equity_curve: [],
          candidate: {
            strategy_id: 'ETH_4h_sig1_142',
            title_zh: 'ETH 4h 信号一：主力震荡铺单',
            family: 'signal1_oscillation_ladder',
            symbols: ['ETH/USDT'],
            timeframe: '4h',
            params: {
              kind: 'signal1_oscillation_ladder',
              bb_period: 20,
              bb_std: 2.0,
              oversold: 20.0,
              overbought: 80.0,
              touch_lookback: 3,
              adx_max: 20.0,
              tp_mode: 'mid',
              sl_atr: '1.5',
              ladder_rungs: 1,
            },
          },
        },
        {
          strategy_id: 'SOL_1h_st_half_194',
          title_zh: 'SOL 1h Supertrend 半仓',
          family: 'supertrend_atr_half',
          symbols: ['SOL/USDT'],
          timeframe: '1h',
          param_summary_zh: 'Supertrend(14,2.0) 半仓',
          is_return_pct: '19.4',
          oos_return_pct: '26.40',
          oos_benchmark_return_pct: '4.1',
          oos_sharpe: '1.40',
          oos_max_drawdown_pct: '7.1',
          full_max_drawdown_pct: '11.2',
          full_trades: 22,
          oos_trades: 8,
          oos_max_single_win_share_pct: '32.0',
          gate_results: [true, true, true, true, true, false],
          gates_passed: 5,
          passed_first_four: true,
          passed_all_six: false,
          total_fees_usd: '0.95',
          funding_net_usd: '0.12',
          equity_curve: [],
          candidate: {
            strategy_id: 'SOL_1h_st_half_194',
            title_zh: 'SOL 1h Supertrend 半仓',
            family: 'supertrend_atr_half',
            symbols: ['SOL/USDT'],
            timeframe: '1h',
            params: { kind: 'supertrend_atr', atr_period: 14, multiplier: 2.0 },
          },
        },
        {
          strategy_id: 'BTC_1h_ema_3',
          title_zh: 'BTC 1h EMA 趋势',
          family: 'ema_trend',
          symbols: ['BTC/USDT'],
          timeframe: '1h',
          param_summary_zh: 'EMA(50,200)',
          is_return_pct: '2.1',
          oos_return_pct: '-4.15',
          oos_benchmark_return_pct: '4.1',
          oos_sharpe: '-0.30',
          oos_max_drawdown_pct: '12.4',
          full_max_drawdown_pct: '16.5',
          full_trades: 18,
          oos_trades: 6,
          oos_max_single_win_share_pct: null,
          gate_results: [true, false, true, true, false, false],
          gates_passed: 3,
          passed_first_four: false,
          passed_all_six: false,
          total_fees_usd: '0.80',
          funding_net_usd: '-0.10',
          equity_curve: [],
          candidate: {
            strategy_id: 'BTC_1h_ema_3',
            title_zh: 'BTC 1h EMA 趋势',
            family: 'ema_trend',
            symbols: ['BTC/USDT'],
            timeframe: '1h',
            params: { kind: 'ema_trend', fast: 50, slow: 200, sl_atr: '3.0' },
          },
        },
      ],
    };
    const mockSchedule = {
      auto_enabled: true,
      interval_secs: 3600,
      running: false,
      venue: 'binance',
      lookback_days: 190,
      last_run_at_ms: 1797933625000,
      next_run_at_ms: 1797937225000,
      last_error: null,
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });

      if (url.endsWith('/api/admin/kline-lab/overview')) {
        return new Response(
          JSON.stringify({
            ok: true,
            summary: null,
            trials: [],
            live_summary: {
              total_strategies: 0,
              active_count: 0,
              open_positions_count: 0,
              circuit_broken_count: 0,
              quarantined_count: 0,
              total_initial_usd: '0',
              total_equity_usd: '0',
              total_net_pnl_usd: '0',
              total_fees_usd: '0',
              total_funding_net_usd: '0',
            },
            live_ledgers: [],
            latest_report: null,
            auto_schedule: mockSchedule,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/api/admin/kline-lab/run-screening')) {
        return new Response(JSON.stringify({ ok: true, report: mockReport, auto_schedule: mockSchedule }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/admin/kline-lab/trials/promote')) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const toasts: Array<{ msg: string; isError: boolean }> = [];
    try {
      const { container, unmount } = render(
        <I18nProvider>
          <BacktestPage
            apiConfig={{ apiOrigin: 'http://localhost:8080', token: 'tok-test' }}
            onToast={(msg, isError = false) => toasts.push({ msg, isError })}
            onRequestConfirm={async () => true}
          />
        </I18nProvider>
      );

      fireEvent.click(screen.getByRole('tab', { name: /K线 36 家族研究初筛/ }));
      fireEvent.click(screen.getByRole('button', { name: /运行 36 家族研究初筛/ }));

      await waitFor(() => {
        const req = calls.find((c) => c.url.endsWith('/api/admin/kline-lab/run-screening'));
        expect(req).toBeDefined();
        expect(req?.method).toBe('POST');
        expect(req?.body).toMatchObject({
          venue: 'binance',
          lookback_days: 190,
          config: {
            venue: 'binance',
            initial_capital_usd: '100',
            taker_fee_bps: '5.0',
            maker_fee_bps: '2.0',
            slippage_bps: '3.0',
            min_notional_usd: '10',
            split_timestamp_ms: null,
            gates: {
              is_ratio_pct: 70,
              max_oos_drawdown_pct: '15.0',
              max_full_drawdown_pct: '25.0',
              min_full_trades: 12,
              min_oos_trades: 4,
              min_oos_sharpe: '0.5',
              max_oos_single_win_share_pct: '60.0',
            },
          },
        });
      });

      await waitFor(() => {
        expect(container.textContent).toContain('ETH_4h_sig1_142');
        expect(container.textContent).toContain('213 组');
        const famSelect = container.querySelector('select[aria-label="策略家族"]');
        expect(famSelect).not.toBeNull();
        expect(famSelect!.querySelectorAll('option').length).toBe(37);
        for (const label of [
          '资金费率极值反转',
          '多周期共振 4h+1h',
          '滚动 VWAP 通道',
          '一目均衡表',
          '海龟 ATR 突破',
          'KAMA 考夫曼自适应均线',
          'RSI(2) 顺势极值回调',
          '资金费率套息顺势共振',
        ]) {
          expect(famSelect!.textContent).toContain(label);
        }
        // 自动重算状态栏可见
        expect(container.textContent).toContain('每小时整点自动重算');
        expect(container.textContent).toContain('上次更新');
        expect(container.textContent).toContain('下次自动运行');
        // 默认按「OOS 收益中位数 ↓」排序：EMA(18.53%) -> 信号一(6.25%) -> Donchian(1.64%)
        expect(screen.getByRole('columnheader', { name: /OOS 收益中位数/ }).getAttribute('aria-sort')).toBe('descending');
        const familyRows = Array.from(container.querySelectorAll('table')[0].querySelectorAll('tbody tr'));
        expect(familyRows.map((tr) => tr.querySelector('td')?.textContent)).toEqual([
          'EMA 趋势跟踪',
          '信号一：主力震荡铺单',
          'Donchian 突破',
        ]);
        // 下方排行榜默认按「OOS % ↓」收益率降序：SOL(26.40%) -> ETH(18.09%) -> BTC(-4.15%)
        expect(screen.getByRole('columnheader', { name: /OOS %/ }).getAttribute('aria-sort')).toBe('descending');
        const leaderRows = Array.from(container.querySelectorAll('table')[1].querySelectorAll('tbody tr'));
        expect(leaderRows.map((tr) => tr.querySelector('td .mono')?.textContent)).toEqual([
          'SOL_1h_st_half_194',
          'ETH_4h_sig1_142',
          'BTC_1h_ema_3',
        ]);
      });

      // 点击「IS 收益中位数」表头应切为降序：EMA(8.42%) -> 信号一(4.10%) -> Donchian(-6.11%)
      fireEvent.click(screen.getByRole('button', { name: /IS 收益中位数/ }));
      const resortedRows = Array.from(container.querySelectorAll('table')[0].querySelectorAll('tbody tr'));
      expect(resortedRows.map((tr) => tr.querySelector('td')?.textContent)).toEqual([
        'EMA 趋势跟踪',
        '信号一：主力震荡铺单',
        'Donchian 突破',
      ]);
      expect(screen.getByRole('columnheader', { name: /IS 收益中位数/ }).getAttribute('aria-sort')).toBe('descending');

      // 点击 ETH_4h_sig1_142 行（排序后第 2 行）的「Pine」应请求正确的路由
      const ethRow = Array.from(container.querySelectorAll('table')[1].querySelectorAll('tbody tr')).find((tr) =>
        tr.textContent?.includes('ETH_4h_sig1_142')
      ) as HTMLElement;
      fireEvent.click(within(ethRow).getByRole('button', { name: 'Pine' }));
      await waitFor(() => {
        const pineReq = calls.find((c) => c.url.endsWith('/api/admin/kline-lab/pinescript/ETH_4h_sig1_142'));
        expect(pineReq).toBeDefined();
      });
      fireEvent.click(screen.getByRole('button', { name: '关闭' }));

      // 初筛排行榜严禁出现绕过 T0 的「+ 上实盘」旁路按钮，仅允许加入模拟试跑
      expect(screen.queryByRole('button', { name: '+ 上实盘' })).toBeNull();
      fireEvent.click(within(ethRow).getByRole('button', { name: '+ 试跑' }));
      await waitFor(() => {
        const promoteReq = calls.find((c) => c.url.endsWith('/api/admin/kline-lab/trials/promote'));
        expect(promoteReq).toBeDefined();
        expect(promoteReq?.body).toMatchObject({
          candidate: { strategy_id: 'ETH_4h_sig1_142' },
        });
      });
      expect(toasts.some((item) => item.isError)).toBe(false);
      unmount();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('InstancesPage: K线模拟试跑行主显模拟总盈亏与在途持仓摘要，顶部实盘总览保持 0', () => {
    const paperState = {
      instances: [
        {
          instance_id: 'BTC_4h_sig1_138',
          name: 'BTC 4h | 信号一：主力震荡铺单 [模拟试跑]',
          archetype: 'quant_bb_fade',
          stage: 'shadow_paper',
          enabled: true,
          allocated_capital_usd: '100',
          order_notional_usd: '100',
          symbols: ['BTC/USDT'],
          account_ids: [],
          realized_pnl_usd: '0',
          trades_count: 0,
          pause_new_orders: false,
          kline_profile: {
            family: 'sig1_osc_ladder',
            family_label_zh: '信号一：主力震荡铺单',
            family_label_en: 'Signal 1 Oscillation Ladder',
            timeframe: '4h',
            venue: 'binance',
            execution_mode: 'paper',
            gate_tier: 'passed_6_gates',
            param_summary_zh: 'BB(20,2.0) 近3根触轨 + StochRSI 20/80 + ADX<25',
            latest_indicator_summary: 'BB[44467.6/47772.4] · K=35.9 D=28.4 · ADX=13.3',
            equity_usd: '100.4962',
            net_pnl_usd: '-0.045',
            unrealized_pnl_usd: '0.5412',
            total_net_pnl_usd: '0.4962',
            fees_paid_usd: '0.045',
            funding_net_usd: '0',
            current_drawdown_pct: '1.34',
            max_drawdown_circuit_breaker_pct: '15',
            circuit_broken: false,
            ambiguous_quarantined: false,
            ledger_trades_count: 0,
            open_positions_count: 1,
            open_position_summary_zh: '虚拟持多 BTC $100 @ 45016.20',
            open_position_summary_en: 'Paper LONG BTC $100 @ 45016.20',
          },
        },
      ],
      live_strategies: [],
      pool_conflicts: [],
    } as unknown as DashboardStatePayload;

    const { container, unmount } = render(
      <I18nProvider>
        <InstancesPage
          state={paperState}
          apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: 'tok' }}
          onToast={() => {}}
          onRefresh={() => {}}
          onRequestConfirm={async () => false}
          onOpenCreateInstance={() => {}}
          onOpenEditInstance={() => {}}
          onOpenStrategyDetail={() => {}}
        />
      </I18nProvider>,
    );

    const kpiSection = container.querySelector('.kpi-strip') ?? container;
    expect(kpiSection.textContent).toContain('$0.0000');
    const row = container.querySelector('tbody tr') as HTMLElement;
    expect(row).toBeTruthy();
    expect(within(row).getByText('模拟总盈亏')).toBeTruthy();
    expect(row.textContent).toContain('+$0.4962');
    expect(row.textContent).toContain('权益 $100.50 · 持仓 1 笔 · 已平 0 笔');
    expect(within(row).getByText('虚拟持多 BTC $100 @ 45016.20')).toBeTruthy();
    unmount();
  });

  it('classifyExecutionKind: 优先依据 execution_role 识别 K 线平仓/开仓/回滚徽章', () => {
    const closeBadge = classifyExecutionKind(
      {
        execution_id: 'exec-close-1',
        strategy: 'dislocation',
        status: 'filled',
        execution_role: 'exit',
        summary: '[K线信号·Supertrend+ATR 半仓(0.5x)] 平多 ETH/USDT @ 1457.16 (硬止损触发)',
        notes: 'ATR=14, mult=2.0',
        timestamp_ms: 1_700_000_000_000,
      },
      false,
    );
    expect(closeBadge.kind).toBe('close');
    expect(closeBadge.label).toBe('平仓');

    const entryBadge = classifyExecutionKind(
      {
        execution_id: 'exec-entry-1',
        strategy: 'dislocation',
        status: 'filled',
        execution_role: 'entry',
        summary: '[K线信号·Supertrend+ATR 半仓(0.5x)] 开多 ETH/USDT @ 1503.94 (持仓中)',
        notes: 'ATR=14, mult=2.0',
        timestamp_ms: 1_700_000_000_000,
      },
      false,
    );
    expect(entryBadge.kind).toBe('entry');
    expect(entryBadge.label).toBe('开仓');

    const rollbackBadge = classifyExecutionKind(
      {
        execution_id: 'exec-rb-1',
        strategy: 'dislocation',
        status: 'filled',
        execution_role: 'rollback',
        timestamp_ms: 1_700_000_000_000,
      },
      false,
    );
    expect(rollbackBadge.kind).toBe('rollback');
    expect(rollbackBadge.label).toBe('回滚');
  });

  it('InstancesPage: 支持 K 线模拟行点击「升级实盘」提交 promote-live 与实盘行点击「降级模拟」提交 demote-paper', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, method: init?.method ?? 'GET', body });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const mixedState = {
        accounts: [
          {
            account_id: 'binance-main',
            label: 'Binance 实盘主账户',
            exchange: 'binance',
            environment: 'mainnet',
            enabled: true,
            withdraw_permission_warning: false,
          },
        ],
        instances: [
          {
            instance_id: 'BTC_4h_sig1_138',
            name: 'BTC 4h | 信号一 [模拟试跑]',
            archetype: 'quant_bb_fade',
            stage: 'shadow_paper',
            enabled: true,
            allocated_capital_usd: '100',
            order_notional_usd: '100',
            symbols: ['BTC/USDT'],
            account_ids: [],
            realized_pnl_usd: '0',
            trades_count: 0,
            pause_new_orders: false,
            kline_profile: {
              family: 'sig1_osc_ladder',
              family_label_zh: '信号一：主力震荡铺单',
              family_label_en: 'Signal 1',
              timeframe: '4h',
              venue: 'binance',
              execution_mode: 'paper',
              gate_tier: 'passed_6_gates',
              param_summary_zh: 'BB(20,2.0)',
              latest_indicator_summary: 'ADX=13.3',
              equity_usd: '100',
              net_pnl_usd: '0',
              fees_paid_usd: '0',
              funding_net_usd: '0',
              current_drawdown_pct: '0',
              max_drawdown_circuit_breaker_pct: '15',
              circuit_broken: false,
              ambiguous_quarantined: false,
              ledger_trades_count: 0,
              open_positions_count: 0,
            },
          },
          {
            instance_id: 'oms-kline-ETH_1h_st_half_193',
            name: 'ETH 1h | Supertrend [实盘]',
            archetype: 'quant_mtf_trend_trailing',
            stage: 'canary_live',
            enabled: true,
            allocated_capital_usd: '100',
            order_notional_usd: '50',
            symbols: ['ETH/USDT'],
            account_ids: ['binance-main'],
            realized_pnl_usd: '1.25',
            trades_count: 2,
            pause_new_orders: false,
            kline_profile: {
              family: 'supertrend_atr_half',
              family_label_zh: 'Supertrend+ATR 半仓(0.5x)',
              family_label_en: 'Supertrend Half',
              timeframe: '1h',
              venue: 'binance',
              execution_mode: 'oms_live',
              gate_tier: 'passed_6_gates',
              source_paper_strategy_id: 'ETH_1h_st_half_193',
              param_summary_zh: 'ST(14,2.0)',
              latest_indicator_summary: 'ST=多',
              equity_usd: '101.25',
              net_pnl_usd: '1.25',
              fees_paid_usd: '0',
              funding_net_usd: '0',
              current_drawdown_pct: '0',
              max_drawdown_circuit_breaker_pct: '15',
              circuit_broken: false,
              ambiguous_quarantined: false,
              ledger_trades_count: 2,
              open_positions_count: 0,
            },
          },
        ],
        live_strategies: [],
        pool_conflicts: [],
      } as unknown as DashboardStatePayload;

      const { unmount } = render(
        <I18nProvider>
          <InstancesPage
            state={mixedState}
            apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: 'tok' }}
            onToast={() => {}}
            onRefresh={() => {}}
            onRequestConfirm={async () => true}
            onOpenCreateInstance={() => {}}
            onOpenEditInstance={() => {}}
            onOpenStrategyDetail={() => {}}
          />
        </I18nProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: '升级实盘' }));
      fireEvent.click(await screen.findByRole('button', { name: '确认升级实盘' }));
      await waitFor(() => {
        const req = calls.find((c) => c.url.endsWith('/api/admin/kline-lab/promote-live'));
        expect(req).toBeDefined();
        expect(req?.body).toMatchObject({
          source_strategy_id: 'BTC_4h_sig1_138',
          account_id: 'binance-main',
          stage: 'canary_live',
        });
      });

      fireEvent.click(screen.getByRole('button', { name: '降级模拟' }));
      await waitFor(() => {
        const req = calls.find((c) => c.url.endsWith('/api/admin/kline-lab/demote-paper'));
        expect(req).toBeDefined();
        expect(req?.body).toMatchObject({
          instance_id: 'oms-kline-ETH_1h_st_half_193',
          unwind_open_positions: true,
        });
      });
      unmount();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('StrategyDetailPage: oms-kline 实盘详情页展示「降级为模拟盘」并按 source_paper_strategy_id 请求 Pine Script', async () => {
    const { default: StrategyDetailPage } = await import('../src/pages/monitor/StrategyDetailPage');
    const origFetch = globalThis.fetch;
    const requestedUrls: string[] = [];
    const omsLiveInst = {
      instance_id: 'oms-kline-BTC_4h_sig1_144',
      name: 'BTC 4h｜信号一：主力震荡铺单 [实盘]',
      archetype: 'quant_mtf_trend_trailing',
      stage: 'canary_live',
      enabled: true,
      pause_new_orders: false,
      allocated_capital_usd: '100',
      order_notional_usd: '50',
      symbols: ['BTC/USDT'],
      account_ids: ['binance-main'],
      realized_pnl_usd: '0',
      trades_count: 0,
      kline_profile: {
        family: 'signal1_oscillation_ladder',
        family_label_zh: '信号一：主力震荡铺单',
        family_label_en: 'Signal 1 Oscillation Ladder',
        timeframe: '4h',
        venue: 'binance',
        execution_mode: 'oms_live',
        gate_tier: 'passed_6_gates',
        param_summary_zh: 'BB(20,2.0) · ADX<25',
        latest_indicator_summary: 'ADX=18.2',
        equity_usd: '100',
        net_pnl_usd: '0',
        unrealized_pnl_usd: '0',
        total_net_pnl_usd: '0',
        fees_paid_usd: '0',
        funding_net_usd: '0',
        current_drawdown_pct: '0',
        max_drawdown_circuit_breaker_pct: '15',
        circuit_broken: false,
        ambiguous_quarantined: false,
        ledger_trades_count: 0,
        open_positions_count: 0,
        source_paper_strategy_id: 'BTC_4h_sig1_144',
        promoted_live_instance_id: null,
      },
    };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.includes('/api/admin/instances/oms-kline-BTC_4h_sig1_144/runtime')) {
        return new Response(
          JSON.stringify({
            ok: true,
            instance: omsLiveInst,
            detail: { ...omsLiveInst, status_code: 'healthy' },
            strategy_ledger: {
              uses_spot: false,
              uses_perp: true,
              open_perp_positions: [],
              open_hedged_positions: [],
              position_history: [],
              spot_balances: [],
              order_history: [],
              trade_history: [],
              executions: [],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/api/admin/kline-lab/pinescript/BTC_4h_sig1_144')) {
        return new Response(
          JSON.stringify({
            ok: true,
            strategy_id: 'BTC_4h_sig1_144',
            title_zh: 'BTC 4h｜信号一：主力震荡铺单',
            param_summary_zh: 'BB(20,2.0) · ADX<25',
            pine_script: '//@version=5\nstrategy("BTC_4h_sig1_144")',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof globalThis.fetch;

    try {
      const { unmount } = render(
        <I18nProvider>
          <StrategyDetailPage
            instanceId="oms-kline-BTC_4h_sig1_144"
            state={null}
            apiConfig={{ apiOrigin: 'http://127.0.0.1:8080', token: 'tok', originSource: 'runtime' } as never}
            onToast={() => {}}
            onRefresh={() => {}}
            onRequestConfirm={async () => true}
            onBack={() => {}}
            onOpenGuide={() => {}}
          />
        </I18nProvider>,
      );

      expect(await screen.findByRole('button', { name: '降级为模拟盘' })).toBeTruthy();
      expect(screen.getAllByText(/信号一：主力震荡铺单 · 4h/).length).toBeGreaterThanOrEqual(1);
      fireEvent.click(screen.getByRole('button', { name: 'Pine Script' }));
      await waitFor(() => {
        expect(requestedUrls.some((u) => u.endsWith('/api/admin/kline-lab/pinescript/BTC_4h_sig1_144'))).toBe(true);
      });
      unmount();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
