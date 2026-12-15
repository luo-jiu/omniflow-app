import React from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import AgentToolIcon from './AgentToolIcon';

import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { normalizeAgentPreparedActionPublic } from '@/shared/agent/agent-prepared-action';
import type {
  AgentOwnerScope,
  AgentPresentationAction,
  AgentPresentationBlock,
  AgentPreparedActionPublic,
  AgentToolActivitySnapshot,
  AgentToolApprovalSnapshot,
} from '@/shared/agent/agent.types';
import type { AgentShellOutputFrameV1 } from '@/shared/agent/shell/agent-shell.types';
import type { MessageKey, Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import {
  buildAgentToolPresentation,
  buildAgentToolSummary,
} from '../agent-tool-presentation';
import { formatAgentShellCommandForDisplay } from '../agent-shell-command-display';
import AgentConfirmationCard from './AgentConfirmationCard';
import AgentInteractionBlock from './AgentInteractionBlock';
import AgentActivityText from './AgentActivityText';
import AgentDisclosureChevron from './AgentDisclosureChevron';
import AgentToolObservationPreview from './AgentToolObservationPreview';
import type { AgentComputerPointerPlan } from '../agent-computer-pointer-plan';
import AgentToolAxPreview from './AgentToolAxPreview';
import AgentToolDetailsPreview from './AgentToolDetailsPreview';
import { agentToolDetailSurfaceStyles } from './agent-tool-detail-styles';
import { readAgentShellLogPage } from '../services/agent.api';
import { useAgentToolDetailLayout } from '../agent-tool-detail-layout';

const TOOL_DETAIL_TRANSITION_MS = 220;

const ActivityCard = styled.article`
  --agent-tool-record-color: color-mix(
    in srgb,
    var(--app-text-muted) 88%,
    var(--app-text-secondary)
  );

  width: min(620px, 100%);
  align-self: flex-start;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;

  .agent-activity-header {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 20px;
  }

  &[data-expandable='true'] .agent-activity-header {
    cursor: pointer;
  }

  .agent-activity-status-icon {
    width: 16px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    color: var(--agent-tool-record-color);
  }

  &[data-status='completed'] .agent-activity-status-icon {
    color: var(--agent-tool-record-color);
  }

  &[data-status='completed'] .agent-activity-status-icon .semi-icon,
  &[data-status='completed'] .agent-activity-status-icon svg,
  &[data-status='completed'] .agent-activity-status-icon svg * {
    color: var(--agent-tool-record-color);
  }

  &[data-status='failed'] .agent-activity-status-icon {
    color: var(--semi-color-danger);
  }

  &[data-status='cancelled'] .agent-activity-status-icon,
  &[data-status='interrupted'] .agent-activity-status-icon {
    color: var(--semi-color-warning);
  }

  &[data-status='running'] .agent-activity-status-icon {
    color: var(--agent-tool-record-color);
  }

  &[data-status='preparing'] .agent-activity-status-icon {
    color: var(--agent-tool-record-color);
  }

  .agent-activity-title {
    min-width: 0;
    flex: 1;
    margin: 0;
    font-size: 13px;
    line-height: 20px;
    font-weight: 400;
    color: var(--agent-tool-record-color);
    display: flex;
    align-items: baseline;
    gap: 5px;
  }

  &[data-expandable='true'] .agent-activity-title {
    flex: 0 1 auto;
  }

  .agent-activity-title > span:first-child {
    flex: none;
    color: var(--agent-tool-record-color);
    -webkit-text-fill-color: var(--agent-tool-record-color);
  }
  .agent-activity-title > .agent-activity-live-label {
    flex: 1;
    min-width: 0;
    max-width: 100%;
  }
  .agent-activity-subject {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    background: transparent; border: 0; padding: 0;
    color: var(--agent-tool-record-color);
    -webkit-text-fill-color: var(--agent-tool-record-color);
    font: inherit;
  }
  button.agent-activity-subject { text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
  .agent-activity-expand { width: 20px; height: 20px; flex: none; padding: 0; border: 0;
    display: inline-flex; align-items: center; justify-content: center;
    margin-left: -5px; margin-right: -22px; opacity: 0; pointer-events: none;
    background: transparent; color: var(--agent-tool-record-color); cursor: pointer;
    transition: opacity 120ms ease; }
  .agent-activity-expand .semi-icon,
  .agent-activity-expand svg,
  .agent-activity-expand svg * { color: var(--agent-tool-record-color); }
  .agent-activity-header:hover .agent-activity-expand,
  .agent-activity-expand:focus-visible { opacity: 1; pointer-events: auto; }
  button:focus-visible { outline: 2px solid var(--semi-color-primary); outline-offset: 2px; }

  .agent-activity-state {
    flex: none;
    color: var(--app-text-muted);
    font-size: 12px;
  }

  .agent-activity-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition:
      grid-template-rows ${TOOL_DETAIL_TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 150ms ease,
      visibility 0s linear ${TOOL_DETAIL_TRANSITION_MS}ms;
  }

  .agent-activity-collapse[data-open='true'] {
    grid-template-rows: 1fr;
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-delay: 0s;
  }

  .agent-activity-collapse-inner {
    min-height: 0;
    overflow: hidden;
    transform: translateY(-2px);
    transition: transform ${TOOL_DETAIL_TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .agent-activity-collapse[data-open='true'] .agent-activity-collapse-inner {
    transform: translateY(0);
  }

  .agent-activity-body {
    display: grid;
    gap: 6px;
    margin: 4px 0;
  }

  .agent-activity-body[data-observation='true'] {
    gap: 2px;
    margin: 2px 0 0;
  }

  .agent-activity-body[data-scrollable='true'] {
    ${agentToolDetailSurfaceStyles}
    ${workspaceScrollbarStyles}

    max-height: 256px;
    overflow: auto;
    overflow-anchor: none;
  }

  .agent-activity-message {
    margin: 0;
    color: var(--app-text-muted);
    font-size: 13px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .agent-activity-progress-track {
    height: 4px;
    margin-top: 8px;
    overflow: hidden;
    border-radius: var(--app-radius-large);
    background: var(--semi-color-fill-1);
  }

  .agent-activity-progress-value {
    height: 100%;
    border-radius: inherit;
    background: var(--semi-color-primary);
    transition: width 160ms ease;
  }

  .agent-activity-details {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 5px 12px;
    margin: 0;
    font-size: 13px;
  }

  .agent-activity-details dt {
    color: var(--app-text-muted);
  }

  .agent-activity-details dd {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .agent-activity-details dd[data-output-preview] {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
  }

  .agent-activity-details dd[data-output-stream='stderr'] {
    color: var(--semi-color-danger);
  }

  .agent-activity-artifact {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 0;
    border-radius: 0;
    background: transparent;
  }

  .agent-activity-artifact-icon {
    width: 24px;
    height: 24px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    color: var(--semi-color-primary);
  }

  .agent-activity-artifact-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }

  .agent-activity-action {
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-muted);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .agent-activity-action:hover,
  .agent-activity-action:focus-visible {
    outline: 0;
    background: var(--semi-color-fill-1);
    color: var(--app-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .agent-activity-expand {
      transition: none;
    }

    .agent-activity-expand .semi-icon,
    .agent-activity-collapse,
    .agent-activity-collapse-inner {
      transition: none;
    }
  }

`;

const ShellActivity = styled.section`
  --agent-tool-record-color: color-mix(
    in srgb,
    var(--app-text-muted) 88%,
    var(--app-text-secondary)
  );
  --agent-tool-record-hover-color: var(--agent-tool-record-color);

  width: min(620px, 100%);
  min-width: 0;
  align-self: flex-start;

  .agent-shell-summary {
    width: 100%;
    min-width: 0;
    min-height: 20px;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--agent-tool-record-color);
    font: inherit;
    text-align: left;
  }

  button.agent-shell-summary {
    cursor: pointer;
  }

  button.agent-shell-summary:hover .agent-shell-summary-label,
  button.agent-shell-summary:hover .agent-shell-summary-command,
  button.agent-shell-summary:focus-visible .agent-shell-summary-label,
  button.agent-shell-summary:focus-visible .agent-shell-summary-command {
    color: var(--agent-tool-record-hover-color);
  }

  button.agent-shell-summary:focus-visible {
    outline: 2px solid var(--semi-color-focus-border);
    outline-offset: 1px;
  }

  &[data-status='failed'] .agent-shell-summary-label {
    color: var(--semi-color-danger);
  }

  &[data-status='cancelled'] .agent-shell-summary-label,
  &[data-status='interrupted'] .agent-shell-summary-label {
    color: var(--semi-color-warning);
  }

  .agent-shell-summary-label {
    flex: none;
    color: var(--agent-tool-record-color);
    font-size: 13px;
    line-height: 1.4;
  }

  .agent-shell-summary-command {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    color: var(--agent-tool-record-color);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 13px;
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: pre;
    direction: ltr;
    unicode-bidi: isolate;
  }

  .agent-shell-summary-chevron {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    margin-left: -5px;
    margin-right: -22px;
    opacity: 0;
    color: var(--agent-tool-record-color);
    pointer-events: none;
    transition: opacity 120ms ease;
  }

  .agent-shell-summary-chevron .semi-icon,
  .agent-shell-summary-chevron svg,
  .agent-shell-summary-chevron svg * {
    color: var(--agent-tool-record-color);
  }

  button.agent-shell-summary:hover .agent-shell-summary-chevron,
  button.agent-shell-summary:focus-visible .agent-shell-summary-chevron {
    opacity: 1;
  }

  .agent-shell-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition:
      grid-template-rows 220ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 150ms ease,
      visibility 0s linear 220ms;
  }

  .agent-shell-collapse[data-open='true'] {
    grid-template-rows: 1fr;
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-delay: 0s;
  }

  .agent-shell-collapse-inner {
    min-height: 0;
    overflow: hidden;
    transform: translateY(-2px);
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .agent-shell-collapse[data-open='true'] .agent-shell-collapse-inner {
    transform: translateY(0);
  }

  .agent-shell-terminal {
    ${agentToolDetailSurfaceStyles}
    ${workspaceScrollbarStyles}

    max-height: 256px;
    margin-top: 4px;
    overflow: auto;
    overflow-anchor: none;
    color: var(--app-text);
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
  }

  .agent-shell-terminal-command,
  .agent-shell-terminal-output {
    margin: 0;
    font: inherit;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .agent-shell-terminal-command {
    direction: ltr;
    unicode-bidi: isolate;
  }

  .agent-shell-terminal-prompt {
    color: var(--semi-color-primary);
    user-select: none;
  }

  .agent-shell-terminal-output {
    margin-top: 7px;
    padding-top: 7px;
    border-top: 1px solid var(--app-border);
  }

  .agent-shell-terminal-output [data-stream='stderr'] {
    color: var(--semi-color-danger);
  }

  .agent-shell-log-empty,
  .agent-shell-log-notice {
    margin: 7px 0 0;
    padding-top: 7px;
    border-top: 1px solid var(--app-border);
    color: var(--app-text-secondary);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.5;
  }

  .agent-shell-log-more {
    min-height: 24px;
    margin-top: 7px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-secondary);
    font: inherit;
    cursor: pointer;
  }

  .agent-shell-log-more:hover,
  .agent-shell-log-more:focus-visible {
    outline: 0;
    background: var(--app-hover-bg);
    color: var(--app-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .agent-shell-summary-chevron,
    .agent-shell-summary-chevron .semi-icon,
    .agent-shell-collapse,
    .agent-shell-collapse-inner {
      transition: none;
    }
  }
`;

const STATUS_LABELS: Record<AgentToolActivitySnapshot['status'], MessageKey> = {
  preparing: 'agent.activity.preparing',
  awaiting_approval: 'agent.activity.awaitingApproval',
  awaiting_interaction: 'agent.interaction.pending',
  cancelled: 'agent.timeline.canceled',
  completed: 'agent.activity.completed',
  failed: 'agent.timeline.failed',
  interrupted: 'agent.timeline.interrupted',
  running: 'agent.activity.running',
};

function AgentDetailEntry({ entry }: { entry: Extract<AgentPresentationBlock, { type: 'details' }>['entries'][number] }) {
  const { t } = useI18n();
  // Old entry descriptions may have only the label. Canonical Shell frames use stream directly.
  const stream = entry.outputStream ?? (entry.label === '标准输出' ? 'stdout' : entry.label === '错误输出' ? 'stderr' : undefined);
  return <>
    <dt>{stream === 'stdout' ? t('agent.shell.stdout') : stream === 'stderr' ? t('agent.shell.stderr') : entry.label}</dt>
    <dd data-output-preview={stream ? true : undefined} data-output-stream={stream}>{entry.value}</dd>
  </>;
}

function renderBlock(
  t: Translate,
  block: AgentPresentationBlock,
  index: number,
  interactive: boolean,
  interactionBusy: boolean,
  onAction?: (action: AgentPresentationAction) => void,
  receiptBusy = false,
  imageContext?: {
    libraryId: number;
    open: boolean;
    onExpand?: () => void;
    ownerScope: AgentOwnerScope | null;
    sessionId: string;
    toolRunId: string;
    pointerPlan?: AgentComputerPointerPlan;
  },
) {
  if (block.type === 'computer-ax') {
    if (!imageContext?.open || !imageContext.ownerScope) return null;
    return <AgentToolAxPreview key={JSON.stringify([imageContext.ownerScope.accountScope, imageContext.ownerScope.backendScope,
      imageContext.libraryId, imageContext.sessionId, imageContext.toolRunId, 'computer-ax'])}
      tree={block.tree} truncated={block.truncated} scope={block.scope} scopeScanComplete={block.scopeScanComplete} />;
  }
  if (block.type === 'attachment-image') {
    if (!imageContext?.open) return null;
    return <AgentToolObservationPreview
      alt={block.alt}
      attachmentId={block.attachmentId}
      key={JSON.stringify([imageContext.ownerScope?.accountScope, imageContext.ownerScope?.backendScope,
        imageContext.libraryId, imageContext.sessionId, imageContext.toolRunId, block.attachmentId])}
      libraryId={imageContext.libraryId}
      ownerScope={imageContext.ownerScope}
      sessionId={imageContext.sessionId}
      toolRunId={imageContext.toolRunId}
      pointerPlan={imageContext.pointerPlan}
    />;
  }
  if (block.type === 'choice' || block.type === 'form') {
    if (!interactive) {
      return (
        <p className="agent-activity-message" key={`${block.type}:${block.interactionId}`}>
          {t('agent.activity.completeInput')}
        </p>
      );
    }
    return (
      <AgentInteractionBlock
        block={block}
        busy={interactionBusy}
        key={`${block.type}:${block.interactionId}`}
        onAction={onAction}
      />
    );
  }
  if (block.type === 'progress') {
    const percent = block.percent === undefined ? null : Math.max(0, Math.min(100, block.percent));
    return (
      <div key={`progress:${index}`}>
        <p className="agent-activity-message">{block.label}</p>
        {percent !== null ? (
          <div
            aria-label={t('agent.activity.progress', { label: block.label, percent: Math.round(percent) })}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(percent)}
            className="agent-activity-progress-track"
            role="progressbar"
          >
            <div className="agent-activity-progress-value" style={{ width: `${percent}%` }} />
          </div>
        ) : null}
      </div>
    );
  }
  if (block.type === 'details') {
    const details = (
      <dl className="agent-activity-details" key={`details:${index}`}>
        {block.entries.map(entry => (
          <AgentDetailEntry key={`${entry.label}:${entry.value}`} entry={entry} />
        ))}
        {interactive && onAction ? block.actions?.map(action => <div key={`${action.action}:${action.label}`}>
          <button className="agent-activity-action" type="button" disabled={receiptBusy} onClick={() => onAction(action)}>
            {receiptBusy ? t('agent.activity.readingReceipt') : action.label}
          </button>
        </div>) : null}
      </dl>
    );
    if (!block.collapsible) return details;
    if (!imageContext?.open || !imageContext.ownerScope) return null;
    return (
      <AgentToolDetailsPreview
        key={JSON.stringify([imageContext.ownerScope.accountScope, imageContext.ownerScope.backendScope,
          imageContext.libraryId, imageContext.sessionId, imageContext.toolRunId, 'details', index])}
        onExpand={imageContext.onExpand}
        title={block.title || t('agent.activity.details')}
      >
        {details}
      </AgentToolDetailsPreview>
    );
  }
  if (block.type === 'artifact') {
    return (
      <div className="agent-activity-artifact" key={`artifact:${block.artifact.id}`}>
        <span className="agent-activity-artifact-icon">
          {block.artifact.kind === 'directory'
            ? <OutlineIcon name="folder" />
            : <OutlineIcon name="file" />}
        </span>
        <span className="agent-activity-artifact-name" title={block.artifact.name}>
          {block.artifact.name}
        </span>
        {onAction ? block.actions?.map(action => (
          <button
            className="agent-activity-action"
            key={`${action.action}:${action.label}`}
            onClick={() => onAction(action)}
            type="button"
          >
            {action.label}
          </button>
        )) : null}
      </div>
    );
  }
  if (block.type === 'notice') {
    return <p className="agent-activity-message" key={`notice:${index}`}>{block.message}</p>;
  }
  if (block.type === 'status') {
    return <p className="agent-activity-message" key={`status:${index}`}>{block.label}</p>;
  }
  return null;
}

