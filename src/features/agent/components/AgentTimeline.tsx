import React from 'react';
import { IconShrink } from '@douyinfe/semi-icons';
import styled from 'styled-components';

import type {
  AgentMessage,
  AgentOwnerScope,
  AgentPreparedActionPublic,
  AgentPresentationAction,
  AgentRunSnapshot,
  AgentToolActivitySnapshot,
  AgentToolApprovalSnapshot,
} from '@/shared/agent/agent.types';
import {
  buildAgentTimelineItemsFromProjection,
  prepareAgentTimelineProjection,
} from '../agent-timeline';
import AgentToolActivityCard from './AgentToolActivityCard';
import AgentToolActivityGroup from './AgentToolActivityGroup';
import AgentMessageContent from './AgentMessageContent';
import { AgentMessageAttachments } from './AgentAttachmentStrip';
import AgentActivityText from './AgentActivityText';
import { selectAgentLiveStatus } from '../agent-live-status';
import { useI18n } from '@/shared/i18n/react';
import type { MessageKey } from '@/shared/i18n';
import { canCollapseAgentProcess, isAgentRunActive, projectAgentContinuationElapsed, shouldAutoCollapseAgentProcess, timelineItemRunId } from '../agent-run-presentation';
import { buildAgentRunContinuationGroups } from '@/shared/agent/agent-run-continuation';
import { serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { useAgentProcessExpansion } from '../hooks/useAgentProcessExpansion';
import type { AgentTimelineItem } from '../agent-timeline';
import AgentRunElapsed from './AgentRunElapsed';
import AgentFileChanges from './AgentFileChanges';
import { buildAgentComputerPointerPlans } from '../agent-computer-pointer-plan';

const Timeline = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  > [data-agent-elapsed] { margin-bottom: 8px; }
  .agent-timeline-entry {
    display: grid;
    grid-template-rows: 1fr;
    min-width: 0;
    padding-bottom: 6px;
    opacity: 1;
    visibility: visible;
    transition: grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1),
      padding-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease,
      visibility 0s;
  }
  .agent-timeline-entry-inner { min-height: 0; overflow: hidden; }
  .agent-timeline-entry[data-empty='true'] { display: none; }
  .agent-timeline-entry-content { display: flex; flex-direction: column; min-width: 0; }
  .agent-timeline-entry[aria-hidden='true'] {
    grid-template-rows: 0fr;
    padding-bottom: 0;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1),
      padding-bottom 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease,
      visibility 0s linear 220ms;
  }
  .agent-timeline-entry[data-user='true'] { margin: 8px 0; }
  @media (prefers-reduced-motion: reduce) {
    .agent-timeline-entry,
    .agent-timeline-entry[aria-hidden='true'] { transition: none; }
  }
`;

const LiveStatus = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 7px;
  box-sizing: border-box;
  height: 31px;
  flex: 0 0 31px;
  width: 100%;
  max-width: 100%;
  padding: 4px 0;
  font-size: 14px;
  font-weight: 400;
  line-height: 23px;
  color: var(--app-text-muted);
  overflow: hidden;
  white-space: nowrap;
  > .semi-icon { flex: none; width: 20px; height: 20px; }
  > span { overflow: hidden; text-overflow: ellipsis; }
`;

const UserMessageBubble = styled.article`
  align-self: flex-end;
  max-width: min(760px, 84%);
  padding: 12px 16px;
  border: 1px solid color-mix(in srgb, var(--semi-color-primary) 12%, var(--app-border));
  border-radius: 16px 16px 5px 16px;
  background: color-mix(in srgb, var(--semi-color-primary) 4%, var(--app-bg-elevated));
  color: var(--app-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  -webkit-font-smoothing: antialiased;
  font-size: 14px;
  font-weight: 400;
  line-height: 1.7;
`;

