/**
 * `@arb/web-core` 零管理面共享纯只读领域类型（严格对齐后端 `DeskPublicReadModel` 与核心引擎 DTO SSOT）。
 * 编译期物理剔除顶层冗余字段（`execution_mode` 统一收敛于 `stats.execution_mode`），且物理不含任何账户凭据或私钥字段。
 */

export type ExchangeId =
  | 'binance'
  | 'okx'
  | 'bybit'
  | 'astralx'
  | 'hotcoin'
  | 'hyperliquid';

export const ALL_EXCHANGES: readonly ExchangeId[] = [
  'binance',
  'okx',
  'bybit',
  'astralx',
  'hotcoin',
  'hyperliquid',
] as const;

export type InstrumentType = 'spot' | 'perp';

export type StrategyArchetype =
  | 'spatial_taker_taker'
  | 'spatial_maker_taker'
  | 'perp_spatial_taker'
  | 'perp_basis_mean_reversion'
  | 'derivatives_funding_lifecycle'
  | 'cross_perp_funding_arb'
  | 'auto_graph_triangular'
  | 'stablecoin_bridge_fx'
  | 'vip_volume_rebalance_assist'
  | 'dislocation_wick_sniper'
  | 'quant_xs_momentum'
  | 'quant_obi_reversal'
  | 'quant_vol_breakout'
  | 'quant_ml_gbdt'
  | 'quant_hl_cascade'
  | 'lead_lag_maker_basis_mr'
  | 'quant_funding_snapback'
  | 'quant_ofi_lead_lag'
  | 'quant_adaptive_grid'
  | 'quant_pair_mean_reversion'
  | 'quant_bollinger_limit_fade'
  | 'quant_as_market_maker'
  | 'quant_mtf_trend_trailing'
  | 'quant_oi_funding_squeeze'
  | 'quant_cvd_absorption_divergence';

export type InstanceLifecycleStage =
  | 'backtest'
  | 'shadow_paper'
  | 'canary_live'
  | 'production_live';

export type DepthTier = 'bbo' | 'l2_top5' | 'l2_top20' | 'l2_incremental50';
export type PushSpeed = 'realtime' | 'ms100' | 'ms1000';
export type LossProtectionAction = 'stop_and_unwind' | 'stop_only';
export type PlacementPolicy = 'latency_affinity' | 'least_loaded' | 'manual_pin';

export interface PasskeyCredentialPublic {
  credential_id: string;
  label: string;
  rp_id: string;
  created_at_ms: number;
  last_used_ms?: number | null;
}

export interface EngineStatsSnapshot {
  execution_mode?: 'paper' | 'live';
  feed_mode?: 'simulated' | 'hybrid_auto' | 'live';
  config_version?: number;
  engine_paused?: boolean;
  uptime_secs?: number;
  market_updates_total?: number;
  opportunities_detected?: number;
  trades_filled?: number;
  trades_rolled_back?: number;
  cumulative_pnl_usd?: string | number;
  cumulative_fees_usd?: string | number;
  peak_pnl_usd?: string | number;
  max_drawdown_usd?: string | number;
  win_rate_pct?: string | number;
  profit_factor?: string | number;
  edge_capture_ratio_pct?: string | number;
  open_positions_count?: number;
  unacknowledged_alerts_count?: number;
  last_latency_us?: number;
  avg_latency_us?: number;
}

export interface MasterRiskCeiling {
  ceiling_max_order_usd: string | number;
  ceiling_max_exposure_usd: string | number;
  ceiling_max_daily_drawdown_usd: string | number;
  max_rational_spread_bps: string | number;
  max_stablecoin_depeg_bps: string | number;
  max_volatility_bps_per_sec?: string | number;
  volatility_breaker_bps_per_sec?: string | number;
  expected_version?: number;
}

export interface RiskRejectionEvent {
  timestamp_ms: number;
  symbol?: string;
  route_key?: string;
  reason: string;
}

