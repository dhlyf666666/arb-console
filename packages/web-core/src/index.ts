/**
 * `@arb/web-core` 零管理面共享前端底座统一导出入口（Apple HIG 设计令牌、双语引擎、WebAuthn、对账数学与 18 策略规格）。
 */

export * from './types/shared';
export * from './i18n/I18nContext';
export * from './config/strategySpecs';
export * from './config/tradeRecords';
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