interface AgentToolActivityCardProps {
  pointerPlan?: AgentComputerPointerPlan;
  detailsVisible?: boolean;
  receiptBusy?: boolean;
  activity: AgentToolActivitySnapshot;
  approvalBusy: boolean;
  interactive?: boolean;
  interactionBusy: boolean;
  libraryId: number;
  onAction?: (action: AgentPresentationAction) => void;
  onExpand?: () => void;
  ownerScope: AgentOwnerScope | null;
  onResolveApproval: (
    approval: AgentToolApprovalSnapshot,
    approved: boolean,
    preparedAction?: AgentPreparedActionPublic,
  ) => void;
}

interface AgentShellActivityProps {
  activity: AgentToolActivitySnapshot;
  detailsVisible: boolean;
  libraryId: number;
  onExpand?: () => void;
  ownerScope: AgentOwnerScope | null;
}

const SHELL_ACTIVITY_LABELS = {
  preparing: 'agent.shell.preparing',
  awaiting_approval: 'agent.shell.waiting',
  awaiting_interaction: 'agent.shell.waiting',
  cancelled: 'agent.shell.cancelled',
  completed: 'agent.shell.completed',
  failed: 'agent.shell.failed',
  interrupted: 'agent.shell.interrupted',
  running: 'agent.shell.running',
} satisfies Record<AgentToolActivitySnapshot['status'], MessageKey>;