export interface RiskStatusView {
  circuit_breaker_active?: boolean;
  circuit_breaker_reason?: string | null;
  daily_realized_pnl_usd?: string | number;
  max_daily_drawdown_usd?: string | number;
  max_daily_loss_usd?: string | number;
  current_total_exposure_usd?: string | number;
  max_total_exposure_usd?: string | number;
  max_order_notional_usd?: string | number;
  consecutive_failures?: number;
  max_consecutive_failures?: number;
  max_book_staleness_ms?: number;
  cooldown_ms_per_route?: number;
  simulated_leg_failure_rate?: number;
  total_rejected_count?: number;
  usdc_usdt_peg?: string | number;
  fdusd_usdt_peg?: string | number;
  stablecoin_peg_healthy?: boolean;
  current_volatility_bps_per_sec?: string | number;
  isolated_venues?: ExchangeId[];
  master_ceiling?: MasterRiskCeiling;
  recent_rejections?: RiskRejectionEvent[];
}

export interface DeskPublicPosition {
  uid?: string;
  account_id?: string;
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  direction: 'LONG' | 'SHORT' | string;
  quantity: string | number;
  notional_usd?: string | number;
  entry_price?: string | number;
  mark_price?: string | number;
  liquidation_price?: string | number | null;
  unrealized_pnl_usd?: string | number;
  cumulative_funding_usd?: string | number;
  leverage?: string | number;
  margin_mode?: string;
  margin_used_usd?: string | number;
  updated_at_ms?: number;
  strategy_ids?: string[];
}

export interface DeskPublicClosedPosition {
  uid?: string;
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  direction: string;
  closed_qty: string | number;
  notional_usd?: string | number;
  entry_price?: string | number;
  exit_price?: string | number;
  realized_pnl_usd?: string | number;
  cumulative_funding_usd?: string | number;
  close_reason?: string;
  opened_at_ms?: number;
  closed_at_ms: number;
  strategy_ids?: string[];
}

export interface DeskPublicOrder {
  uid?: string;
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  order_id: string;
  client_order_id?: string | null;
  side: string;
  order_type?: string;
  status: string;
  price?: string | number;
  orig_qty?: string | number;
  executed_qty?: string | number;
  avg_fill_price?: string | number | null;
  notional_usd?: string | number;
  reduce_only?: boolean;
  created_at_ms?: number;
  updated_at_ms: number;
}

export interface DeskPublicTrade {
  uid?: string;
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  trade_id: string;
  order_id?: string;
  side: string;
  role?: string;
  price: string | number;
  qty: string | number;
  quote_qty_usd?: string | number;
  fee?: string | number;
  fee_asset?: string;
  realized_pnl_usd?: string | number;
  timestamp_ms: number;
}

export interface DeskPublicVenueLedgerStatus {
  exchange: ExchangeId;
  last_synced_at_ms: number;
  sync_ok: boolean;
  open_orders_count: number;
  synced_orders_count: number;
  synced_trades_count: number;
  open_positions_count: number;
  error_message?: string | null;
}

export interface RealizedCashLedgerWindow {
  start_ms: number;
  through_ms: number;
  venues: ExchangeId[];
  trading_usd: string | number;
  funding_usd: string | number;
  fees_usd: string | number;
  net_usd: string | number;
}

export interface DeskPublicExchangeLedger {
  last_synced_at_ms?: number;
  open_orders_count?: number;
  total_orders_count?: number;
  total_trades_count?: number;
  open_positions_count?: number;
  total_position_notional_usd?: string | number;
  total_unrealized_pnl_usd?: string | number;
  total_realized_pnl_usd?: string | number;
  total_fees_usd?: string | number;
  realized_pnl?: RealizedCashLedgerWindow | null;
  account_statuses?: DeskPublicVenueLedgerStatus[];
  positions?: DeskPublicPosition[];
  closed_positions?: DeskPublicClosedPosition[];
  orders?: DeskPublicOrder[];
  trades?: DeskPublicTrade[];
}

