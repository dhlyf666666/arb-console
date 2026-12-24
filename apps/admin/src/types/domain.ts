/**
 * ArbitrageOS Admin 企业管控端强类型领域模型（1:1 严格对齐 `arb-control-plane` / `arb-config` / `arb-security` / `arb-venues` Rust DTO 单一事实源）。
 */

import type {
  DepthTier,
  DeskPublicExchangeLedger,
  DeskPublicOrder,
  DeskPublicPosition,
  DeskPublicTrade,
  DeskPublicVenueLedgerStatus,
  ExchangeId,
  InstanceLifecycleStage,
  InstrumentType,
  KlineInstanceProfile,
  LossProtectionAction,
  SharedTelemetryStateView,
  StrategyArchetype,
  TriangularCycleConfig,
} from '@arb/web-core';

export {
  ALL_EXCHANGES,
  type ArbitrageOpportunity,
  type AlgorithmOpportunityStat,
  type AlphaDecaySample,
  type AlphaDecaySummary,
  type ClusterRuntimeView,
  type DataLakeStatusView,
  type DataNodeInfoView,
  type DepthTier,
  type DeskPublicClosedPosition,
  type DeskPublicExchangeLedger,
  type DeskPublicOrder,
  type DeskPublicPosition,
  type DeskPublicTrade,
  type DeskPublicVenueLedgerStatus,
  type DiskWatermarkStateView,
  type DustItemView,
  type EngineStatsSnapshot,
  type ExchangeId,
  type ExchangeWalletView,
  type ExecutionLegResult,
  type ExecutionReport,
  type FeatureStoreStatusView,
  type FleetClusterView,
  type FleetFailoverEvent,
  type FundingRateView,
  type HedgedPosition,
  type HlpVaultSnapshot,
  type InFlightTransfer,
  type IngestionShardLeaseView,
  type InstanceLifecycleStage,
  type InstanceLiveMonitorView,
  type InstrumentType,
  type KlineInstanceProfile,
  type LakeArchivedObjectView,
  type LakeDatasetKindView,
  type LossProtectionAction,
  type MacroHedgeAssetRow,
  type MacroHedgeSnapshot,
  type MasterRiskCeiling,
  type MlAutoTrainStatusView,
  type OrderBookLevel,
  type OrderBookView,
  type OrderDeliveryCertainty,
  type ParquetFileEntry,
  type PasskeyCredentialPublic,
  type PlacementPolicy,
  type PlannedLeg,
  type PnlWaterfallSnapshot,
  type PushSpeed,
  type RealizedCashLedgerWindow,
  type RiskRejectionEvent,
  type RiskStatusView,
  type ShardWorkerSnapshot,
  type SharedTelemetryStateView,
  type StrategyArchetype,
  type StrategyAssignmentLease,
  type StrategyRecordsPayload,
  type StrategySandboxSnapshot,
  type StressBenchmarkReport,
  type SubscriptionGovernorConfig,
  type SubscriptionPlanView,
  type SubscriptionTopicView,
  type SystemAlertView,
  type TreasuryView,
  type TriangularCycleConfig,
  type WorkerNodeSnapshot,
  type WorkerVenueLatency,
  type WsShardView,
} from '@arb/web-core';

/**
 * 严格对齐后端 `crates/arb-security/src/models.rs` `UserRole`。
 */
export type RbacRole = 'viewer' | 'risk_officer' | 'quant_operator' | 'super_admin';

/**
 * 严格对齐后端 `services/arb-control-plane/src/web/admin.rs` `build_role_permissions_json`。
 */
export interface RolePermissionsView {
  can_access_admin: boolean;
  can_access_desk: boolean;
  can_manage_accounts_and_users: boolean;
  can_edit_risk_ceilings: boolean;
  can_trade_or_edit_strategies: boolean;
  can_mutate_anything: boolean;
}

export interface AdminUserSession {
  session_id: string;
  token: string;
  username: string;
  display_name: string;
  role: RbacRole;
  portal: 'admin' | 'desk';
  created_at_ms: number;
  expires_at_ms: number;
  totp_verified?: boolean;
}

export interface RbacUserPublic {
  username: string;
  display_name: string;
  role: RbacRole;
  can_access_admin?: boolean;
  can_access_desk?: boolean;
  enabled: boolean;
  totp_required?: boolean;
  totp_enabled: boolean;
  passkey_count: number;
  created_at_ms: number;
  last_login_ms?: number | null;
}