function shellCommand(activity: AgentToolActivitySnapshot): string {
  try {
    const action = normalizeAgentPreparedActionPublic(activity.preparation?.action);
    return action.kind === 'shell.run' ? action.command : '';
  } catch {
    return '';
  }
}

function AgentShellActivity({ activity, detailsVisible, libraryId, onExpand, ownerScope }: AgentShellActivityProps) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [frames, setFrames] = React.useState<readonly AgentShellOutputFrameV1[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | undefined>();
  const [expired, setExpired] = React.useState(false);
  const [unavailableThrough, setUnavailableThrough] = React.useState<number | null>(null);
  const [readFailed, setReadFailed] = React.useState(false);
  const requestGenerationRef = React.useRef(0);
  const loadingRef = React.useRef(false);
  const command = shellCommand(activity);
  const displayCommand = formatAgentShellCommandForDisplay(command);
  const commandSummary = displayCommand || t('agent.shell.command');
  const statusLabel = t(SHELL_ACTIVITY_LABELS[activity.status]);
  const canExpand = Boolean(activity.result && ownerScope);

  React.useLayoutEffect(() => {
    requestGenerationRef.current += 1;
    loadingRef.current = false;
    setOpen(false);
    setLoaded(false);
    setLoading(false);
    setFrames([]);
    setNextCursor(undefined);
    setExpired(false);
    setUnavailableThrough(null);
    setReadFailed(false);
    return () => {
      requestGenerationRef.current += 1;
      loadingRef.current = false;
    };
  }, [
    activity.id,
    detailsVisible,
    libraryId,
    ownerScope?.accountScope,
    ownerScope?.backendScope,
  ]);

  const loadPage = async (cursor?: string) => {
    if (loadingRef.current || !ownerScope || !detailsVisible) return;
    const generation = requestGenerationRef.current;
    const requestOwnerScope = { ...ownerScope };
    loadingRef.current = true;
    setLoading(true);
    setReadFailed(false);
    try {
      const page = await readAgentShellLogPage({
        ...(cursor ? { cursor } : {}),
        libraryId,
        maxBytes: 128 * 1024,
        maxFrames: 128,
        ownerScope: requestOwnerScope,
        runId: activity.runId,
        sessionId: activity.sessionId,
        toolRunId: activity.id,
        version: 1,
      });
      if (generation !== requestGenerationRef.current) return;
      setFrames(current => {
        const merged = new Map(current.map(frame => [frame.sequence, frame]));
        page.frames.forEach(frame => merged.set(frame.sequence, frame));
        return Array.from(merged.values()).sort((left, right) => left.sequence - right.sequence);
      });
      setNextCursor(page.nextCursor);
      setExpired(page.expired);
      setUnavailableThrough(current => (
        page.unavailableThrough === null
          ? current
          : Math.max(current || 0, page.unavailableThrough)
      ));
      setLoaded(true);
    } catch {
      if (generation !== requestGenerationRef.current) return;
      setReadFailed(true);
    } finally {
      if (generation === requestGenerationRef.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  };

  const toggle = () => {
    if (!canExpand || !detailsVisible) return;
    const nextOpen = !open;
    onExpand?.();
    setOpen(nextOpen);
    if (nextOpen && !loaded && !loading) void loadPage();
  };

  const summaryContent = (
    <>
      <AgentToolIcon activity={activity} />
      <span className="agent-shell-summary-label">{activity.status === 'running' || activity.status === 'preparing'
        ? <AgentActivityText $active>{statusLabel}</AgentActivityText>
        : statusLabel}</span>
      <code className="agent-shell-summary-command" title={commandSummary}>
        {commandSummary}
      </code>
    </>
  );

  return (
    <ShellActivity data-status={activity.status}>
      {canExpand ? (
        <button
          aria-expanded={open}
          aria-label={t('agent.shell.summary', { status: statusLabel, command: commandSummary })}
          className="agent-shell-summary"
          onClick={toggle}
          type="button"
        >
          {summaryContent}
          <span className="agent-shell-summary-chevron">
            <AgentDisclosureChevron expanded={open} />
          </span>
        </button>
      ) : (
        <div className="agent-shell-summary">{summaryContent}</div>
      )}
      {canExpand ? (
        <div
          aria-hidden={!open}
          className="agent-shell-collapse"
          data-open={open ? true : undefined}
        >
          <div className="agent-shell-collapse-inner">
            <div aria-label={t('agent.shell.output')} className="agent-shell-terminal" role="region">
              <pre className="agent-shell-terminal-command">
                <span aria-hidden="true" className="agent-shell-terminal-prompt">$ </span>
                {displayCommand || t('agent.shell.missingCommand')}
              </pre>
              {expired ? (
                <p className="agent-shell-log-notice">{t('agent.shell.expired')}</p>
              ) : unavailableThrough !== null ? (
                <p className="agent-shell-log-notice">{t('agent.shell.unavailable')}</p>
              ) : null}
              {frames.length > 0 ? (
                <pre className="agent-shell-terminal-output">
                  {frames.map(frame => (
                    <span data-stream={frame.stream} key={frame.sequence}>{frame.text}</span>
                  ))}
                </pre>
              ) : loaded && !loading && !readFailed && !expired ? (
                <p className="agent-shell-log-empty">{t('agent.shell.empty')}</p>
              ) : null}
              {readFailed ? <p className="agent-shell-log-notice" role="alert">{t('agent.shell.readFailed')}</p> : null}
              {loading ? <p className="agent-shell-log-notice" role="status">{t('agent.shell.loading')}</p> : null}
              {!loading && nextCursor ? (
                <button
                  className="agent-shell-log-more"
                  onClick={() => { void loadPage(nextCursor); }}
                  type="button"
                >
                  {t('agent.shell.more')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </ShellActivity>
  );
}

function AgentToolDetailBody({
  id, open, detailsVisible, observation, scrollable, children,
}: {
  id: string;
  open: boolean;
  detailsVisible: boolean;
  observation: boolean;
  scrollable: boolean;
  children: (contentVisible: boolean) => React.ReactNode;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const workspaceActive = React.useContext(WorkspaceVisibilityContext);
  const active = detailsVisible && workspaceActive;
  const [retained, setRetained] = React.useState(false);
  React.useLayoutEffect(() => {
    if (active && open) {
      if (!retained) setRetained(true);
      return;
    }
    if (!retained) return;
    if (!active || (typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) {
      setRetained(false);
      return;
    }
    // Keep the natural body until its grid finishes shrinking. The fallback also
    // releases it when a cancelled/disabled transition emits no transitionend.
    const timeout = setTimeout(() => setRetained(false), TOOL_DETAIL_TRANSITION_MS + 50);
    return () => clearTimeout(timeout);
  }, [active, open, retained]);
  useAgentToolDetailLayout(ref, id, open && active, observation);
  return (
    <div
      aria-hidden={!open}
      {...(!open ? { inert: '' } : {})}
      className="agent-activity-collapse"
      data-open={open ? true : undefined}
      onTransitionEnd={event => {
        if (!open && event.target === event.currentTarget && event.propertyName === 'grid-template-rows') {
          setRetained(false);
        }
      }}
    >
      <div className="agent-activity-collapse-inner">
        <div ref={ref} className="agent-activity-body"
          data-observation={observation ? true : undefined}
          data-scrollable={scrollable ? true : undefined}>
          {children(active && (open || retained))}
        </div>
      </div>
    </div>
  );
}

export default function AgentToolActivityCard({
  pointerPlan,
  detailsVisible = true,
  receiptBusy = false,
  activity,
  approvalBusy,
  interactive = true,
  interactionBusy,
  libraryId,
  onAction,
  onExpand,
  onResolveApproval,
  ownerScope,
}: AgentToolActivityCardProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  if (
    interactive
    && activity.status === 'awaiting_approval'
    && activity.approval?.status === 'pending'
  ) {
    const approval: AgentToolApprovalSnapshot = {
      approvalId: activity.approval.approvalId,
      call: activity.call,
      ...(activity.preparation ? { preparation: activity.preparation } : {}),
      preview: activity.approval.preview,
      runId: activity.runId,
      sessionId: activity.sessionId,
    };
    return (
      <AgentConfirmationCard
        approval={approval}
        busy={approvalBusy}
        libraryId={libraryId}
        onResolve={(approved, preparedAction) => (
          onResolveApproval(approval, approved, preparedAction)
        )}
      />
    );
  }

  if (activity.call.name === 'shell.run') {
    return (
      <AgentShellActivity
        activity={activity}
        detailsVisible={detailsVisible}
        libraryId={libraryId}
        onExpand={onExpand}
        ownerScope={ownerScope}
      />
    );
  }

  const active = activity.status === 'running' || activity.status === 'preparing';
  const nameOnlyRead = ['file.read', 'attachment.read'].includes(activity.call.name) && (activity.status === 'completed' || active);
  const blocks = nameOnlyRead ? [] : buildAgentToolPresentation(activity, libraryId, t);
  const observationDetails = blocks.some(block => block.type === 'attachment-image' || block.type === 'computer-ax'
    || block.type === 'details' && block.collapsible);
  const summary = buildAgentToolSummary(activity, libraryId, t);
  const forcedBody = activity.status === 'interrupted'
    || activity.status === 'cancelled' || Boolean(activity.interaction)
    || (activity.status === 'running' && Boolean(activity.progress));
  const expandable = blocks.length > 0 && !forcedBody;
  const showBody = expanded || forcedBody;
  const expansionLabel = t(expanded ? 'agent.activity.hideDetails' : 'agent.activity.showDetails');
  const toggleExpanded = () => {
    onExpand?.();
    setExpanded(value => !value);
  };
  return (
    <ActivityCard
      data-expandable={expandable ? true : undefined}
      data-status={activity.status}
    >
      <div
        className="agent-activity-header"
        onClick={expandable ? toggleExpanded : undefined}
      >
        <span className="agent-activity-status-icon">
          <AgentToolIcon activity={activity} />
        </span>
        <div className="agent-activity-title">
          {active ? <span className="agent-activity-live-label"><AgentActivityText $active>{summary.label}{summary.subject ? ` ${summary.subject}` : ''}</AgentActivityText></span> : <>
          <span>{summary.label}</span>
          {summary.subject ? summary.action && onAction ? (
            <button className="agent-activity-subject" type="button" title={summary.subject}
              onClick={(event?: React.MouseEvent) => {
                event?.stopPropagation();
                onAction(summary.action!);
              }}>{summary.subject}</button>
          ) : <span className="agent-activity-subject" title={summary.subject}>{summary.subject}</span> : null}
          </>}
        </div>
        {activity.status !== 'completed' && !active ? <span className="agent-activity-state">{t(STATUS_LABELS[activity.status])}</span> : null}
        {expandable ? <button type="button" className="agent-activity-expand"
          aria-label={expansionLabel} title={expansionLabel}
          aria-expanded={showBody} onClick={(event?: React.MouseEvent) => {
            event?.stopPropagation();
            toggleExpanded();
          }}>
          <AgentDisclosureChevron expanded={showBody} />
        </button> : null}
      </div>
      {blocks.length > 0 ? (
        <AgentToolDetailBody id={activity.id} open={showBody} detailsVisible={detailsVisible}
          key={JSON.stringify([ownerScope?.accountScope, ownerScope?.backendScope, libraryId, activity.sessionId, activity.id])}
          observation={observationDetails} scrollable={expandable && !observationDetails}>
          {contentVisible => blocks.map((block, index) => renderBlock(
            t,
            block,
            index,
            interactive,
            interactionBusy,
            onAction,
            receiptBusy,
            { libraryId, open: contentVisible, onExpand, ownerScope, sessionId: activity.sessionId, toolRunId: activity.id, pointerPlan },
          ))}
        </AgentToolDetailBody>
      ) : null}
    </ActivityCard>
  );
}
