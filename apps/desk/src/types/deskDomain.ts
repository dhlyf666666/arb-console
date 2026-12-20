/**
 * ArbitrageOS Observation Desk 物理隔离只读领域类型（零管理面写模型、零账户密钥模型）。
 * 严格对齐后端编译期白名单 `DeskPublicReadModel` 单一事实源；顶层不含 `execution_mode`，统一收敛于 `stats.execution_mode`。
 */

import type { SharedTelemetryStateView } from '@arb/web-core';

export {
  ALL_EXCHANGES,
  type AlgorithmOpportunityStat,
  type AlphaDecaySample,
  type AlphaDecaySummary,
  type ArbitrageOpportunity,
  type ClusterRuntimeView,
  type DataLakeStatusView,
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
  type InstanceLifecycleStage,
  type InstanceLiveMonitorView,
  type InstrumentType,
  type MlAutoTrainStatusView,
  type OrderBookLevel,
  type OrderBookView,
  type ParquetFileEntry,
  type PasskeyCredentialPublic,
  type PnlWaterfallSnapshot,
  type RealizedCashLedgerWindow,
  type RiskRejectionEvent,
  type RiskStatusView,
  type ShardWorkerSnapshot,
  type SharedTelemetryStateView,
  type StrategyArchetype,
  type StrategyRecordsPayload,
  type StrategySandboxSnapshot,
  type SubscriptionPlanView,
  type SystemAlertView,
  type TreasuryView,
  type TriangularCycleConfig,
  type WorkerNodeSnapshot,
  type WorkerVenueLatency,
} from '@arb/web-core';

export interface DeskSession {
  session_id: string;
  token: string;
  username: string;
  display_name: string;
  role: string;
  portal: 'desk';
  created_at_ms: number;
  expires_at_ms: number;
}

export type DeskStatePayload = SharedTelemetryStateView;