export interface ActiveSessionView {
  session_id: string;
  username: string;
  display_name: string;
  role: RbacRole;
  portal: string;
  created_at_ms: number;
  expires_at_ms: number;
}

export type ExchangeEnvironment = 'mainnet' | 'exchange_testnet' | 'local_paper';

export type FeeRateOrigin =
  | 'exchange_api'
  | 'fill_harvested'
  | 'vip0_baseline'
  | 'paper_custom';

export interface SymbolFeeOverride {
  symbol: string;
  instrument: InstrumentType;
  maker_bps: string | number;
  taker_bps: string | number;
  origin: FeeRateOrigin;
  updated_at_ms?: number;
}

export interface DetectedAccountFeeProfile {
  vip_tier?: string | null;
  spot_maker_bps?: string | number | null;
  spot_taker_bps?: string | number | null;
  perp_maker_bps?: string | number | null;
  perp_taker_bps?: string | number | null;
  max_orders_per_sec?: number | null;
  rest_weight_per_min?: number | null;
  source: string;
  spot_fee_origin?: FeeRateOrigin;
  perp_fee_origin?: FeeRateOrigin;
  platform_token_fee_discount?: boolean | null;
  symbol_overrides?: SymbolFeeOverride[];
}

export type CredentialVerifyOutcome =
  | 'verified'
  | 'auth_rejected'
  | 'transport_unreachable'
  | 'decryption_failed'
  | 'incomplete_config';

export interface CredentialVerifyReport {
  exchange: ExchangeId;
  environment: string;
  outcome?: CredentialVerifyOutcome;
  authenticated: boolean;
  spot_ready: boolean;
  perp_ready: boolean;
  withdraw_enabled_warning: boolean;
  latency_ms: number;
  balance_summary: string;
  balances: Record<string, string | number>;
  summary: string;
  detail: string;
  error?: string;
  detected_fees?: DetectedAccountFeeProfile | null;
}

export interface ExchangeAccount {
  account_id: string;
  label: string;
  exchange: ExchangeId;
  environment: ExchangeEnvironment;
  enabled: boolean;
  has_api_key: boolean;
  has_api_secret?: boolean;
  has_passphrase?: boolean;
  credentials_decryptable?: boolean;
  api_key_masked: string;
  credential_access: { authenticated: boolean; checked_at_ms: number } | null;
  last_verify_outcome?: CredentialVerifyOutcome | null;
  last_verify_error?: string | null;
  withdraw_permission_warning: boolean;
  spot_enabled?: boolean;
  perp_enabled?: boolean;
  max_leverage?: number;
  margin_mode: 'cross' | 'isolated' | 'unified_trading_account';
  vip_tier?: string;
  fee_source?: 'exchange_api' | 'venue_default' | 'paper_custom' | string;
  fee_synced_at_ms?: number | null;
  spot_fee_origin?: FeeRateOrigin;
  perp_fee_origin?: FeeRateOrigin;
  symbol_fee_overrides?: SymbolFeeOverride[];
  platform_token_fee_discount?: boolean;
  spot_maker_bps: string | number;
  spot_taker_bps: string | number;
  perp_maker_bps: string | number;
  perp_taker_bps: string | number;
  max_orders_per_sec?: number;
  rest_weight_per_min?: number;
  order_rate_limit_per_sec?: number;
  query_rate_limit_per_sec?: number;
  ws_user_stream_enabled?: boolean;
  clock_offset_ms?: number | null;
  version?: number;
}

export interface SymbolRoutingRule {
  symbol: string;
  enabled: boolean;
  category_tag: string;
  spot_account_ids: string[];
  perp_account_ids: string[];
  blocked_directions: string[];
  depth_tier_override?: DepthTier | null;
  min_net_spread_bps_override?: string | number | null;
  max_order_usd_override?: string | number | null;
  slippage_bps_override?: string | number | null;
  version?: number;
  expected_version?: number;
  kline_profile?: KlineInstanceProfile | null;
}

