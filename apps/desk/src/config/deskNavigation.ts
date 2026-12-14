import type { NavIcon } from '@arb/web-core';

/**
 * 只读观测台 Apple HIG 双层级折叠侧边栏导航定义与模糊快捷跳转引擎（覆盖 5 大域 17 个只读页面）。
 */

export type DeskGroupId =
  | 'dgrp-overview'
  | 'dgrp-portfolio'
  | 'dgrp-signals'
  | 'dgrp-markets'
  | 'dgrp-system';

export type DeskViewId =
  | 'desk-overview'
  | 'desk-waterfall'
  | 'desk-live-monitor'
  | 'desk-strategy-records'
  | 'desk-exchange-ledger'
  | 'desk-derivatives'
  | 'desk-oms'
  | 'desk-opportunities'
  | 'desk-leaderboard'
  | 'desk-decay'
  | 'desk-quant'
  | 'desk-market'
  | 'desk-funding'
  | 'desk-ws'
  | 'desk-shields'
  | 'desk-fleet'
  | 'desk-cluster';

export interface DeskNavTabEntry {
  zh: string;
  en: string;
  terms: string;
}

export interface DeskNavPageDefinition {
  view: DeskViewId;
  groupId: DeskGroupId;
  zh: readonly [title: string, description: string];
  en: readonly [title: string, description: string];
  terms: string;
  tabs?: Record<string, DeskNavTabEntry>;
}

export interface DeskNavGroupDefinition {
  icon: NavIcon;
  id: DeskGroupId;
  zh: readonly [title: string, subtitle: string];
  en: readonly [title: string, subtitle: string];
  pages: readonly DeskNavPageDefinition[];
}

