import { useI18n } from '../i18n/I18nContext';

const labels = new Map<string, [string, string, string]>([
  ['hedged', ['对冲组合', 'Hedge', 'tag-cyan']],
  ['pending_sync', ['待同步', 'Pending sync', 'tag-cyan']],
  ['drift', ['存在对账偏差', 'Qty drift', 'tag-warning']],
  ['orphaned', ['单腿缺失告警', 'Orphaned leg', 'tag-negative']],
  ['venue', ['交易所实仓', 'Venue position', '']],
  ['paper_sim', ['模拟虚拟仓', 'Paper Sim', 'tag-warning']],
  ['filled', ['已成交', 'Filled', 'tag-positive']],
  ['rolled_back', ['已回滚', 'Rolled back', 'tag-warning']],
  ['rollback_failed', ['回滚失败', 'Rollback failed', 'tag-negative']],
  ['rejected_by_risk', ['风控拒单', 'Risk rejected', 'tag-negative']],
  ['qualified', ['已达标', 'Qualified', 'tag-positive']],
  ['below', ['未达标', 'Below threshold', '']],
  ['buy', ['买入', 'Buy', '']],
  ['sell', ['卖出', 'Sell', '']],
]);

/** 根据交易记录中的状态码显示本地化标签，保留原值供核对。 */
export function RecordStatus({ value }: { value: string }) {
  const { t } = useI18n();
  const entry = labels.get(value);
  if (!entry) return <span className="tag">{value || '—'}</span>;
  const [zh, en, tone] = entry;
  return <span className={`tag ${tone}`} title={value}>{t(zh, en)}</span>;
}