export interface HedgedPosition {
  id: string;
  account_id?: string;
  long_account_id?: string;
  short_account_id?: string;
  exchange: ExchangeId;
  short_exchange?: ExchangeId;
  long_instrument?: InstrumentType;
  symbol: string;
  base_qty: string | number;
  notional_usd?: string | number;
  entry_spot_price?: string | number;
  current_spot_price?: string | number;
  entry_perp_price?: string | number;
  current_perp_price?: string | number;
  spot_unrealized_pnl_usd?: string | number;
  perp_unrealized_pnl_usd?: string | number;
  cumulative_funding_usd?: string | number;
  total_fees_usd?: string | number;
  net_pnl_usd?: string | number;
  current_apr_pct?: string | number;
  leverage?: string | number;
  perp_liquidation_price?: string | number;
  distance_to_liq_pct?: string | number;
  opened_at_ms?: number;
  last_funding_settled_ms?: number;
  closed_at_ms?: number | null;
  close_reason?: string | null;
  status: 'open' | 'closed' | string;
  opening_strategy_ids?: string[];
  closing_strategy_ids?: string[];
}

export interface ExchangeWalletView {
  account_id?: string;
  exchange: ExchangeId;
  spot_balances: Record<string, string | number>;
  perp_positions?: Record<string, string | number>;
  perp_collateral_usdt?: string | number;
  estimated_equity_usd?: string | number;
  estimated_total_usd?: string | number;
}

export type OrderDeliveryCertainty =
  | 'confirmed'
  | 'rejected_zero_exposure'
  | 'ambiguous_timeout';

export interface ExecutionLegResult {
  leg_index?: number;
  exchange: ExchangeId;
  account_id?: string | null;
  symbol: string;
  instrument: InstrumentType;
  side: 'buy' | 'sell' | string;
  requested_qty?: string | number;
  filled_qty: string | number;
  avg_fill_price: string | number;
  fee_usd?: string | number;
  fee_in_base_qty?: string | number;
  quote_to_usd_fx?: string | number | null;
  success?: boolean;
  is_rollback?: boolean;
  certainty?: OrderDeliveryCertainty;
  exchange_order_id?: string | null;
  error?: string | null;
  latency_us?: number;
}

export type DataFidelity = 'raw_l2' | 'feature_only' | 'synthetic';

export type ExecutionRole = 'entry' | 'exit' | 'rollback' | 'atomic';

export interface EdgeEstimate {
  opportunity_id: string;
  algorithm: string;
  symbol: string;
  venues: ExchangeId[];
  calibrated_notional_usd: string | number;
  max_notional_usd: string | number;
  feature_snapshot_hash: string;
  model_id: string;
  model_hash: string;
  cost_model_version: string;
  data_fidelity: DataFidelity;
  created_at_ms: number;
  decision_ts_ms: number;
  recv_ts_ms: number;
  valid_until_ms: number;
  horizon_ms: number;
  mean_net_bps: string | number;
  lower_net_bps: string | number;
  p_win: string | number;
  sample_n: number;
  independent_clusters: number;
  regime_tag?: string | null;
}

export interface ArchivedInstanceHistorySummary {
  instance_id: string;
  executions_count: number;
  realized_pnl_usd: string | number;
  total_fees_usd: string | number;
}

export interface HistoryCutoverManifest {
  schema_version: number;
  history_cutover_ts_ms: number;
  archived_executions_count: number;
  archived_opportunities_count: number;
  archived_executions_net_pnl_usd: string | number;
  archived_executions_fees_usd: string | number;
  archived_exchange_30d_net_pnl_usd?: string | number | null;
  executions_backup_table: string;
  executions_migrated_table: string;
  opportunities_backup_table: string;
  executions_backup_sha256: string;
  opportunities_backup_sha256: string;
  instance_summaries: ArchivedInstanceHistorySummary[];
}

export interface ExecutionReport {
  schema_version?: number;
  execution_instance_id?: string | null;
  execution_id: string;
  opportunity_id?: string;
  round_trip_id?: string | null;
  execution_role?: ExecutionRole;
  cost_model_version?: string | null;
  strategy: string;
  symbol?: string;
  summary?: string;
  status: 'filled' | 'rolled_back' | 'rollback_failed' | 'rejected_by_risk' | string;
  notional_usd?: string | number;
  calibrated_ev_usd?: string | number | null;
  realized_pnl_usd?: string | number;
  total_fees_usd?: string | number;
  legs?: ExecutionLegResult[];
  leg_results?: ExecutionLegResult[];
  rollback_results?: ExecutionLegResult[];
  total_latency_us?: number;
  timestamp_ms: number;
  notes?: string;
}