export const DESK_MENU_GROUPS: readonly DeskNavGroupDefinition[] = [
  {
    id: 'dgrp-overview',
    icon: 'chart',
    zh: ['收益与策略', '净值、盈亏构成、策略运行'],
    en: ['Performance', 'Equity, profit and strategies'],
    pages: [
      {
        view: 'desk-overview',
        groupId: 'dgrp-overview',
        zh: ['收益总览', '查看账户净值、累计净利润、今日回撤和策略概况。'],
        en: ['Performance Overview', 'Track equity, cumulative net profit, daily drawdown and strategy status.'],
        terms: '总资产 资金 盈亏 曲线 收入 利润 PnL 净值 资产总览 HLP 金库',
      },
      {
        view: 'desk-waterfall',
        groupId: 'dgrp-overview',
        zh: ['盈亏构成', '拆分价差、资金费、返佣、手续费和滑点，查看利润来源。'],
        en: ['PnL Breakdown', 'Break down spreads, funding, rebates, fees and slippage.'],
        terms: '收益构成账单 净利润归因 手续费 成本 盈亏分析 PnL 收益来源',
      },
      {
        view: 'desk-live-monitor',
        groupId: 'dgrp-overview',
        zh: ['实盘运行看板', '查看实盘和小额试跑策略的运行状态、节点延迟和开单进度。'],
        en: ['Live Strategy Monitor', 'Check live and trial strategies, worker latency and entry proximity.'],
        terms: '实盘监控 实盘策略实况 运行中 停机 卡片 策略详情 价差 套利 rtt live',
      },
      {
        view: 'desk-strategy-records',
        groupId: 'dgrp-overview',
        zh: ['全部策略明细', '按策略、交易所和币对筛选持仓、订单、成交与候选差价。'],
        en: ['All Strategy Records', 'Filter positions, orders, executions and spreads by strategy, exchange or pair.'],
        terms: '全部策略 汇总 策略总览 执行记录 影子策略 跨策略 交易明细',
        tabs: {
          positions: { zh: '当前持仓', en: 'Positions', terms: '对冲持仓 在途仓位 策略持仓 当前仓位 open positions' },
          executions: { zh: '成交与回滚', en: 'Executions', terms: '回滚 回滚失败 策略成交 成交流水 交易记录 执行记录 双腿成交 rollback fills' },
          history: { zh: '仓位历史', en: 'Position History', terms: '已平仓 历史持仓 历史仓位 平仓记录 closed' },
          orders: { zh: '委托订单', en: 'Orders', terms: '策略订单 历史订单 挂单 撤单' },
          trades: { zh: '交易所成交', en: 'Exchange Fills', terms: '成交记录 成交号 撮合 交易明细 trades' },
          candidates: { zh: '候选差价', en: 'Candidate Spreads', terms: '候选价差 触发条件 开单门槛' },
          balances: { zh: '现货余额', en: 'Spot Balances', terms: '账户余额 币种余额 现货持仓 钱包 可用资金' },
        },
      },
    ],
  },
  {
    id: 'dgrp-portfolio',
    icon: 'wallet',
    zh: ['持仓与交易', '交易所账本、对冲风险、执行流水'],
    en: ['Positions & Trades', 'Ledger, hedges and executions'],
    pages: [
      {
        view: 'desk-exchange-ledger',
        groupId: 'dgrp-portfolio',
        zh: ['交易所账本', '核对交易所同步的合约仓位、委托订单和逐笔成交。'],
        en: ['Exchange Ledger', 'Reconcile positions, orders and individual fills reported by the exchanges.'],
        terms: '交易所订单与仓位 交易所持仓 账户持仓 真实仓位 对账 挂单 成交号 exchange ledger',
        tabs: {
          positions: { zh: '实时仓位', en: 'Positions', terms: '交易所持仓 账户持仓 合约持仓 实盘仓位' },
          orders: { zh: '委托订单', en: 'Orders', terms: '交易所订单 挂单 撤单 历史订单 订单号 委托单' },
          trades: { zh: '成交记录', en: 'Fills', terms: '交易所成交 交易流水 撮合成交 成交号 trades' },
        },
      },
      {
        view: 'desk-derivatives',
        groupId: 'dgrp-portfolio',
        zh: ['对冲持仓风险', '展开组合核对各腿强平价和保证金，检查未关联实仓。'],
        en: ['Hedge Risk', 'Inspect liquidation prices, margin and unmatched positions.'],
        terms: '期现对冲持仓 爆仓 仓位风险 合约风险 清算',
      },
      {
        view: 'desk-oms',
        groupId: 'dgrp-portfolio',
        zh: ['执行流水与导出', '按执行结果核对双腿成交和回滚，导出 CSV 对账单。'],
        en: ['Executions & Export', 'Review paired fills and rollbacks by outcome and export a CSV statement.'],
        terms: '历史成交流水 全局成交 成交明细 成交记录 CSV 对账 导出 失败',
        tabs: {
          executions: { zh: '成交流水', en: 'Executions', terms: '导出 CSV' },
          dust: { zh: '碎币余额', en: 'Dust Balances', terms: '零散余额' },
          triangles: { zh: '三角套利路径', en: 'Triangular Routes', terms: '三角闭环' },
        },
      },
    ],
  },
  {
    id: 'dgrp-signals',
    icon: 'signal',
    zh: ['机会与信号', '实时机会、算法排名、信号衰减'],
    en: ['Signals & Analysis', 'Opportunities and model results'],
    pages: [
      {
        view: 'desk-opportunities',
        groupId: 'dgrp-signals',
        zh: ['实时套利机会', '按算法查看最新币对、交易路径、扣费后价差和预估收益。'],
        en: ['Live Opportunities', 'Inspect recent routes, spreads after fees and estimated returns by algorithm.'],
        terms: '实时机会信号 最新信号 净差价 机会流',
      },
      {
        view: 'desk-leaderboard',
        groupId: 'dgrp-signals',
        zh: ['算法信号排行', '按捕获机会数比较算法，查看平均差价和累计理论收益。'],
        en: ['Algorithm Rankings', 'Compare signal counts, average spreads and estimated profit by algorithm.'],
        terms: '算法对比榜 排名 排行榜 信号次数 机会占比 leaderboard',
      },
      {
        view: 'desk-decay',
        groupId: 'dgrp-signals',
        zh: ['信号衰减', '比较信号出现 50 毫秒与 150 毫秒后还剩多少可交易价差。'],
        en: ['Signal Decay', 'Compare the spread remaining 50 ms and 150 ms after detection.'],
        terms: '信号衰减实测 存活率 50ms 150ms 速度 残余 衰减',
      },
      {
        view: 'desk-quant',
        groupId: 'dgrp-signals',
        zh: ['量化模型表现', '查看模型训练状态、模拟信号到期后的胜率和扣费收益。'],
        en: ['Model Performance', 'Check model training, simulated win rate and returns after fees at expiry.'],
        terms: 'AI 验真 模型训练 量化验真 GBDT 样本 特征 预测',
      },
    ],
  },
  {
    id: 'dgrp-markets',
    icon: 'market',
    zh: ['行情与费率', '买卖盘口、资金费率、行情连接'],
    en: ['Markets & Rates', 'Order books, funding and feeds'],
    pages: [
      {
        view: 'desk-market',
        groupId: 'dgrp-markets',
        zh: ['实时买卖盘口', '对比各交易所的买一、卖一、报价深度和点差。'],
        en: ['Live Order Books', 'Compare best bids, asks, depth and spreads across exchanges.'],
        terms: '行情 现货盘口 合约盘口 行情价格 盘口报价 最新价格 orderbook',
      },
      {
        view: 'desk-funding',
        groupId: 'dgrp-markets',
        zh: ['永续资金费率', '按交易所和币对比较永续资金费率与折合年化。'],
        en: ['Perpetual Funding Rates', 'Compare funding rates and annualized rates by exchange and pair.'],
        terms: '资金费率 资金费收益 收息 funding APR',
      },
      {
        view: 'desk-ws',
        groupId: 'dgrp-markets',
        zh: ['行情连接状态', '查看行情连接、订阅频道、分片负载和退订情况。'],
        en: ['Market Data Connections', 'Review feed connections, subscriptions, shard load and idle channels.'],
        terms: '行情连接负载 WebSocket WS 断线 数据源 延迟 行情订阅',
      },
    ],
  },
  {
    id: 'dgrp-system',
    icon: 'shield',
    zh: ['风险与系统', '告警拒单、节点延迟、运行负载'],
    en: ['Risk & System', 'Alerts, workers and load'],
    pages: [
      {
        view: 'desk-shields',
        groupId: 'dgrp-system',
        zh: ['风险告警与拒单', '查看告警、拒单原因、交易所隔离和稳定币锚定状态。'],
        en: ['Alerts & Risk Rejections', 'Check alerts, rejected orders, exchange isolation and stablecoin pegs.'],
        terms: '安全护盾与告警 风控异常 风控拒单 拦截记录 停机 告警历史',
        tabs: {
          alerts: { zh: '告警历史', en: 'Alerts', terms: '告警 告警通知 异常记录' },
          rejects: { zh: '风控拒单', en: 'Risk Rejections', terms: '拒单 拒单记录 拦截原因 下单失败 拦截记录' },
          status: { zh: '风控状态', en: 'Risk Status', terms: '稳定币锚定 脱锚 交易所隔离 实时保护 安全护盾' },
        },
      },
      {
        view: 'desk-fleet',
        groupId: 'dgrp-system',
        zh: ['执行节点状态', '查看各执行节点的在线状态、交易所延迟、负载和承载策略。'],
        en: ['Worker Status', 'Check worker availability, exchange latency, load and assigned strategies.'],
        terms: '在线 心跳 机房 租约 cpu rtt ping worker 服务器 延迟 执行节点集群',
        tabs: {
          nodes: { zh: '执行节点', en: 'Workers', terms: '运行负载' },
          migrations: { zh: '迁移记录', en: 'Migrations', terms: '故障转移 漂移 接管' },
        },
      },
      {
        view: 'desk-cluster',
        groupId: 'dgrp-system',
        zh: ['计算分片与负载', '查看分片队列积压、计算耗时和策略沙箱异常。'],
        en: ['Compute Load', 'Review queue depth, processing time and strategy failures.'],
        terms: '单机分片并发 吞吐 运行平面 沙箱 崩溃 性能',
        tabs: {
          shards: { zh: '分片队列', en: 'Shard Queues', terms: '积压 吞吐' },
          sandboxes: { zh: '策略沙箱', en: 'Sandboxes', terms: '故障隔离 崩溃' },
          planes: { zh: '运行平面', en: 'Runtime Planes', terms: '隔离平面' },
        },
      },
    ],
  },
] as const;