export interface StrategyInstance {
  instance_id: string;
  name: string;
  archetype: StrategyArchetype;
  stage: InstanceLifecycleStage;
  enabled: boolean;
  pause_new_orders?: boolean;
  approved_model_hash?: string | null;
  approved_cost_model_version?: string | null;
  validation_report_id?: string | null;
  model_expires_at_ms?: number | null;
  allocated_capital_usd: string | number;
  account_ids: string[];
  primary_account_id?: string | null;
  target_account_ids: string[];
  symbols: string[];
  depth_tier: DepthTier;
  min_net_spread_bps: string | number;
  order_notional_usd: string | number;
  maker_timeout_ms?: number;
  twap_slice_usd?: string | number;
  max_breakeven_days?: string | number;
  daily_fee_budget_usd?: string | number;
  target_leverage?: string | number;
  max_loss_usd?: string | number;
  loss_protection_action?: LossProtectionAction;
  loss_guard_tripped?: boolean;
  loss_guard_reason?: string | null;
  realized_pnl_usd?: string | number;
  trades_count?: number;
  shadow_signals_count?: number;
  alpha_decay_50ms_survival_pct?: string | number;
  version?: number;
  expected_version?: number;
  kline_profile?: KlineInstanceProfile | null;
}

export interface InstrumentSpec {
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  exchange_symbol?: string;
  base_asset: string;
  quote_asset: string;
  price_tick: string | number;
  qty_step: string | number;
  min_qty: string | number;
  min_notional_usd: string | number;
  contract_multiplier?: string | number;
  max_leverage?: number;
  funding_interval_hours?: number;
  deposit_enabled: boolean;
  withdraw_enabled: boolean;
  quote_deposit_enabled?: boolean;
  quote_withdraw_enabled?: boolean;
  trading_active?: boolean;
  synced_at_ms?: number;
}

/**
 * 严格对齐后端 `crates/arb-venues/src/catalog/mod.rs` `VenueCatalogSyncStatus`。
 */
export interface VenueCatalogSyncStatus {
  exchange: ExchangeId;
  synced: boolean;
  last_sync_ms: number;
  spot_pairs_count: number;
  perp_pairs_count: number;
  coins_count: number;
  wallet_auth_synced?: boolean;
  sync_source: string;
  last_error?: string | null;
}

/** 账户池快照只提供占用关系，账户名和交易所通过 account_id 查询。 */
export interface AccountPoolUsageView {
  account_id: string;
  duplicate_of_account_ids: string[];
  active_instances: Array<{
    instance_id: string;
    instance_name: string;
    target_leverage: string | number;
    claimed_symbols: string[];
    pause_new_orders: boolean;
  }>;
}

export interface StrategyPoolConflictView {
  instance_id: string;
  owner_instance_id: string;
  owner_instance_name: string;
  my_target_leverage: string | number;
  owner_target_leverage: string | number;
  exchange: ExchangeId;
  shared_account_id?: string;
  conflicted_symbols: string[];
  active_symbols_count: number;
  fully_blocked: boolean;
}

/**
 * 严格对齐后端 `crates/arb-config/src/config.rs` `ExchangeEndpointConfig`。
 */
export interface ExchangeEndpointConfig {
  enabled: boolean;
  spot_ws_url: string;
  perp_ws_url: string;
  spot_rest_url: string;
  perp_rest_url: string;
  maker_fee_bps: string | number;
  perp_maker_fee_bps?: string | number | null;
  taker_fee_bps: string | number;
  perp_taker_fee_bps: string | number;
}

export interface ExchangesConfig {
  binance: ExchangeEndpointConfig;
  okx: ExchangeEndpointConfig;
  bybit: ExchangeEndpointConfig;
  astralx: ExchangeEndpointConfig;
  hotcoin: ExchangeEndpointConfig;
  hyperliquid: ExchangeEndpointConfig;
}

export interface SpatialStrategyConfig {
  enabled: boolean;
  min_net_spread_bps: string | number;
  target_notional_usd: string | number;
  slippage_buffer_bps: string | number;
  min_depth_coverage_ratio?: string | number;
  inventory_skew_bias_bps?: string | number;
  symbols: string[];
}

export interface FundingStrategyConfig {
  enabled: boolean;
  min_funding_rate_bps: string | number;
  min_annualized_yield_pct: string | number;
  auto_exit_annualized_yield_pct?: string | number;
  max_adverse_basis_bps: string | number;
  target_notional_usd: string | number;
  max_open_positions?: number;
  symbols: string[];
}

export interface TriangularStrategyConfig {
  enabled: boolean;
  min_net_profit_bps: string | number;
  target_notional_usd: string | number;
  cycles: TriangularCycleConfig[];
}

export interface DislocationStrategyConfig {
  enabled: boolean;
  max_anchor_divergence_bps: string | number;
  min_dislocation_bps: string | number;
  max_dislocation_bps: string | number;
  target_notional_usd: string | number;
  hedge_with_anchor_perp: boolean;
  symbols: string[];
}

