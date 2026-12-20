/** 同一交易明细入口下独立订阅的两种视图。 */
export interface RecordViews<V extends string> {
  strategy: V;
  ledger: V;
}

export const strategyRecordTabs = {
  positions: { zh: '当前持仓', en: 'Positions', terms: '对冲持仓 在途仓位 策略持仓 当前仓位 open positions' },
  executions: { zh: '成交与回滚', en: 'Executions', terms: '回滚 回滚失败 策略成交 成交流水 交易记录 执行记录 双腿成交 rollback fills' },
  history: { zh: '仓位历史', en: 'Position History', terms: '已平仓 历史持仓 历史仓位 平仓记录 closed' },
  orders: { zh: '委托订单', en: 'Orders', terms: '策略订单 历史订单 挂单 撤单' },
  trades: { zh: '交易所成交', en: 'Exchange Fills', terms: '成交记录 成交号 撮合 trades' },
  candidates: { zh: '候选差价', en: 'Candidate Spreads', terms: '候选价差 触发条件 开单门槛' },
  balances: { zh: '现货余额', en: 'Spot Balances', terms: '账户余额 币种余额 现货持仓 钱包 可用资金' },
} as const;

export const ledgerRecordTabs = {
  positions: { zh: '实时仓位', en: 'Positions', terms: '交易所持仓 账户持仓 合约持仓 实盘仓位' },
  orders: { zh: '委托订单', en: 'Orders', terms: '交易所订单 挂单 撤单 历史订单 订单号 委托单' },
  trades: { zh: '成交记录', en: 'Fills', terms: '交易所成交 交易流水 撮合成交 成交号 trades' },
} as const;

/** 用两端各自的订阅标识生成页面索引和搜索词，保留按来源直达标签的能力。 */
export function tradeRecordsPages<V extends string, G extends string>(groupId: G, records: RecordViews<V>) {
  return [
    {
      view: records.strategy,
      groupId,
      records,
      zh: ['交易明细', '按策略查看对冲持仓、成交和回滚'],
      en: ['Trading Records', 'Trace positions, executions and rollbacks by strategy'],
      terms: '全部策略明细 策略记录 汇总 策略总览 执行记录 影子策略 跨策略 All Strategy Records',
      tabs: strategyRecordTabs,
    },
    {
      view: records.ledger,
      groupId,
      records,
      zh: ['交易所账本', '核对交易所实仓、委托和成交，含未关联仓位'],
      en: ['Exchange Ledger', 'Check exchange records, including positions without a strategy'],
      terms: '交易所订单与仓位 交易所持仓 账户持仓 真实仓位 实仓 幽灵仓位 对账 挂单 成交号 exchange ledger',
      tabs: ledgerRecordTabs,
    },
  ] as const;
}
