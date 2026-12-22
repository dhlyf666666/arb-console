import { tradeRecordsPages, type NavIcon, type RecordViews } from '@arb/web-core';

/**
 * 管理端菜单按使用任务分组，页面标识用于订阅、搜索和刷新定位。
 */

export type AdminGroupId =
  | 'sgrp-monitor'
  | 'sgrp-strategies'
  | 'sgrp-exchanges'
  | 'sgrp-capital'
  | 'sgrp-risk'
  | 'sgrp-nodes'
  | 'sgrp-system';

export type AdminViewId =
  | 'adm-overview'
  | 'adm-live-monitor'
  | 'adm-strategy-records'
  | 'adm-exchange-ledger'
  | 'adm-instances'
  | 'adm-wizard'
  | 'adm-backtest'
  | 'adm-opportunities'
  | 'adm-leaderboard'
  | 'adm-quant-ml'
  | 'adm-accounts'
  | 'adm-catalog'
  | 'adm-precision'
  | 'adm-rules'
  | 'adm-subscriptions'
  | 'adm-market'
  | 'adm-funding'
  | 'adm-wallets'
  | 'adm-treasury'
  | 'adm-hedge'
  | 'adm-global'
  | 'adm-risk'
  | 'adm-ceiling'
  | 'adm-alerts'
  | 'adm-fleet'
  | 'adm-placement'
  | 'adm-cluster'
  | 'adm-users'
  | 'adm-system';

export interface NavTabEntry {
  zh: string;
  en: string;
  terms: string;
}

export interface NavPageDefinition {
  view: AdminViewId;
  groupId: AdminGroupId;
  zh: readonly [title: string, description: string];
  en: readonly [title: string, description: string];
  terms: string;
  records?: RecordViews<AdminViewId>;
  tabs?: Record<string, NavTabEntry>;
}

export interface NavGroupDefinition {
  icon: NavIcon;
  id: AdminGroupId;
  zh: readonly [title: string, subtitle: string];
  en: readonly [title: string, subtitle: string];
  pages: readonly NavPageDefinition[];
}