export interface PlannedLeg {
  leg_index: number;
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  side: 'buy' | 'sell' | string;
  expected_price: string | number;
  quantity: string | number;
  client_order_id?: string | null;
  reduce_only?: boolean;
}

export interface ArbitrageOpportunity {
  schema_version?: number;
  id: string;
  detected_at_ms: number;
  strategy: string;
  algorithm?: string | null;
  symbol?: string;
  route_key: string;
  summary?: string;
  raw_spread_bps?: string | number;
  estimated_cost_bps?: string | number;
  factor_score_bps: string | number;
  edge_estimate?: EdgeEstimate | null;
  notional_usd?: string | number;
  calibrated_ev_usd?: string | number | null;
  annualized_yield_pct?: string | number | null;
  legs?: PlannedLeg[];
}

export interface StrategyGateNoticeView {
  code: string;
  message: string;
  updated_at_ms: number;
}

export interface KlineInstanceProfile {
  family: string;
  family_label_zh: string;
  family_label_en: string;
  timeframe: string;
  venue: ExchangeId;
  execution_mode: 'paper' | 'live' | string;
  gate_tier: string;
  account_label?: string | null;
  param_summary_zh: string;
  latest_indicator_summary: string;
  equity_usd: string | number;
  net_pnl_usd: string | number;
  unrealized_pnl_usd?: string | number;
  total_net_pnl_usd?: string | number;
  fees_paid_usd: string | number;
  funding_net_usd: string | number;
  current_drawdown_pct: string | number;
  max_drawdown_circuit_breaker_pct: string | number;
  circuit_broken: boolean;
  circuit_break_reason?: string | null;
  ambiguous_quarantined: boolean;
  last_live_error?: string | null;
  ledger_trades_count: number;
  open_positions_count: number;
  open_position_summary_zh?: string | null;
  open_position_summary_en?: string | null;
  source_paper_strategy_id?: string | null;
  promoted_live_instance_id?: string | null;
  candidate?: Record<string, unknown> | null;
}

export interface InstanceLiveMonitorView {
  instance_id: string;
  name: string;
  archetype?: StrategyArchetype;
  stage?: InstanceLifecycleStage;
  enabled: boolean;
  /** 执行状态独立于配置开关，包含挂起、暂停新单和运行受限的原因。 */
  status_code?: string;
  status_reason_zh?: string | null;
  status_reason_en?: string | null;
  status_resolution_zh?: string | null;
  status_resolution_en?: string | null;
  pause_new_orders?: boolean;
  pause_new_orders_cause?: string | null;
  allocated_capital_usd?: string | number;
  order_notional_usd?: string | number;
  min_net_spread_bps?: string | number;
  target_leverage?: string | number;
  symbols?: string[];
  symbols_count?: number;
  uses_spot?: boolean;
  uses_perp?: boolean;
  candidates_scanned_count?: number;
  qualified_triggers_count?: number;
  best_candidate_edge_bps?: string | number | null;
  best_candidate_symbol?: string | null;
  last_candidate_edge_bps?: string | number | null;
  last_candidate_symbol?: string | null;
  last_candidate_route?: string | null;
  last_candidate_at_ms?: number | null;
  realized_pnl_usd?: string | number;
  closed_pnl_usd?: string | number;
  closed_gross_pnl_usd?: string | number;
  cumulative_fees_usd?: string | number;
  fee_pnl_usd?: string | number;
  unrealized_pnl_usd?: string | number;
  trades_count?: number;
  filled_trades_count?: number;
  rolled_back_trades_count?: number;
  rejected_trades_count?: number;
  closed_trades_count?: number;
  winning_trades_count?: number;
  losing_trades_count?: number;
  win_rate_pct?: string | number | null;
  profit_factor?: string | number | null;
  shadow_signals_count?: number;
  open_positions_count?: number;
  bound_exchanges?: ExchangeId[];
  venue_rtts_ms?: Array<[ExchangeId, number]>;
  assigned_node_id?: string | null;
  assigned_region?: string | null;
  node_region?: string | null;
  node_online?: boolean;
  max_loss_usd?: string | number;
  current_tracked_loss_usd?: string | number;
  loss_guard_tripped?: boolean;
  loss_guard_reason?: string | null;
  alpha_decay_50ms_survival_pct?: string | number;
  last_execution_at_ms?: number | null;
  last_gate_notice?: StrategyGateNoticeView | null;
  recent_executions?: ExecutionReport[];
  recent_candidates?: ArbitrageOpportunity[];
  kline_profile?: KlineInstanceProfile | null;
}