export const DESK_PAGE_INDEX: ReadonlyMap<DeskViewId, DeskNavPageDefinition> = new Map(
  DESK_MENU_GROUPS.flatMap((grp) => grp.pages.map((p) => [p.view, p] as const))
);

export interface DeskMenuSearchMatch {
  view: DeskViewId;
  groupId: DeskGroupId;
  tab: string;
  titleZh: string;
  titleEn: string;
  tabLabelZh?: string;
  tabLabelEn?: string;
  score: number;
}

/**
 * 检索观测台全部只读页面与页内标签，页名与子标签同时命中时优先直达子标签。
 */
export function findDeskMenuMatches(rawQuery: string): DeskMenuSearchMatch[] {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return [];

  const results: DeskMenuSearchMatch[] = [];
  for (const group of DESK_MENU_GROUPS) {
    for (const page of group.pages) {
      let matchedTab = false;
      if (page.tabs) {
        for (const [tabKey, tabDef] of Object.entries(page.tabs)) {
          const tabHaystack = `${tabDef.zh} ${tabDef.en} ${tabDef.terms}`.toLowerCase();
          if (tabHaystack.includes(query)) {
            matchedTab = true;
            const exactBoost =
              tabDef.zh.toLowerCase() === query || tabDef.en.toLowerCase() === query ? 30 : 20;
            results.push({
              view: page.view,
              groupId: page.groupId,
              tab: tabKey,
              titleZh: page.zh[0],
              titleEn: page.en[0],
              tabLabelZh: tabDef.zh,
              tabLabelEn: tabDef.en,
              score: exactBoost,
            });
          }
        }
      }
      if (!matchedTab) {
        const pageHaystack = `${page.zh[0]} ${page.zh[1]} ${page.en[0]} ${page.en[1]} ${page.terms}`.toLowerCase();
        if (pageHaystack.includes(query)) {
          const titleHit =
            page.zh[0].toLowerCase().includes(query) || page.en[0].toLowerCase().includes(query)
              ? 15
              : 10;
          results.push({
            view: page.view,
            groupId: page.groupId,
            tab: '',
            titleZh: page.zh[0],
            titleEn: page.en[0],
            score: titleHit,
          });
        }
      }
    }
  }

  return results.sort((a, b) => b.score - a.score);
}