export const ADMIN_MENU_GROUPS: readonly NavGroupDefinition[] = [
  {
    id: 'sgrp-monitor',
    icon: 'live',
    zh: ['实盘监控', '收益、运行状态与交易记录'],
    en: ['Live Monitoring', 'Performance, live status and trading records'],
    pages: [
      {
        view: 'adm-overview',
        groupId: 'sgrp-monitor',
        zh: ['全景收益总览', '查看受保护总资产净值、主网现金账本净盈亏与 HLP 金库遥测。'],
        en: ['Executive Overview', 'Track protected NAV, perp cash-ledger net PnL and HLP vault telemetry.'],
        terms: '全景总览 资产净值 总览 overview nav',
      },
      {
        view: 'adm-live-monitor',
        groupId: 'sgrp-monitor',
        zh: ['实盘运行看板', '查看实盘和小额试跑策略的运行状态、节点延迟和开单进度。'],
        en: ['Live Strategy Monitor', 'Check live and trial strategies, worker latency and entry proximity.'],
        terms: '实盘监控 实盘策略实况 运行中 停机 策略监控 统计明细 策略详情 价差 套利 rtt live',
      },
      ...tradeRecordsPages('sgrp-monitor', {
        strategy: 'adm-strategy-records',
        ledger: 'adm-exchange-ledger',
      }),
    ],
  },
  {
    id: 'sgrp-strategies',
    icon: 'bolt',
    zh: ['策略管理与评估', '策略部署、历史回测与信号评估'],
    en: ['Strategy Management', 'Deployment, backtests and signal evaluation'],
    pages: [
      {
        view: 'adm-instances',
        groupId: 'sgrp-strategies',
        zh: ['策略列表', '新建、配置或启停策略，打开单套策略查看运行详情。'],
        en: ['Strategy List', 'Create, configure, start or stop strategies and inspect individual results.'],
        terms: '策略管理 策略编辑 新建策略 影子策略 策略详情 停止策略 启动策略 新增策略',
      },
      {
        view: 'adm-wizard',
        groupId: 'sgrp-strategies',
        zh: ['部署向导与模板', '选择策略模板，设置资金和运行阶段，创建策略实例。'],
        en: ['Strategy Wizard & Templates', 'Choose a template, set capital and stage, and create a strategy.'],
        terms: '策略模板 模板配置 从模板添加 预设 沙盘 模拟盘 模拟演练 配置引导 设置向导 新手 入门 paper setup guide',
      },
      {
        view: 'adm-backtest',
        groupId: 'sgrp-strategies',
        zh: ['历史回测', '套利延迟回放与 K 线 36 家族研究初筛实验室（仅模拟试跑）。'],
        en: ['Backtests', 'Arbitrage tick replay and 36-family Kline preliminary paper screening lab.'],
        terms: '模拟收益 历史收益 手续费率 backtest',
        tabs: {
          tick: {
            zh: '套利延迟回测',
            en: 'Tick & Latency Replay',
            terms: '模拟收益 历史收益 手续费率 Parquet Tick backtest',
          },
          kline: {
            zh: 'K线 36 家族研究初筛',
            en: '36-Family Kline Prelim Lab',
            terms: 'K线信号策略 指标策略 趋势策略 研究初筛 回测初筛 模拟试跑 36家族 24组 Supertrend 信号一 海龟 一目均衡表 VWAP KAMA 多周期共振 TradingView Pine kline signal paper screening',
          },
        },
      },
      {
        view: 'adm-opportunities',
        groupId: 'sgrp-strategies',
        zh: ['实时套利机会', '按算法查看候选信号、套利路径和预估收益。'],
        en: ['Live Arbitrage Opportunities', 'Filter signals by algorithm and review routes, net spreads and returns.'],
        terms: '套利机会 实时信号 算法 价差 币种 买卖路径 opportunities signals spread',
      },
      {
        view: 'adm-leaderboard',
        groupId: 'sgrp-strategies',
        zh: ['算法信号排行', '按捕获机会数比较算法，查看平均差价和累计理论收益。'],
        en: ['Algorithm Rankings', 'Compare signal counts, average spreads and estimated profit by algorithm.'],
        terms: '算法对比榜 排名 排行榜 信号次数 机会占比 leaderboard',
      },
      {
        view: 'adm-quant-ml',
        groupId: 'sgrp-strategies',
        zh: ['量化模型表现', '查看模型训练状态、模拟信号到期后的胜率和扣费收益。'],
        en: ['Model Performance', 'Check model training, simulated win rate and returns after fees at expiry.'],
        terms: 'AI 验真 模型训练 量化验真 GBDT 样本 特征 预测 parquet',
      },
    ],
  },
  {
    id: 'sgrp-exchanges',
    icon: 'wallet',
    zh: ['交易所与币对', '账户密钥、币对规则与市场行情'],
    en: ['Exchanges & Pairs', 'Accounts, pair rules and market data'],
    pages: [
      {
        view: 'adm-accounts',
        groupId: 'sgrp-exchanges',
        zh: ['交易所账户与密钥', '管理账户和密钥，核对访问状态、手续费率及账户池占用。'],
        en: ['Exchange Accounts & Keys', 'Check key access, trading fees and account pool usage.'],
        terms: '交易所账户管理 行情数据源 行情源 模拟行情 实盘行情 feed mode',
        tabs: {
          access: {
            zh: '交易所账户', en: 'Exchange Accounts',
            terms: '账户与密钥 密钥访问 API Key 秘钥 联通 连通性 连接 测试密钥 鉴权 权限 验证 绑定账户 合约费率 手续费率 VIP 时钟偏移 诊断',
          },
          pool: { zh: '账户池占用', en: 'Account Pool', terms: '占用策略 账户占用 重复配置 账户分配' },
        },
      },
      {
        view: 'adm-catalog',
        groupId: 'sgrp-exchanges',
        zh: ['币对上架目录', '对比各交易所的现货、永续上架情况，查找共同支持的币对。'],
        en: ['Listed Pairs', 'Compare spot and perpetual listings across exchanges.'],
        terms: '币对列表 币对矩阵 上架矩阵 交易对 查询币种 上币 下架 跨所 共同上架 同步状态 币对同步 目录同步 交易所同步 全部同步 trading pairs sync status',
      },
      {
        view: 'adm-precision',
        groupId: 'sgrp-exchanges',
        zh: ['交易精度查询', '查询合约乘数，校准价格、数量步长和最小下单量。'],
        en: ['Trading Precision', 'Inspect and calibrate tick sizes, minimum quantities and contract values.'],
        terms: '币对精度 数量精度 价格精度 步长 tick lot',
      },
      {
        view: 'adm-rules',
        groupId: 'sgrp-exchanges',
        zh: ['币对路由规则', '为币对选择现货和永续账户池，配置深度与阈值。'],
        en: ['Pair Routing Rules', 'Set spot and perpetual account pools, depth and thresholds by pair.'],
        terms: '币对白名单 币池 币对规则 路由 交易对 开关 账户池 阈值覆盖 Pair Permissions',
      },
      {
        view: 'adm-subscriptions',
        groupId: 'sgrp-exchanges',
        zh: ['行情订阅', '设置默认盘口深度和连接上限，查看当前订阅的币对和频道。'],
        en: ['Market Data Subscriptions', 'Set book depth and connection limits, then inspect active subscriptions.'],
        terms: '行情订阅设置 WS WebSocket 深度 频道 盘口订阅 行情连接',
      },
      {
        view: 'adm-market',
        groupId: 'sgrp-exchanges',
        zh: ['实时买卖盘口', '对比六所现货与永续最优买一、卖一及中间价点差。'],
        en: ['Live Order Books', 'Compare best bids, asks and mid-price spreads across venues.'],
        terms: '实时盘口 买卖盘口 行情 买一 卖一 orderbook bbo',
      },
      {
        view: 'adm-funding',
        groupId: 'sgrp-exchanges',
        zh: ['永续资金费率', '对比各交易所的永续资金费率、折合年化收益率和下次结算时间。'],
        en: ['Perpetual Funding Rates', 'Inspect perpetual funding rates and annualized APR across venues.'],
        terms: '资金费率 年化费率 结算时间 funding apr',
      },
    ],
  },
  {
    id: 'sgrp-capital',
    icon: 'swap',
    zh: ['资金与对冲', '充提、划转、持仓操作、对冲'],
    en: ['Funds & Hedging', 'Transfers, positions and hedges'],
    pages: [
      {
        view: 'adm-wallets',
        groupId: 'sgrp-capital',
        zh: ['钱包与组合调仓', '核对各币种充提开关、仿真资金注入、跨所调拨及单笔平仓。'],
        en: ['Wallets & Portfolio', 'Manage wallet D/W shields, paper balances, rebalancing and positions.'],
        terms: '单币充提开关 充币 提币 停提 钱包 停充 调仓',
      },
      {
        view: 'adm-treasury',
        groupId: 'sgrp-capital',
        zh: ['资金与金库操作', '核对同所内部划转、跨所在途记录、HLP 金库与碎币归集。'],
        en: ['Treasury & HLP Vault', 'Manage internal transfers, in-flight NAV, HLP vault and dust sweeps.'],
        terms: '资金划转与金库 跨所资金与划转',
        tabs: {
          transfer: { zh: '资金划转', en: 'Transfer', terms: '跨所资金划转 调拨 转账 资金调度' },
          history: { zh: '划转记录', en: 'Transfer History', terms: '划转记录 在途资金 余额核对 账本核对 对账' },
          vault: { zh: 'HLP 金库', en: 'HLP Vault', terms: 'HLP Hyperliquid 金库存入 赎回 HLP 划转审计记录' },
          positions: { zh: '持仓与结算', en: 'Positions & Settlement', terms: '全部平仓 一键全部平仓 持仓操作 全平 结算资金费 归集碎币 碎币归集' },
        },
      },
      {
        view: 'adm-hedge',
        groupId: 'sgrp-capital',
        zh: ['现货底仓对冲', '对比各币种现货库存、永续空单和未覆盖敞口。'],
        en: ['Spot Inventory Hedge', 'Compare spot balances with perpetual shorts and remaining exposure.'],
        terms: '保值 对冲空单 裸露 风险 现货持仓 现货敞口',
      },
    ],
  },
  {
    id: 'sgrp-risk',
    icon: 'shield',
    zh: ['风控与通知', '交易限额、紧急隔离、告警渠道'],
    en: ['Risk & Alerts', 'Limits, isolation and alerts'],
    pages: [
      {
        view: 'adm-global',
        groupId: 'sgrp-risk',
        zh: ['全局交易状态', '管理实盘/仿真发单模式、全局暂停开关与紧急熔断触发/解除。'],
        en: ['Global Trading Status', 'Control execution mode, global scheduler pause and Kill-Switch trip/reset.'],
        terms: '全局状态 全局挂起 风控挂起 全局暂停 恢复自动下单 熔断 紧急停机 pause resume breaker',
      },
      {
        view: 'adm-risk',
        groupId: 'sgrp-risk',
        zh: ['日常交易限额', '设置单笔金额、总敞口、单日亏损和下单冷却时间。'],
        en: ['Trading Limits', 'Set order size, exposure, daily loss and order cooldown limits.'],
        terms: '日常风控限额 止损 风控参数 每日 亏损停机',
      },
      {
        view: 'adm-ceiling',
        groupId: 'sgrp-risk',
        zh: ['风控上限与隔离', '设置全局资金上限、异常价差拦截和单个交易所的紧急隔离。'],
        en: ['Risk Ceilings & Isolation', 'Configure global ceilings, spread checks and emergency exchange isolation.'],
        terms: '安全红线 最高安全红线 熔断 假差价 风控总监 风险上限',
      },
      {
        view: 'adm-alerts',
        groupId: 'sgrp-risk',
        zh: ['告警通知与自检', '配置 Webhook / Telegram / Discord 告警渠道并运行系统自检。'],
        en: ['Alerts & Diagnostics', 'Configure alert webhooks and inspect runtime diagnostics.'],
        terms: '消息告警通知 webhook 推送 通知机器人 报警 自检',
      },
    ],
  },
  {
    id: 'sgrp-nodes',
    icon: 'nodes',
    zh: ['节点与性能', '节点延迟、策略分配、压测'],
    en: ['Workers & Performance', 'Latency, routing and load tests'],
    pages: [
      {
        view: 'adm-fleet',
        groupId: 'sgrp-nodes',
        zh: ['执行节点状态', '查看各执行节点的在线状态、交易所延迟、排空演练和租约围栏策略。'],
        en: ['Worker Status', 'Check worker availability, RTTs, draining, failover drills and lease policy.'],
        terms: '在线 心跳 机房 租约 cpu rtt ping worker 服务器 延迟 执行节点集群',
      },
      {
        view: 'adm-placement',
        groupId: 'sgrp-nodes',
        zh: ['策略节点分配', '查看策略运行在哪台机器，调整节点分配并追踪迁移记录。'],
        en: ['Strategy Placement', 'Review strategy assignments, choose workers and trace migrations.'],
        terms: '故障转移 接管 调度 热迁移 自动漂移',
        tabs: {
          assign: { zh: '节点分配', en: 'Assignments', terms: '调度 节点分配' },
          migrations: { zh: '迁移记录', en: 'Migrations', terms: '迁移记录 故障转移 漂移 接管' },
        },
      },
      {
        view: 'adm-cluster',
        groupId: 'sgrp-nodes',
        zh: ['计算分片与压测', '调整计算分片，查看队列积压、策略沙箱耗时和压测结果。'],
        en: ['Shards & Load Tests', 'Inspect queues and strategy timing, adjust shards and run load tests.'],
        terms: '分片并发 吞吐 并发测试 运行时 性能',
        tabs: {
          controls: { zh: '分片与压测', en: 'Settings & Tests', terms: '高并发 调整分片 压测' },
          sandboxes: { zh: '策略沙箱', en: 'Sandboxes', terms: '策略沙箱 故障隔离 崩溃' },
          shards: { zh: '分片队列', en: 'Shard Queues', terms: '分片队列 积压 吞吐' },
        },
      },
    ],
  },
  {
    id: 'sgrp-system',
    icon: 'settings',
    zh: ['系统管理', '登录权限、配置快照、操作审计'],
    en: ['Administration', 'Access, backups and audit'],
    pages: [
      {
        view: 'adm-users',
        groupId: 'sgrp-system',
        zh: ['用户与权限', '管理系统登录账号、角色权限、模态重置密码和在线会话。'],
        en: ['Users & Access', 'Manage user accounts, roles, password resets and signed-in sessions.'],
        terms: '账号与权限 账号与角色权限 登录账号 系统账号 管理员 密码 2FA GA 二次认证 强制下线',
        tabs: {
          accounts: { zh: '系统账号', en: 'Users', terms: '角色 权限 系统账号' },
          sessions: { zh: '在线会话', en: 'Sessions', terms: '登录会话 在线会话 强制下线 在线用户' },
        },
      },
      {
        view: 'adm-system',
        groupId: 'sgrp-system',
        zh: ['配置与审计', '导入/回滚 TOML 配置快照，按时间追溯后台操作审计日志。'],
        en: ['Configuration & Audit', 'Import or rollback TOML snapshots and inspect administrator audit logs.'],
        terms: '备份与审计 版本 恢复出厂 配置回滚 操作日志 toml',
        tabs: {
          versions: { zh: '配置快照', en: 'Snapshots', terms: '配置快照 恢复 配置历史 备份' },
          audit: { zh: '审计日志', en: 'Audit Log', terms: '审计日志 操作记录 操作日志 后台操作' },
        },
      },
    ],
  },
] as const;

export const ADMIN_PAGE_INDEX: ReadonlyMap<AdminViewId, NavPageDefinition> = new Map(
  ADMIN_MENU_GROUPS.flatMap((grp) => grp.pages.map((p) => [p.view, p] as const))
);

export interface MenuSearchMatch {
  view: AdminViewId;
  groupId: AdminGroupId;
  tab: string;
  titleZh: string;
  titleEn: string;
  tabLabelZh?: string;
  tabLabelEn?: string;
  score: number;
}

/**
 * 检索管理台全部页面与页内标签，页名与子标签同时命中时优先直达子标签。
 */
export function findMenuMatches(rawQuery: string): MenuSearchMatch[] {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return [];

  const results: MenuSearchMatch[] = [];
  for (const group of ADMIN_MENU_GROUPS) {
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