const AssistantItemSurface = styled.article`
  align-self: flex-start;
  max-width: min(760px, 84%);
  padding: 11px 14px;
  border: 1px solid var(--app-border);
  border-radius: 16px 16px 16px 5px;
  background: var(--app-bg-elevated);
  color: var(--app-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.7;

  &[data-variant='conversation'] {
    width: 100%;
    max-width: 100%;
    padding: 2px 0;
    border: 0;
    border-radius: 0;
    background: transparent;
  }

  &[data-variant='work'] {
    width: min(720px, 88%);
    max-width: none;
    min-height: 24px;
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) auto;
    align-items: start;
    gap: 8px;
    padding: 2px 4px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--app-text-muted);
    font-size: 13px;
    line-height: 1.55;
  }

  &[data-work-kind='commentary'] {
    width: 100%;
    max-width: 100%;
    min-height: 0;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    padding: 2px 0;
    color: var(--app-text);
    font-size: 14px;
    line-height: 1.7;
  }

  &[data-work-kind='run-status'] {
    width: 100%;
    max-width: 100%;
    min-height: 31px;
    grid-template-columns: minmax(0, 1fr);
    padding: 4px 0;
    font-size: 14px;
    line-height: 23px;
  }

  .agent-work-item-content {
    min-width: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .agent-work-item-state {
    padding-top: 1px;
    color: var(--app-text-muted);
    font-size: 11px;
    white-space: nowrap;
  }
`;

const WORK_ITEM_STATUS_LABELS = {
  cancelled: 'agent.timeline.canceled',
  failed: 'agent.timeline.failed',
  interrupted: 'agent.timeline.interrupted',
} as const;

const RUN_STATUS_LABELS: Partial<Record<AgentRunSnapshot['status'], MessageKey>> = {
  failed: 'agent.timeline.runFailed', cancelled: 'agent.timeline.runStopped', interrupted: 'agent.timeline.runInterrupted',
};

interface AgentTimelineProps {
  receiptBusyIds?: ReadonlySet<string>;
  approvalBusyIds: Set<string>;
  interactionBusyIds: Set<string>;
  libraryId: number;
  messages: AgentMessage[];
  onAction?: (action: AgentPresentationAction) => void;
  onToolExpand?: () => void;
  ownerScope: AgentOwnerScope | null;
  onResolveApproval: (
    approval: AgentToolApprovalSnapshot,
    approved: boolean,
    preparedAction?: AgentPreparedActionPublic,
  ) => void;
  runs: AgentRunSnapshot[];
  toolActivities: AgentToolActivitySnapshot[];
}

