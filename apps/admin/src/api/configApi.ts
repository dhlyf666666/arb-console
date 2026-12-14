/**
 * 管控面 `SystemConfig` 读取与 `PUT /api/admin/config/exchanges` 载荷构造单一事实源：
 * 1:1 对齐后端 `services/arb-control-plane/src/web/admin.rs` `AdminConfigResponse` 与 `UpdateExchangesPayload`。
 */

import { adminApiFetch, type ApiClientConfig } from './httpClient';
import type {
  AdminConfigResponse,
  ExchangesConfig,
  SystemConfig,
  UpdateExchangesPayload,
} from '../types/domain';

export const DEFAULT_TRACKED_SYMBOLS: readonly string[] = [
  'BTC/USDT',
  'ETH/USDT',
  'SOL/USDT',
];

export const DEFAULT_EXCHANGES_CONFIG: ExchangesConfig = {
  binance: {
    enabled: true,
    spot_ws_url: 'wss://stream.binance.com:9443/ws',
    perp_ws_url: 'wss://fstream.binance.com/ws',
    spot_rest_url: 'https://api.binance.com',
    perp_rest_url: 'https://fapi.binance.com',
    maker_fee_bps: 2.0,
    perp_maker_fee_bps: 2.0,
    taker_fee_bps: 10.0,
    perp_taker_fee_bps: 5.0,
  },
  okx: {
    enabled: true,
    spot_ws_url: 'wss://ws.okx.com:8443/ws/v5/public',
    perp_ws_url: 'wss://ws.okx.com:8443/ws/v5/public',
    spot_rest_url: 'https://www.okx.com',
    perp_rest_url: 'https://www.okx.com',
    maker_fee_bps: 8.0,
    perp_maker_fee_bps: 2.0,
    taker_fee_bps: 10.0,
    perp_taker_fee_bps: 5.0,
  },
  bybit: {
    enabled: true,
    spot_ws_url: 'wss://stream.bybit.com/v5/public/spot',
    perp_ws_url: 'wss://stream.bybit.com/v5/public/linear',
    spot_rest_url: 'https://api.bybit.com',
    perp_rest_url: 'https://api.bybit.com',
    maker_fee_bps: 10.0,
    perp_maker_fee_bps: 2.0,
    taker_fee_bps: 10.0,
    perp_taker_fee_bps: 5.5,
  },
  astralx: {
    enabled: true,
    spot_ws_url: 'wss://ws.astralx.com/market/openapi/spot/websocket',
    perp_ws_url: 'wss://ws.astralx.com/market/openapi/future/websocket',
    spot_rest_url: 'https://www.astralx.com',
    perp_rest_url: 'https://www.astralx.com',
    maker_fee_bps: 8.0,
    perp_maker_fee_bps: 2.0,
    taker_fee_bps: 10.0,
    perp_taker_fee_bps: 5.0,
  },
  hotcoin: {
    enabled: true,
    spot_ws_url: 'wss://wss.hotcoinfin.com/trade/multiple',
    perp_ws_url: 'wss://wss-ct.hotcoin.fit',
    spot_rest_url: 'https://api.hotcoinfin.com',
    perp_rest_url: 'https://api-ct.hotcoin.fit',
    maker_fee_bps: 10.0,
    perp_maker_fee_bps: 2.0,
    taker_fee_bps: 20.0,
    perp_taker_fee_bps: 6.0,
  },
  hyperliquid: {
    enabled: true,
    spot_ws_url: 'wss://api.hyperliquid.xyz/ws',
    perp_ws_url: 'wss://api.hyperliquid.xyz/ws',
    spot_rest_url: 'https://api.hyperliquid.xyz',
    perp_rest_url: 'https://api.hyperliquid.xyz',
    maker_fee_bps: 1.5,
    perp_maker_fee_bps: 1.5,
    taker_fee_bps: 7.0,
    perp_taker_fee_bps: 4.5,
  },
};

export interface LoadedAdminConfigBundle {
  version: number;
  config: SystemConfig | null;
  tomlRaw: string;
}

/**
 * 从 `GET /api/admin/config` 读取当前系统配置快照与原始 `toml_raw` 文本。
 */
export async function fetchAdminConfigBundle(
  apiConfig: ApiClientConfig
): Promise<LoadedAdminConfigBundle> {
  const res = await adminApiFetch<Partial<AdminConfigResponse> & Partial<SystemConfig>>(
    apiConfig,
    '/api/admin/config'
  );
  const cfg = res.config ?? (res.exchanges ? (res as unknown as SystemConfig) : null);
  const version = typeof res.version === 'number' ? res.version : 1;
  const tomlRaw = typeof res.toml_raw === 'string' ? res.toml_raw : '';
  return { version, config: cfg, tomlRaw };
}

/**
 * 基于当前 `SystemConfig` 组装 `PUT /api/admin/config/exchanges` 强类型载荷（`UpdateExchangesPayload`）。
 */
export function buildUpdateExchangesPayload(
  baseConfig: SystemConfig | null,
  overrides: Partial<UpdateExchangesPayload> & {
    fallbackExecutionMode?: 'paper' | 'live';
    fallbackFeedMode?: 'simulated' | 'hybrid_auto' | 'live';
  }
): UpdateExchangesPayload {
  const rawSymbols = overrides.symbols ?? baseConfig?.symbols ?? [...DEFAULT_TRACKED_SYMBOLS];
  const cleanedSymbols = rawSymbols
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s.includes('/'));

  return {
    execution_mode:
      overrides.execution_mode ??
      baseConfig?.execution_mode ??
      overrides.fallbackExecutionMode ??
      'paper',
    feed_mode:
      overrides.feed_mode ??
      baseConfig?.feed_mode ??
      overrides.fallbackFeedMode ??
      'hybrid_auto',
    symbols: cleanedSymbols.length > 0 ? cleanedSymbols : [...DEFAULT_TRACKED_SYMBOLS],
    exchanges: overrides.exchanges ?? baseConfig?.exchanges ?? DEFAULT_EXCHANGES_CONFIG,
  };
}
