/** 两端策略列表和详情共用的状态标签、标题与异常说明。 */
import type { InstanceLiveMonitorView } from '../types/shared';
import type { StrategyStatusPresentation } from '../utils/reconciliationMath';

const statusStyles = { muted: '', pos: 'tag-positive', neg: 'tag-negative', warn: 'tag-warning' };

interface StrategyStatusProps {
  status: StrategyStatusPresentation;
}

/** 用实例状态决定标签样式，仅在有具体原因时提供悬停提示。 */
export function StrategyStatusTag({ status }: StrategyStatusProps) {
  return <span className={`tag ${statusStyles[status.tone]}`} title={status.reason}>{status.label}</span>;
}

interface StrategyTitleProps extends StrategyStatusProps {
  id?: string;
  item: InstanceLiveMonitorView;
  metaText: string;
}

/** 将运行状态放在策略名旁，模型、阶段和实例标识作为次要信息。 */
export function StrategyTitle({ id, item, status, metaText }: StrategyTitleProps) {
  const { globalRestrictions, reason } = status;
  return (
    <div className="strategy-title">
      <div className="strategy-title-main">
        <h2>{item.name}</h2>
        <span id={id} role="status" className="strategy-title-line">
          <StrategyStatusTag status={status} />
          {globalRestrictions && globalRestrictions !== reason && (
            <span className="tag tag-warning">{globalRestrictions}</span>
          )}
        </span>
      </div>
      <div className="strategy-title-meta">
        <span>{metaText}</span>
        <span className="mono">{item.instance_id}</span>
      </div>
    </div>
  );
}

/** 列表内显示简短说明，详情中按风险级别突出提示；正常运行不占用提示区。 */
export function StrategyStatusHint({ status, detail }: StrategyStatusProps & { detail?: boolean }) {
  const { tone, reason, resolution } = status;
  if (!reason && !resolution) return null;
  const className = detail ? `alert-banner strategy-status-note tone-${tone}` : 'strategy-status-hint';
  return (
    <div className={className}>
      {reason && <div>{reason}</div>}
      {resolution && <div>{resolution}</div>}
    </div>
  );
}