function AgentTimeline({
  receiptBusyIds,
  approvalBusyIds,
  interactionBusyIds,
  libraryId,
  messages,
  onAction,
  onToolExpand,
  onResolveApproval,
  ownerScope,
  runs,
  toolActivities,
}: AgentTimelineProps) {
  const prepared = React.useMemo(
    () => prepareAgentTimelineProjection(runs, toolActivities),
    [runs, toolActivities],
  );
  const continuation = React.useMemo(() => buildAgentRunContinuationGroups(runs), [runs]);
  const fileActivitiesByRoot = React.useMemo(() => {
    // Duplicate run IDs can belong to multiple groups, but rootById records only the last one.
    if (!ownerScope || !toolActivities.length || continuation.groups.size < 2 || continuation.rootById.size !== runs.length) return null;
    const byRoot = new Map<string, AgentToolActivitySnapshot[]>();
    for (const activity of toolActivities) {
      const root = continuation.rootById.get(activity.runId);
      if (root === undefined) continue;
      const group = byRoot.get(root);
      if (group) group.push(activity);
      else byRoot.set(root, [activity]);
    }
    return byRoot;
  }, [continuation, ownerScope, runs.length, toolActivities]);
  const pointerPlans = React.useMemo(() => buildAgentComputerPointerPlans(toolActivities, libraryId), [toolActivities, libraryId]);
  const items = React.useMemo(
    () => {
      const resumedIds = new Set(runs.filter(run => run.resumesRunId).map(run => run.id));
      return buildAgentTimelineItemsFromProjection(messages, prepared).filter(item => {
        if (item.type === 'message' && item.message.role === 'user' && resumedIds.has(item.message.runId || '')) return false;
        if (item.type === 'run-status') {
          const root = continuation.rootById.get(item.run.id) || item.run.id;
          return continuation.groups.get(root)?.at(-1)?.id === item.run.id;
        }
        return true;
      });
    },
    [continuation, messages, prepared, runs],
  );
  const { t } = useI18n();
  const liveStatus = selectAgentLiveStatus(runs, messages, toolActivities, t);
  const reserveLiveStatus = runs.some(run => run.status === 'running' || run.status === 'preparing');
  const expansionScope = JSON.stringify([serializeAgentOwnerScope(ownerScope), libraryId, messages[0]?.sessionId || runs[0]?.sessionId || '']);
  const { expanded: expandedRuns, setExpanded: setRunExpanded } = useAgentProcessExpansion(expansionScope);
  const restoredRuns = React.useRef(new Set(runs.filter(run => !isAgentRunActive(run)).map(run => run.id)));
  const runPresentations = React.useMemo(() => {
    const byRun = new Map<string, AgentTimelineItem[]>();
    items.forEach(item => {
      const id = timelineItemRunId(item);
      if (!id) return;
      const root = continuation.rootById.get(id) || id;
      const group = byRun.get(root) || [];
      group.push(item);
      byRun.set(root, group);
    });
    return new Map([...continuation.groups].map(([root, attempts]) => {
      const run = projectAgentContinuationElapsed(attempts);
      const group = byRun.get(root) || [];
      const autoCollapse = restoredRuns.current.has(run.id) || shouldAutoCollapseAgentProcess(run, group);
      return [root, {
        run,
        attempts,
        autoCollapse,
        expansionKey: root,
        firstKey: group[0]?.key,
        collapsible: canCollapseAgentProcess(run, group) && group.some(item => item.layer !== 'conversation'),
      }];
    }));
  }, [continuation, items]);

  const renderFileChanges = (root: string, attempts: AgentRunSnapshot[]) => ownerScope && attempts[0] ? (
    <AgentFileChanges ownerScope={ownerScope} libraryId={libraryId} sessionId={attempts[0].sessionId}
      runIds={attempts.map(run => run.id)}
      activities={fileActivitiesByRoot ? fileActivitiesByRoot.get(root) ?? [] : toolActivities} />
  ) : null;

  const renderItem = (item: AgentTimelineItem, detailsVisible: boolean) => {
        if (item.type === 'run-status') {
          const key = RUN_STATUS_LABELS[item.run.status];
          return (
            <AssistantItemSurface data-status={item.run.status} data-variant="work" data-work-kind="run-status" key={item.key}>
              <span className="agent-work-item-content">
                {item.run.error || (key ? t(key) : null)}
              </span>
            </AssistantItemSurface>
          );
        }
        if (item.type === 'workflow') {
          return null;
        }
        if (item.type === 'tool-group') {
          return (
            <AgentToolActivityGroup
              detailsVisible={detailsVisible}
              receiptBusyIds={receiptBusyIds}
              activities={item.activities}
              pointerPlans={pointerPlans}
              approvalBusyIds={approvalBusyIds}
              interactionBusyIds={interactionBusyIds}
              key={item.key}
              libraryId={libraryId}
              onAction={onAction}
              onExpand={onToolExpand}
              onResolveApproval={onResolveApproval}
              ownerScope={ownerScope}
            />
          );
        }
        if (item.type === 'tool-activity') {
          return (
            <AgentToolActivityCard
              detailsVisible={detailsVisible}
              receiptBusy={receiptBusyIds?.has(item.activity.id)}
              activity={item.activity}
              pointerPlan={pointerPlans.get(item.activity.id)}
              approvalBusy={Boolean(
                item.activity.approval
                && approvalBusyIds.has(item.activity.approval.approvalId)
              )}
              interactionBusy={Boolean(
                item.activity.interaction
                && interactionBusyIds.has(item.activity.interaction.interactionId)
              )}
              key={item.key}
              libraryId={libraryId}
              onAction={onAction}
              onExpand={onToolExpand}
              ownerScope={ownerScope}
              onResolveApproval={onResolveApproval}
            />
          );
        }
        if (item.type === 'assistant-work-item') {
          const status = item.item.assistantItem.status;
          const failed = status === 'failed' || status === 'cancelled' || status === 'interrupted';
          return (
            <AssistantItemSurface
              data-status={status}
              data-variant="work"
              data-work-kind="commentary"
              key={item.key}
            >
              <div className="agent-work-item-content"><AgentMessageContent content={item.item.content} showCopy={false} /></div>
              {failed ? (
                <span className="agent-work-item-state">{t(WORK_ITEM_STATUS_LABELS[status])}</span>
              ) : null}
            </AssistantItemSurface>
          );
        }
        if (item.message.role === 'user') {
          return (
            <UserMessageBubble key={item.key}><AgentMessageAttachments attachments={item.message.attachments}
              scope={ownerScope ? { ownerScope, libraryId } : null} sessionId={item.message.sessionId} />{item.message.content}</UserMessageBubble>
          );
        }
        return (
          <AssistantItemSurface data-variant="conversation" key={item.key}>
            <AgentMessageContent content={item.message.content} />
          </AssistantItemSurface>
        );
  };

  return (
    <Timeline>
      {items.map(item => {
        const runId = timelineItemRunId(item);
        const presentation = runId ? runPresentations.get(continuation.rootById.get(runId) || runId) : undefined;
        const user = item.type === 'message' && item.message.role === 'user';
        const expanded = presentation
          ? expandedRuns.get(presentation.expansionKey) ?? !presentation.autoCollapse : true;
        const collapsed = Boolean(presentation?.collapsible && !expanded
          && item.layer !== 'conversation');
        const elapsed = presentation?.firstKey === item.key ? (
          <AgentRunElapsed run={presentation.run} collapsible={presentation.collapsible}
            changes={renderFileChanges(presentation.expansionKey, presentation.attempts)}
            expanded={expanded} onToggle={() => {
              onToolExpand?.();
              setRunExpanded(presentation.expansionKey, !expanded);
            }} />
        ) : null;
        return <React.Fragment key={item.key}>
          {!user ? elapsed : null}
          <div className="agent-timeline-entry" data-user={user}
            data-empty={item.type === 'assistant-work-item' && item.item.assistantItem.status === 'streaming' && !item.item.content.trim() || undefined}
            data-agent-question={user && item.type === 'message' ? item.message.id : undefined}
            aria-hidden={collapsed || undefined} {...(collapsed ? { inert: '' } : {})}>
            <div className="agent-timeline-entry-inner">
              <div className="agent-timeline-entry-content">{renderItem(item, !collapsed)}</div>
            </div>
          </div>
          {user ? elapsed : null}
        </React.Fragment>;
      })}
      {[...runPresentations.values()].filter(presentation => !presentation.firstKey).map(({ run, attempts, expansionKey }) => (
        <AgentRunElapsed key={run.id} run={run} changes={renderFileChanges(expansionKey, attempts)}
          collapsible={false} expanded={false} onToggle={() => {}} />
      ))}
      {reserveLiveStatus ? (
        <LiveStatus role={liveStatus ? 'status' : undefined} aria-live={liveStatus ? 'polite' : undefined}
          aria-hidden={!liveStatus || undefined} data-agent-live-status={liveStatus?.kind} data-agent-live-status-slot>
          {liveStatus?.kind === 'compaction' ? <IconShrink aria-hidden="true" /> : null}
          {liveStatus ? <AgentActivityText $active>{liveStatus.label}</AgentActivityText> : null}
        </LiveStatus>
      ) : null}
    </Timeline>
  );
}

// Layout-only workspace updates must not rebuild the retained tool and message tree.
export default React.memo(AgentTimeline);