export interface WorkerVenueLatency {
  exchange: ExchangeId;
  rtt_ms: number;
  ws_connected: boolean;
}

export interface WorkerNodeSnapshot {
  node_id: string;
  hostname?: string;
  region: string;
  listen_addr?: string;
  status: 'online' | 'draining' | 'offline' | string;
  draining?: boolean;
  node_lease_epoch: number;
  cpu_usage_pct?: number;
  memory_mb?: number;
  rss_mem_mb?: number;
  active_shards?: number;
  assigned_instance_ids: string[];
  venue_latencies?: WorkerVenueLatency[];
  last_heartbeat_ms: number;
}

export interface StrategyAssignmentLease {
  instance_id: string;
  strategy_name?: string;
  assigned_node_id: string;
  assigned_region?: string;
  lease_epoch: number;
  placement_policy: PlacementPolicy | string;
  pinned_node_id?: string | null;
  target_node_id?: string | null;
  lease_expires_at_ms?: number;
}

export interface FleetFailoverEvent {
  event_id?: string;
  timestamp_ms: number;
  instance_id: string;
  strategy_name?: string;
  from_node_id: string;
  to_node_id: string;
  new_lease_epoch: number;
  trigger_reason?: string;
  reason?: string;
}

export interface FleetClusterView {
  control_plane_epoch?: number;
  online_workers_count?: number;
  draining_workers_count?: number;
  offline_workers_count?: number;
  auto_failover_enabled?: boolean;
  lease_ttl_ms?: number;
  heartbeat_timeout_ms?: number;
  nodes?: WorkerNodeSnapshot[];
  assignments?: StrategyAssignmentLease[];
  recent_failovers?: FleetFailoverEvent[];
}

export interface OrderBookLevel {
  price: string | number;
  quantity: string | number;
}

export interface OrderBookView {
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  bids?: OrderBookLevel[];
  asks?: OrderBookLevel[];
  best_bid?: string | number;
  best_ask?: string | number;
  spread_bps?: string | number;
  timestamp_ms: number;
  sequence?: number;
  source?: string;
}

export interface FundingRateView {
  exchange: ExchangeId;
  symbol: string;
  funding_rate: string | number;
  mark_price?: string | number;
  index_price?: string | number;
  annualized_pct?: string | number;
  next_funding_time_ms?: number;
  timestamp_ms?: number;
}

export interface SystemAlertView {
  id: string;
  timestamp_ms: number;
  severity: 'info' | 'warning' | 'critical' | string;
  category?: string;
  title?: string;
  message: string;
  acknowledged?: boolean;
}

export interface AlgorithmOpportunityStat {
  algorithm_key: string;
  label_zh?: string;
  label_en?: string;
  archetype_key?: StrategyArchetype;
  opportunities_count: number;
  share_pct?: string | number;
  avg_factor_score_bps?: string | number;
  max_factor_score_bps?: string | number;
  cumulative_calibrated_ev_usd?: string | number;
  unique_symbols_count?: number;
  top_symbol?: string | null;
  last_route_key?: string | null;
  last_detected_at_ms?: number | null;
}

export interface PnlWaterfallSnapshot {
  gross_spread_usd?: string | number;
  funding_income_usd?: string | number;
  maker_rebates_usd?: string | number;
  basis_convergence_usd?: string | number;
  taker_fees_usd?: string | number;
  slippage_cost_usd?: string | number;
  rollback_friction_usd?: string | number;
  borrow_interest_usd?: string | number;
  net_realized_pnl_usd?: string | number;
  by_strategy?: Record<string, string | number>;
  by_symbol?: Record<string, string | number>;
  by_exchange?: Record<string, string | number>;
}

