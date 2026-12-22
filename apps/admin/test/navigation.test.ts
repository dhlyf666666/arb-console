import { describe, expect, it } from 'vitest';
import { ADMIN_MENU_GROUPS, ADMIN_PAGE_INDEX, findMenuMatches } from '../src/config/navigation';

describe('管理端菜单归属', () => {
  it('每个页面只注册一次，刷新定位和面包屑指向实际所在分组', () => {
    const pages = ADMIN_MENU_GROUPS.flatMap(group => group.pages);
    expect(ADMIN_PAGE_INDEX.size).toBe(pages.length);
    for (const group of ADMIN_MENU_GROUPS) {
      for (const page of group.pages) {
        expect(page.groupId).toBe(group.id);
        expect(ADMIN_PAGE_INDEX.get(page.view)).toBe(page);
      }
    }
  });

  it.each([
    ['交易明细', 'sgrp-monitor', 'adm-strategy-records', ''],
    ['交易所账本', 'sgrp-monitor', 'adm-exchange-ledger', ''],
    ['策略模板', 'sgrp-strategies', 'adm-wizard', ''],
    ['K线信号策略', 'sgrp-strategies', 'adm-screening-lab', ''],
    ['实时套利机会', 'sgrp-strategies', 'adm-opportunities', ''],
    ['算法信号排行', 'sgrp-strategies', 'adm-leaderboard', ''],
    ['账户池占用', 'sgrp-exchanges', 'adm-accounts', 'pool'],
    ['密钥访问', 'sgrp-exchanges', 'adm-accounts', 'access'],
    ['目录同步', 'sgrp-exchanges', 'adm-catalog', ''],
    ['币对白名单', 'sgrp-exchanges', 'adm-rules', ''],
    ['实时买卖盘口', 'sgrp-exchanges', 'adm-market', ''],
    ['永续资金费率', 'sgrp-exchanges', 'adm-funding', ''],
  ])('搜索「%s」定位到对应分组和实际可用的页面或标签', (keyword, groupId, view, tab) => {
    expect(findMenuMatches(keyword)[0]).toMatchObject({ groupId, view, tab });
  });
});