export interface StrategiesConfig {
  spatial: SpatialStrategyConfig;
  funding: FundingStrategyConfig;
  triangular: TriangularStrategyConfig;
  dislocation?: DislocationStrategyConfig;
}

/**
 * 严格对齐后端 `crates/arb-config/src/config.rs` `RiskConfig`。
 */
export interface RiskConfig {
  max_order_notional_usd: string | number;
  max_total_exposure_usd: string | number;
  max_daily_drawdown_usd: string | number;
  max_inventory_skew_pct: string | number;
  max_book_staleness_ms: number;
  max_consecutive_failures: number;
  cooldown_ms_per_route: number;
  simulated_leg_failure_rate: number;
}

/**
 * 严格对齐后端 `crates/arb-config/src/config.rs` `AlertsConfig`。
 */
export interface AlertsConfig {
  enabled: boolean;
  feishu_webhook_url: string;
  slack_webhook_url: string;
  telegram_bot_token: string;
  telegram_chat_id: string;
  notify_on_rollback: boolean;
  notify_on_circuit_breaker: boolean;
  notify_on_skew: boolean;
  notify_on_kline_trial?: boolean;
  notify_on_kline_screening?: boolean;
}

export interface SystemConfig {
  execution_mode: 'paper' | 'live';
  feed_mode: 'simulated' | 'hybrid_auto' | 'live';
  seed_demo_data?: boolean;
  symbols: string[];
  exchanges: ExchangesConfig;
  strategies: StrategiesConfig;
  risk: RiskConfig;
  alerts: AlertsConfig;
  paper?: Record<string, unknown>;
}

/**
 * 严格对齐后端 `services/arb-control-plane/src/web/admin.rs` `UpdateExchangesPayload`。
 */
export interface UpdateExchangesPayload {
  execution_mode: 'paper' | 'live';
  feed_mode: 'simulated' | 'hybrid_auto' | 'live';
  symbols: string[];
  exchanges: ExchangesConfig;
}

export interface AdminConfigResponse {
  ok: boolean;
  version: number;
  runtime_file?: string | null;
  sqlite_db?: string;
  config: SystemConfig;
  toml_raw: string;
}

/**
 * 严格对齐后端 `AuditEntry` 权威 JSON 字段（零历史兼容别名）。
 */
export interface AuditLogEntry {
  id: string;
  timestamp_ms: number;
  actor: string;
  category: string;
  action: string;
  summary: string;
  config_version: number;
}

export interface BacktestRequestPayload {
  symbol: string;
  archetype: StrategyArchetype;
  initial_capital_usd: string | number;
  order_notional_usd: string | number;
  min_net_spread_bps: string | number;
  network_latency_ms: number;
  fee_bps_per_leg: string | number;
  ticks_count: number;
}

export interface BacktestReportView {
  run_id: string;
  symbol: string;
  archetype: StrategyArchetype;
  ticks_replayed: number;
  network_latency_ms: number;
  total_signals: number;
  executed_trades: number;
  missed_by_latency_decay: number;
  win_rate_pct: string | number;
  gross_pnl_usd: string | number;
  total_fees_usd: string | number;
  net_pnl_usd: string | number;
  return_pct: string | number;
  max_drawdown_usd: string | number;
  sharpe_ratio: string | number;
  equity_curve?: Array<{ tick_idx: number; timestamp_ms: number; equity_usd: string | number }>;
}

export interface AdminExchangeLedgerView extends Omit<DeskPublicExchangeLedger, 'positions' | 'orders' | 'trades' | 'account_statuses'> {
  account_statuses?: Array<DeskPublicVenueLedgerStatus & { account_id: string }>;
  positions?: Array<DeskPublicPosition & { account_id?: string }>;
  orders?: Array<DeskPublicOrder & { account_id?: string }>;
  trades?: Array<DeskPublicTrade & { account_id?: string }>;
}

export interface DashboardStatePayload extends Omit<SharedTelemetryStateView, 'exchange_ledger'> {
  storage_backend?: string;
  persistent_sql?: boolean;
  exchange_ledger?: AdminExchangeLedgerView;
  accounts?: ExchangeAccount[];
  rules?: SymbolRoutingRule[];
  instances?: StrategyInstance[];
  account_pool_usage?: AccountPoolUsageView[];
  pool_conflicts?: StrategyPoolConflictView[];
  audit_logs?: AuditLogEntry[];
  diagnostics?: Record<string, unknown>;
}
