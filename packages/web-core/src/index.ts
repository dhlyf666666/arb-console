/**
 * `@arb/web-core` 零管理面共享前端底座统一导出入口：
 * Apple HIG 设计令牌、双语引擎、WebAuthn、共享传输与有界单槽遥测状态仓、精确 `BigInt` 对账数学与策略规格。
 */

export * from './types/shared';
export * from './i18n/I18nContext';
export * from './config/strategySpecs';
export * from './config/tradeRecords';
export * from './runtime/apiOrigin';
export * from './runtime/httpClient';
export * from './runtime/telemetryStore';
export * from './runtime/wsClient';
export * from './components/TradeRecords';
export * from './utils/format';
export * from './utils/webauthn';
export * from './utils/totpQrSvg';
export * from './utils/reconciliationMath';
export * from './utils/recordsEngine';
export * from './components/ConsoleFrame';
export * from './components/ConsoleNavigation';
export * from './components/ConsoleToolbar';
export * from './components/LiveBoard';
export * from './components/RecordStatus';
export * from './components/PnlAmount';
export * from './components/StrategyExecutionOverview';
export * from './components/StrategyRecordsTable';
export * from './components/StrategyRecordList';
export * from './components/StrategyStatus';