export interface DustItemView {
  exchange: ExchangeId;
  asset: string;
  dust_qty: string | number;
  estimated_usd?: string | number;
  sweepable?: boolean;
}

export interface TriangularCycleConfig {
  name: string;
  exchange?: ExchangeId;
  quote_asset: string;
  intermediate_a: string;
  intermediate_b: string;
  leg1_symbol: string;
  leg2_symbol: string;
  leg3_symbol: string;
}

export interface AlphaDecaySample {
  opportunity_id: string;
  symbol: string;
  route_key: string;
  initial_factor_score_bps: string | number;
  edge_after_50ms_bps: string | number;
  edge_after_150ms_bps: string | number;
  survived_50ms: boolean;
  timestamp_ms: number;
}

export interface AlphaDecaySummary {
  total_samples: number;
  survival_rate_50ms_pct: string | number;
  avg_initial_edge_bps: string | number;
  avg_decay_50ms_bps: string | number;
  recent_samples?: AlphaDecaySample[];
}

export interface MacroHedgeAssetRow {
  asset: string;
  total_spot_inventory: string | number;
  macro_perp_short_qty: string | number;
  net_unhedged_qty: string | number;
  unhedged_beta_usd: string | number;
  coverage_pct: string | number;
}

export interface MacroHedgeSnapshot {
  auto_sync_enabled?: boolean;
  hedge_exchange?: ExchangeId;
  total_spot_beta_usd?: string | number;
  total_hedged_usd?: string | number;
  net_unhedged_beta_usd?: string | number;
  overall_coverage_pct?: string | number;
  rows?: MacroHedgeAssetRow[];
}

export interface InFlightTransfer {
  transfer_id: string;
  asset: string;
  amount: string | number;
  chain_fee?: string | number;
  net_arrival_amount?: string | number;
  usd_value?: string | number;
  from_exchange: ExchangeId;
  to_exchange: ExchangeId;
  chain: string;
  status: 'in_flight' | 'credited' | string;
  initiated_at_ms: number;
  eta_arrival_ms?: number;
  completed_at_ms?: number | null;
}

export interface HlpVaultSnapshot {
  vault_address?: string;
  vault_name?: string;
  apr_pct?: string | number;
  tvl_usd?: string | number;
  leader_commission_pct?: string | number;
  allow_deposits?: boolean;
  user_wallet_address?: string;
  deposited_equity_usdc?: string | number;
  locked_until_ms?: number | null;
  remaining_lockup_secs?: number;
  can_withdraw?: boolean;
  lockup_hours?: number;
  execution_mode_label?: string;
  status?: string;
  last_synced_at_ms?: number;
  last_error?: string | null;
}

export interface TreasuryView {
  wallet_equity_usd?: string | number;
  in_flight_usd?: string | number;
  total_protected_nav_usd?: string | number;
  macro_hedge?: MacroHedgeSnapshot;
  in_flight_transfers?: InFlightTransfer[];
  last_reconciliation?: {
    checked_at_ms: number;
    status: string;
    total_accounts_checked: number;
    max_drift_usd: string | number;
  } | null;
  hlp_vault?: HlpVaultSnapshot;
}

export interface ShardWorkerSnapshot {
  shard_id: number;
  assigned_symbols_count: number;
  sample_symbols?: string[];
  pending_dirty_symbols: number;
  max_queue_depth_seen?: number;
  enqueued_ticks_total?: number;
  conflated_ticks_total?: number;
  conflation_saved_pct?: string | number;
  evaluations_run_total: number;
  last_eval_us: number;
  p99_eval_us?: number;
}

export interface StrategySandboxSnapshot {
  strategy_id: string;
  label: string;
  status: 'healthy' | 'throttled_sla' | 'quarantined_panic' | 'quarantined_latency_sla' | string;
  evaluations_total: number;
  panics_caught_total: number;
  sla_breaches_total?: number;
  sla_budget_us?: number;
  last_eval_us: number;
  p99_eval_us: number;
  max_eval_us?: number;
  last_error?: string | null;
}

export interface StressBenchmarkReport {
  simulated_pairs: number;
  simulated_strategies: number;
  worker_shards: number;
  burst_ticks_injected: number;
  conflated_stale_ticks?: number;
  conflation_ratio_pct?: string | number;
  actual_strategy_evals?: number;
  naive_monolith_evals?: number;
  inverted_index_pruned_pct?: string | number;
  elapsed_ms: number;
  throughput_ticks_per_sec: number;
  p50_shard_eval_us?: number;
  p99_shard_eval_us: number;
  timestamp_ms?: number;
}

export interface ClusterRuntimeView {
  architecture_version?: string;
  active_node_role?: string;
  worker_shards_count?: number;
  indexed_symbols_count?: number;
  indexed_strategy_bindings?: number;
  inverted_index_pruned_pct?: string | number;
  shards?: ShardWorkerSnapshot[];
  sandboxes?: StrategySandboxSnapshot[];
  last_benchmark?: StressBenchmarkReport | null;
}

export interface SubscriptionGovernorConfig {
  default_depth_tier: DepthTier;
  default_push_speed: PushSpeed;
  max_streams_per_ws_shard: number;
  subscribe_batch_size: number;
  subscribe_batch_interval_ms: number;
  auto_prune_unused_topics: boolean;
}

export interface SubscriptionTopicView {
  exchange: ExchangeId;
  symbol: string;
  instrument: InstrumentType;
  depth_tier: DepthTier;
  native_channel: string;
}

export interface WsShardView {
  shard_id: string;
  exchange: ExchangeId;
  stream_count: number;
  max_capacity: number;
  subscribe_batches_count?: number;
  estimated_kbps?: string | number;
  topics?: SubscriptionTopicView[];
}

export interface SubscriptionPlanView {
  config?: SubscriptionGovernorConfig;
  active_topics_count?: number;
  pruned_idle_topics_count?: number;
  total_ws_shards?: number;
  estimated_total_kbps?: string | number;
  bandwidth_saved_pct?: string | number;
  resync_events_total?: number;
  shards?: WsShardView[];
  active_topics?: SubscriptionTopicView[];
}

export interface ParquetFileEntry {
  file_name: string;
  size_bytes: number;
  rows_count: number;
  modified_at_ms: number;
}

export interface MlAutoTrainStatusView {
  auto_train_enabled?: boolean;
  training_in_progress?: boolean;
  stage?: string;
  min_train_rows_required?: number;
  retrain_interval_secs?: number;
  active_generation?: number;
  active_entry_threshold_bps?: string | number;
  last_train_at_ms?: number | null;
  last_train_duration_ms?: number;
  last_train_rows?: number;
  last_oos_rows?: number;
  last_oos_signals?: number;
  last_oos_win_rate_pct?: string | number;
  last_oos_avg_net_bps?: string | number;
  last_oos_ic?: string | number;
  gate_passed?: boolean;
  gate_summary?: string;
  top_features?: Array<{ feature_name: string; importance_pct: string | number }>;
}

export interface FeatureStoreStatusView {
  enabled?: boolean;
  storage_dir?: string;
  sample_interval_secs?: number;
  label_horizon_secs?: number;
  feature_columns_count?: number;
  active_symbols_tracked?: number;
  pending_alignment_rows?: number;
  matured_rows_flushed_total?: number;
  parquet_files_count?: number;
  total_disk_bytes?: number;
  latest_file_name?: string | null;
  last_flush_at_ms?: number | null;
  files?: ParquetFileEntry[];
  ml_auto_train?: MlAutoTrainStatusView;
}

export type LakeDatasetKindView =
  | 'orderbook_l2'
  | 'market_aux'
  | 'feature_store'
  | 'models'
  | 'trade_outcomes';

export type DiskWatermarkStateView =
  | 'normal'
  | 'elevated_evict_verified'
  | 'critical_pause_tape';

export interface IngestionShardLeaseView {
  node_id: string;
  lease_epoch: number;
  assigned_exchanges: ExchangeId[];
  lease_ttl_ms: number;
  issued_at_ms: number;
}

export interface LakeArchivedObjectView {
  object_key: string;
  file_name: string;
  dataset: LakeDatasetKindView;
  region: string;
  node_id: string;
  rows_count: number;
  size_bytes: number;
  crc64_ecma: string;
  sha256_hex: string;
  verified_on_oss: boolean;
  created_at_ms: number;
}

export interface DataNodeInfoView {
  node_id: string;
  region: string;
  zone: string;
  status: string;
  lease_epoch: number;
  assigned_exchanges: ExchangeId[];
  active_ws_streams: number;
  recorded_book_frames_total: number;
  dropped_tape_frames_total: number;
  spool_pending_bytes: number;
  uploaded_objects_total: number;
  uploaded_bytes_total: number;
  crc64_verified_total: number;
  upload_errors_total: number;
  disk_used_pct: string | number;
  watermark_state: DiskWatermarkStateView;
  active_gbdt_generation: number;
  last_heartbeat_ms: number;
  last_upload_at_ms?: number | null;
}

export interface DataLakeStatusView {
  oss_enabled?: boolean;
  oss_bucket_masked?: string;
  online_data_nodes?: number;
  total_uploaded_objects?: number;
  total_uploaded_bytes?: number;
  total_spool_pending_bytes?: number;
  active_gbdt_generation?: number;
  watermark_state?: DiskWatermarkStateView;
  data_nodes?: DataNodeInfoView[];
  ingestion_leases?: IngestionShardLeaseView[];
  recent_objects?: LakeArchivedObjectView[];
}

export interface SharedTelemetryStateView {
  _partial?: boolean;
  _view?: string;
  _heartbeat?: boolean;
  /** 后端进程启动随机纪元 ID；变更时代表后端重启，前端必须立即重置旧水位并触发全量重水合。 */
  boot_epoch_id?: string;
  /** 后端同启动纪元内严格单调递增快照发布序号；同纪元内唯一用于判定乱序旧帧。 */
  snapshot_seq?: number;
  timestamp_ms?: number;
  snapshot_at_ms?: number;
  /** 服务端权威快照生成毫秒时间戳（同纪元无 snapshot_seq 时的主时间水位）。 */
  generated_at_ms?: number;
  stats?: EngineStatsSnapshot;
  risk?: RiskStatusView;
  positions?: HedgedPosition[];
  wallets?: ExchangeWalletView[];
  exchange_ledger?: DeskPublicExchangeLedger;
  live_strategies?: InstanceLiveMonitorView[];
  strategy_labels?: Array<{
    instance_id: string;
    name: string;
    archetype?: StrategyArchetype;
    stage?: InstanceLifecycleStage;
    enabled?: boolean;
  }>;
  recent_executions?: ExecutionReport[];
  recent_opportunities?: ArbitrageOpportunity[];
  algorithm_stats?: AlgorithmOpportunityStat[];
  books?: OrderBookView[];
  funding?: FundingRateView[];
  alerts?: SystemAlertView[];
  treasury?: TreasuryView;
  waterfall?: PnlWaterfallSnapshot;
  dust?: DustItemView[];
  discovered_triangles?: TriangularCycleConfig[];
  alpha_decay?: AlphaDecaySummary;
  fleet?: FleetClusterView;
  cluster?: ClusterRuntimeView;
  subscriptions?: SubscriptionPlanView;
  quant_feature_store?: FeatureStoreStatusView;
  data_lake?: DataLakeStatusView;
  history_cutover?: HistoryCutoverManifest | null;
}

export interface StrategyRecordsPayload {
  attribution?: 'execution' | 'bound';
  /** 权威账本最近完成同步毫秒时间戳（<= 0 或缺失代表尚未完成首次同步）。 */
  last_synced_at_ms?: number;
  updated_at_ms?: number;
  strategies?: InstanceLiveMonitorView[];
  positions?: DeskPublicPosition[];
  hedges?: HedgedPosition[];
  executions?: ExecutionReport[];
  history?: DeskPublicClosedPosition[];
  orders?: Array<DeskPublicOrder & { strategy_ids?: string[] }>;
  trades?: Array<DeskPublicTrade & { strategy_ids?: string[] }>;
  candidates?: ArbitrageOpportunity[];
  balances?: Array<{
    account_id?: string;
    exchange: ExchangeId;
    asset: string;
    amount: string | number;
    estimated_usd?: string | number;
    usd_price?: string | number;
    usd_value?: string | number;
    is_quote_currency?: boolean;
    strategy_ids?: string[];
  }>;
}
