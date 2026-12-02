import { libraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import React from 'react';
import { isAgentRendererMutationTool } from '@/shared/agent/agent-library-actions';
import { useAgentAttachments } from './useAgentAttachments';
import { useAgentDraftRecovery } from './useAgentDraftRecovery';

import type {
  AgentAppContext,
  AgentChatStreamEvent,
  AgentInteractionResponse,
  AgentMessage,
  AgentOwnerScope,
  AgentPreparedActionPublic,
  AgentReasoningEffort,
  AgentRunSnapshot,
  AgentSessionSummary,
  AgentToolActivitySnapshot,
  AgentToolApprovalSnapshot,
  AgentToolExecutionRequest,
  AgentToolPrepareRequest,
} from '@/shared/agent/agent.types';
import { serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { getResumableAgentRun } from '@/shared/agent/agent-run-continuation';
import { pickAgentSessionSummary, type AgentSessionPermissionMode } from '@/shared/agent/agent-session-management';
import {
  getAgentSession,
  completeAgentFileAuthority,
  completeAgentToolExecution,
  completeAgentToolPreparation,
  markAgentToolExecutionCommitted,
  resolveAgentToolApproval,
  submitAgentInteraction,
  startAgentChat,
  stopAgentChat,
  subscribeAgentChat,
  subscribeAgentFileAuthorityRequests,
  reconcileAgentPluginOperation,
} from '../services/agent.api';
import { resolveAgentFileAuthority } from '../services/agent-file-authority';
import { readAgentPerception } from '../services/agent-context.api';
import { executeAgentRendererTool } from '../services/agent-tool-executor';
import { prepareAgentRendererTool } from '../services/agent-tool-preparer';
import {
  appendBufferedAgentEvent,
  mergeAgentAssistantStreamEvent,
  reconcileCanonicalAgentRunMessages,
} from '../agent-stream-messages';
import {
  reconcileCanonicalAgentRunActivities,
  upsertAgentToolActivity,
} from '../agent-tool-activities';
import { upsertAgentRun } from '../agent-runs';
import { committedAgentFileParents, committedPluginRenameItems } from '../agent-published-file';
import { markRepositoryTreeSnapshotDirty } from '@/features/file-explorer/hooks/use-repository-tree/snapshot-store';
import { refreshDirectoryInTree } from '@/features/file-explorer/services/tree-locate';

interface UseAgentSessionInput {
  groupId?: string | null;
  permissionMode?: AgentSessionPermissionMode;
  appContext: AgentAppContext;
  model: string;
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
  onSessionChanged?: (sessionId: string) => void;
  onSessionTitleChanged?: () => void;
  ownerScope: AgentOwnerScope | null;
  profileId: string;
  reasoningEffort: AgentReasoningEffort;
  fastMode?: boolean;
}

function createMessageId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isAgentMessage(value: AgentMessage | null): value is AgentMessage {
  return Boolean(value);
}

function ensureToolTimelineAnchor(
  current: AgentMessage[],
  activity: AgentToolActivitySnapshot,
): AgentMessage[] {
  if (current.some(message => (
    message.runId === activity.runId
    && message.toolCallId === activity.call.id
  ))) return current;
  return [
    ...current,
    {
      content: `正在调用 ${activity.call.name}`,
      createdAt: activity.createdAt,
      id: `agent-tool-anchor-${activity.runId}-${activity.call.id}`,
      role: 'tool',
      runId: activity.runId,
      sessionId: activity.sessionId,
      toolCallId: activity.call.id,
      toolName: activity.call.name,
    },
  ];
}

export interface AgentComputerDraft {
  scopeKey: string;
  sessionId: string | null;
  revision: number;
  value: string;
}

export function useAgentSession({
  groupId,
  permissionMode,
  appContext,
  model,
  onRefreshDirectory,
  onSessionChanged,
  onSessionTitleChanged,
  ownerScope,
  profileId,
  reasoningEffort,
  fastMode,
}: UseAgentSessionInput) {
  const [messages, setMessages] = React.useState<AgentMessage[]>([]);
  const [draft, setDraftState] = React.useState('');
  const draftRef = React.useRef('');
  const draftRevisionRef = React.useRef(1);
  const setDraft = React.useCallback((value: React.SetStateAction<string>) => {
    draftRef.current = typeof value === 'function' ? value(draftRef.current) : value;
    draftRevisionRef.current += 1;
    setDraftState(draftRef.current);
  }, []);
  const readDraft = React.useCallback(() => draftRef.current, []);
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = React.useState<AgentSessionSummary | null>(null);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [isPreparing, setIsPreparing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [warning, setWarning] = React.useState<string | null>(null);
  const [runs, setRuns] = React.useState<AgentRunSnapshot[]>([]);
  const [toolActivities, setToolActivities] = React.useState<AgentToolActivitySnapshot[]>([]);
  const [approvalBusyIds, setApprovalBusyIds] = React.useState<Set<string>>(() => new Set());
  const [interactionBusyIds, setInteractionBusyIds] = React.useState<Set<string>>(() => new Set());
  const [receiptBusyIds, setReceiptBusyIds] = React.useState<Set<string>>(() => new Set());
  const receiptRequestsRef = React.useRef(new Set<string>());
  const ownerScopeKey = serializeAgentOwnerScope(ownerScope);
  const sessionScopeKey = `${ownerScopeKey}\u0000${Number(appContext.libraryId)}`;
  const attachments = useAgentAttachments(ownerScope ? { ownerScope, libraryId: Number(appContext.libraryId) } : null);
  const clearAttachments = attachments.clear;
  const { recover: recoverFailedDraft, clear: clearFailedDrafts } = useAgentDraftRecovery({
    scope: ownerScope ? { ownerScope, libraryId: Number(appContext.libraryId) } : null,
    draft, entries: attachments.entries, busy: isPreparing || isStreaming,
    readDraft, readEntries: attachments.getEntries, setDraft,
    restoreAttachments: attachments.restore, notify: setWarning,
  });
  const sessionScopeKeyRef = React.useRef(sessionScopeKey);
  const sessionIdRef = React.useRef<string | null>(null);
  const optimisticMessageIdRef = React.useRef<string | null>(null);
  const desyncedAssistantItemIdsRef = React.useRef<Set<string>>(new Set());
  const assistantRepairTokensRef = React.useRef<Map<string, symbol>>(new Map());
  const applyEventRef = React.useRef<(event: AgentChatStreamEvent) => void>(() => undefined);
  const pendingEventsRef = React.useRef<Map<string, AgentChatStreamEvent[]>>(new Map());
  const acceptPendingEventsRef = React.useRef(false);
  const restoringSessionIdRef = React.useRef<string | null>(null);
  const preparationTokenRef = React.useRef(0);
  const isPreparingRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const readComputerDraft = React.useCallback((): AgentComputerDraft => ({
    scopeKey: sessionScopeKeyRef.current,
    sessionId: sessionIdRef.current,
    revision: draftRevisionRef.current,
    value: draftRef.current,
  }), []);
  const compareAndSetComputerDraft = React.useCallback((expected: AgentComputerDraft, value: string, beginApply: () => void): boolean => {
    if (!mountedRef.current || isPreparingRef.current || expected.scopeKey !== sessionScopeKeyRef.current
      || expected.sessionId !== sessionIdRef.current || expected.revision !== draftRevisionRef.current
      || expected.value !== draftRef.current) return false;
    beginApply();
    setDraft(value);
    return true;
  }, [setDraft]);
  const refreshedPublicationsRef = React.useRef({ scope: '', ids: new Set<string>() });
  const liveRenameCompletionsRef = React.useRef(new Set<string>());
  React.useEffect(() => {
    if (!sessionId || sessionIdRef.current !== sessionId || sessionScopeKeyRef.current !== sessionScopeKey) return;
    const scope = `${sessionScopeKey}\u0000${sessionId}`;
    if (refreshedPublicationsRef.current.scope !== scope) refreshedPublicationsRef.current = { scope, ids: new Set() };
    const parents = new Set<number>();
    for (const activity of toolActivities) {
      const liveRename = liveRenameCompletionsRef.current.delete(`${scope}\u0000${activity.id}`);
      if (activity.sessionId !== sessionId || refreshedPublicationsRef.current.ids.has(activity.id)) continue;
      const affected = committedAgentFileParents(activity, Number(appContext.libraryId));
      if (!affected.length) continue;
      refreshedPublicationsRef.current.ids.add(activity.id);
      // Historical receipts still invalidate the tree; their names may have changed in a later operation.
      if (ownerScope && liveRename) for (const item of committedPluginRenameItems(activity, Number(appContext.libraryId))) {
        publishLibraryWindowChange(libraryWindowScope(ownerScope.accountScope, ownerScope.backendScope, Number(appContext.libraryId)),
          { kind: 'metadata', nodeId: item.nodeId });
        notifyLibraryNodesMutated({ ...ownerScope, libraryId: Number(appContext.libraryId), ...item, type: 'file', affectedParentIds: [item.parentId] });
      }
      affected.forEach(parent => parents.add(parent));
    }
    if (!parents.size) return;
    markRepositoryTreeSnapshotDirty(Number(appContext.libraryId));
    for (const parent of parents) {
      void Promise.resolve().then(() => {
        if (!mountedRef.current || sessionIdRef.current !== sessionId || sessionScopeKeyRef.current !== sessionScopeKey) return;
        return onRefreshDirectory ? onRefreshDirectory(parent) : refreshDirectoryInTree(parent);
      }).catch(() => {
        if (mountedRef.current && sessionIdRef.current === sessionId && sessionScopeKeyRef.current === sessionScopeKey) {
          setWarning('文件操作已完成，但目录树刷新失败，请刷新目标目录；不要重复执行。');
        }
      });
    }
  }, [appContext.libraryId, onRefreshDirectory, ownerScope, sessionId, sessionScopeKey, toolActivities]);
  const approvalsInFlightRef = React.useRef<Set<string>>(new Set());
  const interactionsInFlightRef = React.useRef<Set<string>>(new Set());
  const rendererPreparationsInFlightRef = React.useRef<Map<string, {
    controller: AbortController;
    runId: string;
    sessionId: string;
  }>>(new Map());
  const rendererExecutionsInFlightRef = React.useRef<Map<string, {
    committed: boolean;
    controller: AbortController;
    runId: string;
    sessionId: string;
    stopAfterCommit: boolean;
  }>>(new Map());

  const setPreparing = React.useCallback((value: boolean) => {
    isPreparingRef.current = value;
    setIsPreparing(value);
  }, []);

  const executeRendererRequest = React.useCallback(async (
    request: AgentToolExecutionRequest,
  ) => {
    if (rendererExecutionsInFlightRef.current.has(request.executionId)) return;
    const controller = new AbortController();
    rendererExecutionsInFlightRef.current.set(request.executionId, {
      committed: false,
      controller,
      runId: request.runId,
      sessionId: request.sessionId,
      stopAfterCommit: false,
    });
    try {
      const outcome = await executeAgentRendererTool(request, {
        onCommitted: async (result) => {
          const active = rendererExecutionsInFlightRef.current.get(request.executionId);
          if (active?.controller === controller) active.committed = true;
          await markAgentToolExecutionCommitted({
            executionId: request.executionId,
            libraryId: Number(request.appContext.libraryId),
            ownerScope: request.ownerScope,
            result,
            runId: request.runId,
            sessionId: request.sessionId,
          });
        },
        onRefreshDirectory,
        signal: controller.signal,
      });
      if (controller.signal.aborted && !outcome.committed && !isAgentRendererMutationTool(request.toolName)) return;
      await completeAgentToolExecution({
        executionId: request.executionId,
        libraryId: Number(request.appContext.libraryId),
        ownerScope: request.ownerScope,
        perception: outcome.perception,
        result: outcome.result,
        runId: request.runId,
        sessionId: request.sessionId,
      });
    } catch (executionError) {
      const cancelled = controller.signal.aborted
        || (executionError instanceof Error && executionError.name === 'AbortError');
      if (mountedRef.current && !cancelled) {
        setError(executionError instanceof Error ? executionError.message : 'Agent Tool 执行失败');
      }
    } finally {
      const active = rendererExecutionsInFlightRef.current.get(request.executionId);
      if (active?.controller === controller) {
        rendererExecutionsInFlightRef.current.delete(request.executionId);
        if (active.stopAfterCommit) {
          await stopAgentChat(active.sessionId).catch(() => false);
        }
      }
    }
  }, [onRefreshDirectory]);

  const prepareRendererRequest = React.useCallback(async (
    request: AgentToolPrepareRequest,
  ) => {
    if (rendererPreparationsInFlightRef.current.has(request.prepareId)) return;
    const controller = new AbortController();
    rendererPreparationsInFlightRef.current.set(request.prepareId, {
      controller,
      runId: request.runId,
      sessionId: request.sessionId,
    });
    try {
      const result = await prepareAgentRendererTool(request, { signal: controller.signal });
      if (controller.signal.aborted) return;
      await completeAgentToolPreparation({
        callId: request.callId,
        inputHash: request.inputHash,
        libraryId: Number(request.appContext.libraryId),
        ownerScope: request.ownerScope,
        prepareId: request.prepareId,
        result,
        runId: request.runId,
        sessionId: request.sessionId,
        toolRunId: request.toolRunId,
      });
    } catch (preparationError) {
      const cancelled = controller.signal.aborted
        || (preparationError instanceof Error && preparationError.name === 'AbortError');
      if (mountedRef.current && !cancelled) {
        setError(preparationError instanceof Error
          ? preparationError.message
          : 'Agent Tool 准备失败');
      }
    } finally {
      const active = rendererPreparationsInFlightRef.current.get(request.prepareId);
      if (active?.controller === controller) {
        rendererPreparationsInFlightRef.current.delete(request.prepareId);
      }
    }
  }, []);

  const repairAssistantStream = React.useCallback((targetSessionId: string) => {
    if (assistantRepairTokensRef.current.has(targetSessionId)) return;
    const libraryId = Number(appContext.libraryId);
    if (
      !ownerScope
      || !ownerScopeKey
      || !Number.isFinite(libraryId)
      || libraryId <= 0
      || sessionIdRef.current !== targetSessionId
    ) return;
    const repairToken = Symbol(targetSessionId);
    const repairScopeKey = sessionScopeKey;
    assistantRepairTokensRef.current.set(targetSessionId, repairToken);
    pendingEventsRef.current.delete(targetSessionId);

    void getAgentSession(ownerScope, libraryId, targetSessionId)
      .then((snapshot) => {
        if (
          !mountedRef.current
          || assistantRepairTokensRef.current.get(targetSessionId) !== repairToken
          || sessionScopeKeyRef.current !== repairScopeKey
          || sessionIdRef.current !== targetSessionId
          || snapshot.libraryId !== libraryId
        ) return;
        setMessages(snapshot.messages);
        setRuns(snapshot.runs);
        setToolActivities(snapshot.toolActivities);
        desyncedAssistantItemIdsRef.current.clear();
      })
      .catch(() => undefined)
      .finally(() => {
        if (assistantRepairTokensRef.current.get(targetSessionId) !== repairToken) return;
        assistantRepairTokensRef.current.delete(targetSessionId);
        const pending = pendingEventsRef.current.get(targetSessionId) || [];
        pendingEventsRef.current.delete(targetSessionId);
        if (
          !mountedRef.current
          || sessionScopeKeyRef.current !== repairScopeKey
          || sessionIdRef.current !== targetSessionId
        ) return;
        pending.forEach(event => applyEventRef.current(event));
      });
  }, [appContext.libraryId, ownerScope, ownerScopeKey, sessionScopeKey]);

  const applyEvent = React.useCallback((event: AgentChatStreamEvent) => {
    if (event.type === 'started') {
      const optimisticMessageId = optimisticMessageIdRef.current;
      if (optimisticMessageId) {
        setMessages(current => current.map(message => (
          message.id === optimisticMessageId
            ? { ...message, runId: event.runId, sessionId: event.sessionId }
            : message
        )));
        optimisticMessageIdRef.current = null;
      }
      setIsStreaming(true);
      setError(null);
      setRuns(current => upsertAgentRun(current, event.run));
      return;
    }
    if (event.type === 'run-updated') {
      setRuns(current => upsertAgentRun(current, event.run));
      return;
    }
    if (
      event.type === 'assistant-item-started'
      || event.type === 'assistant-item-delta'
      || event.type === 'assistant-item-finished'
    ) {
      const itemId = event.type === 'assistant-item-delta' ? event.itemId : event.item.id;
      if (
        event.type === 'assistant-item-delta'
        && desyncedAssistantItemIdsRef.current.has(itemId)
      ) return;
      setIsStreaming(true);
      setMessages((current) => {
        const result = mergeAgentAssistantStreamEvent(current, event);
        if (result.issue) {
          const alreadyDesynced = desyncedAssistantItemIdsRef.current.has(result.issue.itemId);
          desyncedAssistantItemIdsRef.current.add(result.issue.itemId);
          if (!alreadyDesynced) repairAssistantStream(event.sessionId);
        } else if (event.type === 'assistant-item-finished') {
          desyncedAssistantItemIdsRef.current.delete(itemId);
        }
        return result.messages;
      });
      return;
    }
    if (event.type === 'tool-started') {
      setIsStreaming(true);
      const activity = event.activity || {
        call: event.call,
        createdAt: new Date().toISOString(),
        id: `agent-tool-${event.runId}-${event.call.id}`,
        ordinal: 0,
        permissionBehavior: 'allow' as const,
        revision: 0,
        runId: event.runId,
        sessionId: event.sessionId,
        status: 'running' as const,
      };
      setMessages(current => ensureToolTimelineAnchor(current, activity));
      setToolActivities(current => upsertAgentToolActivity(current, activity));
      return;
    }
    if (event.type === 'tool-progress') {
      setToolActivities((current) => {
        if (event.activity) return upsertAgentToolActivity(current, event.activity);
        return current.map(activity => (
          activity.runId === event.runId && activity.call.id === event.callId
            ? {
                ...activity,
                progress: event.progress,
                progressUpdatedAt: new Date().toISOString(),
              }
            : activity
        ));
      });
      return;
    }
    if (event.type === 'tool-prepare-requested') {
      void prepareRendererRequest(event.preparation);
      return;
    }
    if (event.type === 'tool-prepare-cancelled') {
      rendererPreparationsInFlightRef.current.get(event.prepareId)?.controller.abort();
      return;
    }
    if (event.type === 'tool-execution-requested') {
      void executeRendererRequest(event.execution);
      return;
    }
    if (event.type === 'tool-execution-cancelled') {
      rendererExecutionsInFlightRef.current.get(event.executionId)?.controller.abort();
      return;
    }
    if (event.type === 'tool-approval-required') {
      setIsStreaming(true);
      const activity = event.activity || {
        approval: {
          approvalId: event.approval.approvalId,
          preview: event.approval.preview,
          status: 'pending' as const,
        },
        call: event.approval.call,
        createdAt: new Date().toISOString(),
        id: `agent-tool-${event.runId}-${event.approval.call.id}`,
        ordinal: 0,
        permissionBehavior: 'ask' as const,
        ...(event.approval.preparation ? { preparation: event.approval.preparation } : {}),
        revision: 0,
        runId: event.runId,
        sessionId: event.sessionId,
        status: 'awaiting_approval' as const,
      };
      setMessages(current => ensureToolTimelineAnchor(current, activity));
      setToolActivities(current => upsertAgentToolActivity(current, activity));
      return;
    }
    if (event.type === 'tool-approval-resolved') {
      setToolActivities((current) => {
        if (event.activity) return upsertAgentToolActivity(current, event.activity);
        return current.map(activity => activity.approval?.approvalId === event.approvalId
          ? {
              ...activity,
              approval: {
                ...activity.approval,
                decidedAt: new Date().toISOString(),
                status: event.approved ? 'approved' as const : 'denied' as const,
              },
              status: event.approved ? 'running' as const : 'failed' as const,
            }
          : activity);
      });
      return;
    }
    if (event.type === 'tool-interaction-required') {
      setIsStreaming(true);
      setToolActivities(current => upsertAgentToolActivity(current, event.activity));
      return;
    }
    if (event.type === 'tool-interaction-resolved') {
      setToolActivities(current => upsertAgentToolActivity(current, event.activity));
      return;
    }
    if (event.type === 'tool-completed') {
      const activity = event.activity || {
        call: event.call,
        createdAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        id: `agent-tool-${event.runId}-${event.call.id}`,
        ordinal: 0,
        permissionBehavior: 'allow' as const,
        revision: 0,
        result: event.result,
        runId: event.runId,
        sessionId: event.sessionId,
        status: event.result.ok ? 'completed' as const : 'failed' as const,
      };
      if (activity.pluginSource && activity.preparation?.action.kind === 'plugin.rename') {
        liveRenameCompletionsRef.current.add(`${sessionScopeKey}\u0000${activity.sessionId}\u0000${activity.id}`);
      }
      setToolActivities(current => upsertAgentToolActivity(current, activity));
      return;
    }
    if (event.type === 'completed' || event.type === 'cancelled' || event.type === 'error') {
      rendererPreparationsInFlightRef.current.forEach((preparation) => {
        if (preparation.runId === event.runId) preparation.controller.abort();
      });
      rendererExecutionsInFlightRef.current.forEach((execution) => {
        if (execution.runId === event.runId) execution.controller.abort();
      });
      setIsStreaming(false);
      if (event.run) {
        const runSnapshot = event.run;
        setRuns(current => upsertAgentRun(current, runSnapshot));
      }
      if (event.toolActivities) {
        setToolActivities(current => reconcileCanonicalAgentRunActivities(
          current,
          event.runId,
          event.toolActivities || [],
        ));
      }
      setMessages((current) => {
        if (event.messages) {
          return reconcileCanonicalAgentRunMessages(current, event.runId, event.messages);
        }
        return current;
      });
      desyncedAssistantItemIdsRef.current.clear();
      if (event.type === 'error') setError(event.run ? null : event.message);
      else if (event.type === 'cancelled') setError(null);
      onSessionChanged?.(event.sessionId);
      return;
    }
  }, [
    executeRendererRequest,
    onSessionChanged,
    prepareRendererRequest,
    repairAssistantStream,
    sessionScopeKey,
  ]);
  applyEventRef.current = applyEvent;

  React.useEffect(() => {
    const pendingEvents = pendingEventsRef.current;
    const approvalsInFlight = approvalsInFlightRef.current;
    const interactionsInFlight = interactionsInFlightRef.current;
    const desyncedAssistantItemIds = desyncedAssistantItemIdsRef.current;
    const assistantRepairTokens = assistantRepairTokensRef.current;
    const rendererPreparationsInFlight = rendererPreparationsInFlightRef.current;
    const rendererExecutionsInFlight = rendererExecutionsInFlightRef.current;
    const liveRenameCompletions = liveRenameCompletionsRef.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      preparationTokenRef.current += 1;
      acceptPendingEventsRef.current = false;
      restoringSessionIdRef.current = null;
      pendingEvents.clear();
      approvalsInFlight.clear();
      interactionsInFlight.clear();
      desyncedAssistantItemIds.clear();
      liveRenameCompletions.clear();
      assistantRepairTokens.clear();
      rendererPreparationsInFlight.forEach(preparation => preparation.controller.abort());
      rendererPreparationsInFlight.clear();
      const sessionsToStop = new Set<string>();
      rendererExecutionsInFlight.forEach((execution) => {
        if (execution.committed) {
          execution.stopAfterCommit = true;
        } else {
          execution.controller.abort();
          sessionsToStop.add(execution.sessionId);
        }
      });
      sessionsToStop.forEach(activeSessionId => {
        void stopAgentChat(activeSessionId).catch(() => undefined);
      });
    };
  }, []);

  React.useEffect(() => subscribeAgentChat((event) => {
    if (!mountedRef.current || sessionScopeKeyRef.current !== sessionScopeKey) return;
    if (event.type === 'session-title-updated') {
      if (serializeAgentOwnerScope(event.ownerScope) === ownerScopeKey && event.libraryId === Number(appContext.libraryId)) {
        onSessionTitleChanged?.();
      }
      return;
    }
    if (
      restoringSessionIdRef.current === event.sessionId
      || assistantRepairTokensRef.current.has(event.sessionId)
    ) {
      const pending = pendingEventsRef.current.get(event.sessionId) || [];
      pendingEventsRef.current.set(event.sessionId, appendBufferedAgentEvent(pending, event));
      return;
    }
    const activeSessionId = sessionIdRef.current;
    if (!activeSessionId) {
      if (!acceptPendingEventsRef.current) return;
      const pending = pendingEventsRef.current.get(event.sessionId) || [];
      pendingEventsRef.current.set(event.sessionId, appendBufferedAgentEvent(pending, event));
      return;
    }
    if (activeSessionId !== event.sessionId) return;
    applyEvent(event);
  }), [appContext.libraryId, applyEvent, onSessionTitleChanged, ownerScopeKey, sessionScopeKey]);

  React.useEffect(() => subscribeAgentFileAuthorityRequests((request) => {
    void resolveAgentFileAuthority(request).then(
      result => completeAgentFileAuthority({
        authorityId: request.authorityId,
        libraryId: request.libraryId,
        ownerScope: request.ownerScope,
        result,
        runId: request.runId,
        sessionId: request.sessionId,
        toolRunId: request.toolRunId,
        version: 1,
      }),
      error => completeAgentFileAuthority({
        authorityId: request.authorityId,
        error: error instanceof Error ? error.message.slice(0, 500) : '资料库文件授权失败',
        libraryId: request.libraryId,
        ownerScope: request.ownerScope,
        runId: request.runId,
        sessionId: request.sessionId,
        toolRunId: request.toolRunId,
        version: 1,
      }),
    ).catch(() => undefined);
  }), []);

  React.useLayoutEffect(() => {
    if (sessionScopeKeyRef.current === sessionScopeKey) return;
    sessionScopeKeyRef.current = sessionScopeKey;
    preparationTokenRef.current += 1;
    acceptPendingEventsRef.current = false;
    restoringSessionIdRef.current = null;
    pendingEventsRef.current.clear();
    assistantRepairTokensRef.current.clear();
    liveRenameCompletionsRef.current.clear();
    rendererPreparationsInFlightRef.current.forEach(preparation => preparation.controller.abort());
    rendererPreparationsInFlightRef.current.clear();
    const sessionsToStop = new Set<string>();
    rendererExecutionsInFlightRef.current.forEach((execution) => {
      if (execution.committed) {
        execution.stopAfterCommit = true;
      } else {
        execution.controller.abort();
        sessionsToStop.add(execution.sessionId);
      }
    });
    sessionsToStop.forEach(activeSessionId => {
      void stopAgentChat(activeSessionId).catch(() => undefined);
    });
    desyncedAssistantItemIdsRef.current.clear();
    sessionIdRef.current = null;
    optimisticMessageIdRef.current = null;
    setSessionId(null);
    setSessionInfo(null);
    setMessages([]);
    setDraft('');
    setError(null);
    setWarning(null);
    setRuns([]);
    setToolActivities([]);
    setApprovalBusyIds(new Set());
    setInteractionBusyIds(new Set());
    setReceiptBusyIds(new Set());
    receiptRequestsRef.current.clear();
    approvalsInFlightRef.current.clear();
    interactionsInFlightRef.current.clear();
    setIsStreaming(false);
    setPreparing(false);
  }, [sessionScopeKey, setPreparing, setDraft]);

  const flushPendingEvents = React.useCallback((nextSessionId: string) => {
    const pending = pendingEventsRef.current.get(nextSessionId) || [];
    pendingEventsRef.current.delete(nextSessionId);
    pending.forEach(applyEvent);
  }, [applyEvent]);

  const restore = React.useCallback(async (nextSessionId: string) => {
    const libraryId = Number(appContext.libraryId);
    if (
      !ownerScope
      || !ownerScopeKey
      || !Number.isFinite(libraryId)
      || libraryId <= 0
      || isPreparingRef.current
    ) return false;
    const restoreScopeKey = sessionScopeKey;
    clearFailedDrafts();
    if (sessionIdRef.current && sessionIdRef.current !== nextSessionId) clearAttachments();
    const preparationToken = preparationTokenRef.current + 1;
    preparationTokenRef.current = preparationToken;
    assistantRepairTokensRef.current.clear();
    liveRenameCompletionsRef.current.clear();
    restoringSessionIdRef.current = nextSessionId;
    pendingEventsRef.current.clear();
    setPreparing(true);
    setError(null);
    setWarning(null);
    try {
      const snapshot = await getAgentSession(ownerScope, libraryId, nextSessionId);
      if (
        preparationTokenRef.current !== preparationToken
        || sessionScopeKeyRef.current !== restoreScopeKey
        || snapshot.libraryId !== libraryId
      ) return false;
      sessionIdRef.current = snapshot.id;
      setSessionId(snapshot.id);
      setSessionInfo(pickAgentSessionSummary(snapshot));
      setMessages(snapshot.messages);
      setRuns(snapshot.runs);
      setToolActivities(snapshot.toolActivities);
      approvalsInFlightRef.current.clear();
      interactionsInFlightRef.current.clear();
      setApprovalBusyIds(new Set());
      setInteractionBusyIds(new Set());
      setReceiptBusyIds(new Set());
      receiptRequestsRef.current.clear();
      setDraft('');
      desyncedAssistantItemIdsRef.current.clear();
      const running = snapshot.lastRunStatus === 'running'
        || snapshot.lastRunStatus === 'preparing'
        || snapshot.lastRunStatus === 'awaiting_approval'
        || snapshot.lastRunStatus === 'awaiting_interaction';
      setIsStreaming(running);
      if (snapshot.lastRunStatus === 'interrupted') {
        setWarning('上一轮在应用退出时中断，可以继续对话或重新发送请求');
      }
      restoringSessionIdRef.current = null;
      flushPendingEvents(snapshot.id);
      return true;
    } catch (restoreError) {
      if (preparationTokenRef.current === preparationToken) {
        setError(restoreError instanceof Error ? restoreError.message : 'Agent 会话恢复失败');
      }
      return false;
    } finally {
      if (preparationTokenRef.current === preparationToken) {
        if (restoringSessionIdRef.current === nextSessionId) {
          restoringSessionIdRef.current = null;
          pendingEventsRef.current.delete(nextSessionId);
        }
        setPreparing(false);
      }
    }
  }, [
    appContext.libraryId,
    clearAttachments,
    clearFailedDrafts,
    flushPendingEvents,
    ownerScope,
    ownerScopeKey,
    sessionScopeKey,
    setPreparing,
    setDraft,
  ]);

  const submit = React.useCallback(async (value = draft, resumeRunId?: string) => {
    const userPrompt = String(value || '').trim();
    const currentAttachments = attachments.getEntries();
    if (resumeRunId && (getResumableAgentRun(runs)?.id !== resumeRunId || draft.trim() || currentAttachments.length)) return;
    if ((!resumeRunId && !userPrompt && !currentAttachments.length) || currentAttachments.some(item => !item.attachment || item.error) || isStreaming || isPreparingRef.current) return;
    if (!profileId || !model) {
      setError('请先在 AI 服务配置中启用配置并选择模型');
      return;
    }
    if (!ownerScope || !ownerScopeKey) {
      setError('当前账号身份不完整，无法使用 Agent 会话');
      return;
    }

    const optimisticId = resumeRunId ? null : createMessageId('agent-user');
    const submittedAttachments = resumeRunId ? [] : attachments.take();
    const optimisticSessionId = sessionIdRef.current || '';
    const userMessage: AgentMessage = {
      ...(submittedAttachments.length ? { attachments: submittedAttachments.map(item => item.attachment!) } : {}),
      content: userPrompt,
      createdAt: new Date().toISOString(),
      id: optimisticId || '',
      role: 'user',
      sessionId: optimisticSessionId,
    };
    optimisticMessageIdRef.current = optimisticId;
    if (optimisticId) setMessages(current => [...current, userMessage]);
    setDraft('');
    setError(null);
    setWarning(null);
    desyncedAssistantItemIdsRef.current.clear();
    const preparationToken = preparationTokenRef.current + 1;
    preparationTokenRef.current = preparationToken;
    const submissionScopeKey = sessionScopeKey;
    const startsNewSession = !sessionIdRef.current;
    acceptPendingEventsRef.current = startsNewSession;
    setPreparing(true);

    try {
      let perception;
      try {
        perception = await readAgentPerception(appContext);
      } catch {
        if (
          mountedRef.current
          && preparationTokenRef.current === preparationToken
          && sessionScopeKeyRef.current === submissionScopeKey
        ) {
          setWarning('当前文件上下文读取失败，本次仍可继续对话');
        }
      }
      if (
        !mountedRef.current
        || preparationTokenRef.current !== preparationToken
        || sessionScopeKeyRef.current !== submissionScopeKey
      ) return;
      const result = await startAgentChat({
        ...(!sessionIdRef.current ? { groupId: groupId || null, permissionMode: permissionMode || 'ask' } : {}),
        ...(resumeRunId ? { resumeRunId } : {}),
        ...(submittedAttachments.length ? { attachmentIds: submittedAttachments.map(item => item.attachment!.id) } : {}),
        appContext,
        model,
        ownerScope,
        perception,
        profileId,
        reasoningEffort,
        ...(typeof fastMode === 'boolean' ? { fastMode } : {}),
        sessionId: sessionIdRef.current || undefined,
        userPrompt,
      });
      if (
        !mountedRef.current
        || preparationTokenRef.current !== preparationToken
        || sessionScopeKeyRef.current !== submissionScopeKey
      ) {
        void stopAgentChat(result.sessionId).catch(() => undefined);
        return;
      }
      sessionIdRef.current = result.sessionId;
      setSessionId(result.sessionId);
      if (result.session) setSessionInfo(result.session);
      setMessages(current => current.map(message => (
        message.id === optimisticId
          ? { ...message, runId: result.runId, sessionId: result.sessionId }
          : message
      )));
      flushPendingEvents(result.sessionId);
      if (optimisticMessageIdRef.current === optimisticId) {
        optimisticMessageIdRef.current = null;
      }
      acceptPendingEventsRef.current = false;
      onSessionChanged?.(result.sessionId);
    } catch (submitError) {
      if (preparationTokenRef.current === preparationToken) {
        if (optimisticMessageIdRef.current === optimisticId) {
          optimisticMessageIdRef.current = null;
        }
        setMessages(current => current.filter(message => message.id !== optimisticId));
        if (!resumeRunId) recoverFailedDraft({ prompt: userPrompt, attachments: submittedAttachments });
        setError(submitError instanceof Error ? submitError.message : 'Agent 请求失败');
        setIsStreaming(false);
      }
    } finally {
      if (preparationTokenRef.current === preparationToken) {
        acceptPendingEventsRef.current = false;
        setPreparing(false);
      }
    }
  }, [
    appContext,
    attachments,
    draft,
    groupId,
    permissionMode,
    flushPendingEvents,
    isStreaming,
    model,
    onSessionChanged,
    ownerScope,
    ownerScopeKey,
    profileId,
    reasoningEffort,
    fastMode,
    recoverFailedDraft,
    runs,
    sessionScopeKey,
    setPreparing,
    setDraft,
  ]);

  const resumableRunId = getResumableAgentRun(runs)?.id;
  const continueTask = React.useCallback(async () => {
    if (resumableRunId) await submit('', resumableRunId);
  }, [resumableRunId, submit]);

  const stop = React.useCallback(async () => {
    const currentSessionId = sessionIdRef.current;
    if (!currentSessionId || !isStreaming) return;
    let deferStopUntilCommitReceipt = false;
    rendererPreparationsInFlightRef.current.forEach((preparation) => {
      if (preparation.sessionId === currentSessionId) preparation.controller.abort();
    });
    rendererExecutionsInFlightRef.current.forEach((execution) => {
      if (execution.sessionId !== currentSessionId) return;
      if (execution.committed) {
        execution.stopAfterCommit = true;
        deferStopUntilCommitReceipt = true;
      } else {
        execution.controller.abort();
      }
    });
    if (deferStopUntilCommitReceipt) return;
    try {
      await stopAgentChat(currentSessionId);
    } catch (stopError) {
      if (mountedRef.current && sessionIdRef.current === currentSessionId) {
        setError(stopError instanceof Error ? stopError.message : '停止 Agent 失败');
      }
    }
  }, [isStreaming]);

  const resolveApproval = React.useCallback(async (
    approval: AgentToolApprovalSnapshot,
    approved: boolean,
    preparedAction?: AgentPreparedActionPublic,
  ) => {
    const libraryId = Number(appContext.libraryId);
    if (
      approvalsInFlightRef.current.has(approval.approvalId)
      || !ownerScope
      || !Number.isFinite(libraryId)
      || libraryId <= 0
    ) return;

    approvalsInFlightRef.current.add(approval.approvalId);
    setApprovalBusyIds(current => new Set(current).add(approval.approvalId));
    setError(null);
    try {
      const decision = await resolveAgentToolApproval({
        approvalId: approval.approvalId,
        approved,
        libraryId,
        ownerScope,
        ...(approval.preparation
          ? {
              preparedAction: preparedAction || approval.preparation.action,
              preparedActionId: approval.preparation.preparedActionId,
            }
          : {}),
        runId: approval.runId,
        sessionId: approval.sessionId,
      });
      if (decision.approved && decision.execution) {
        if (
          !mountedRef.current
          || sessionScopeKeyRef.current !== sessionScopeKey
        ) {
          await stopAgentChat(decision.execution.sessionId).catch(() => false);
          return;
        }
        await executeRendererRequest(decision.execution);
      }
    } catch (approvalError) {
      if (mountedRef.current) {
        setError(approvalError instanceof Error ? approvalError.message : 'Agent 操作确认失败');
      }
    } finally {
      approvalsInFlightRef.current.delete(approval.approvalId);
      if (mountedRef.current) {
        setApprovalBusyIds((current) => {
          const next = new Set(current);
          next.delete(approval.approvalId);
          return next;
        });
      }
    }
  }, [appContext.libraryId, executeRendererRequest, ownerScope, sessionScopeKey]);

  const submitInteraction = React.useCallback(async (
    activity: AgentToolActivitySnapshot,
    response: AgentInteractionResponse,
  ) => {
    const interactionId = activity.interaction?.interactionId;
    const libraryId = Number(appContext.libraryId);
    if (
      !interactionId
      || activity.interaction?.status !== 'pending'
      || interactionsInFlightRef.current.has(interactionId)
      || !ownerScope
      || !Number.isFinite(libraryId)
      || libraryId <= 0
    ) return;

    interactionsInFlightRef.current.add(interactionId);
    setInteractionBusyIds(current => new Set(current).add(interactionId));
    setError(null);
    try {
      const result = await submitAgentInteraction({
        interactionId,
        libraryId,
        ownerScope,
        response,
        runId: activity.runId,
        sessionId: activity.sessionId,
      });
      if (mountedRef.current && sessionScopeKeyRef.current === sessionScopeKey) {
        setToolActivities(current => upsertAgentToolActivity(current, result.activity));
      }
    } catch (interactionError) {
      if (mountedRef.current && sessionScopeKeyRef.current === sessionScopeKey) {
        setError(interactionError instanceof Error
          ? interactionError.message
          : 'Agent 交互回答提交失败');
      }
    } finally {
      interactionsInFlightRef.current.delete(interactionId);
      if (mountedRef.current && sessionScopeKeyRef.current === sessionScopeKey) {
        setInteractionBusyIds((current) => {
          const next = new Set(current);
          next.delete(interactionId);
          return next;
        });
      }
    }
  }, [appContext.libraryId, ownerScope, sessionScopeKey]);

  const reset = React.useCallback(() => {
    if (isStreaming) return;
    preparationTokenRef.current += 1;
    acceptPendingEventsRef.current = false;
    pendingEventsRef.current.clear();
    rendererPreparationsInFlightRef.current.forEach(preparation => preparation.controller.abort());
    rendererPreparationsInFlightRef.current.clear();
    rendererExecutionsInFlightRef.current.forEach(execution => execution.controller.abort());
    rendererExecutionsInFlightRef.current.clear();
    restoringSessionIdRef.current = null;
    assistantRepairTokensRef.current.clear();
    liveRenameCompletionsRef.current.clear();
    desyncedAssistantItemIdsRef.current.clear();
    sessionIdRef.current = null;
    optimisticMessageIdRef.current = null;
    setSessionId(null);
    setSessionInfo(null);
    setMessages([]);
    setDraft('');
    clearAttachments();
    clearFailedDrafts();
    setError(null);
    setWarning(null);
    setRuns([]);
    setToolActivities([]);
    setApprovalBusyIds(new Set());
    setInteractionBusyIds(new Set());
    setReceiptBusyIds(new Set());
    receiptRequestsRef.current.clear();
    approvalsInFlightRef.current.clear();
    interactionsInFlightRef.current.clear();
    setPreparing(false);
  }, [clearAttachments, clearFailedDrafts, isStreaming, setPreparing, setDraft]);

  const reconcileOperation = React.useCallback(async (activity: AgentToolActivitySnapshot) => {
    const libraryId = Number(appContext.libraryId);
    if (!ownerScope || !Number.isSafeInteger(libraryId) || libraryId <= 0 || activity.sessionId !== sessionIdRef.current) return;
    const requestScope = sessionScopeKey;
    const key = `${requestScope}\u0000${activity.sessionId}\u0000${activity.id}`;
    if (receiptRequestsRef.current.has(key)) return;
    receiptRequestsRef.current.add(key);
    setReceiptBusyIds(current => new Set(current).add(activity.id)); setError(null);
    try {
      const updated = await reconcileAgentPluginOperation({ ownerScope, libraryId, sessionId: activity.sessionId,
        toolRunId: activity.id, expectedRevision: activity.revision });
      if (!mountedRef.current || sessionScopeKeyRef.current !== requestScope || sessionIdRef.current !== activity.sessionId) return;
      if (updated.id !== activity.id || updated.sessionId !== activity.sessionId || updated.revision < activity.revision) throw new Error('回执查询响应身份不匹配');
      // This is a historical receipt update, never a fresh rename event or a resumed Run.
      setToolActivities(current => upsertAgentToolActivity(current, updated));
    } catch (failure) {
      if (mountedRef.current && sessionScopeKeyRef.current === requestScope && sessionIdRef.current === activity.sessionId) {
        setError(failure instanceof Error ? failure.message : '回执查询失败，请稍后重试');
      }
    } finally {
      receiptRequestsRef.current.delete(key);
      if (mountedRef.current && sessionScopeKeyRef.current === requestScope && sessionIdRef.current === activity.sessionId) {
        setReceiptBusyIds(current => { const next = new Set(current); next.delete(activity.id); return next; });
      }
    }
  }, [appContext.libraryId, ownerScope, sessionScopeKey]);

  const safeMessages = React.useMemo(() => messages.filter(isAgentMessage), [messages]);
  return {
    sessionInfo: sessionInfo?.id === sessionId ? sessionInfo : null,
    updateSessionInfo: (value: AgentSessionSummary) => {
      if (value.id === sessionIdRef.current && value.libraryId === Number(appContext.libraryId)) setSessionInfo(pickAgentSessionSummary(value));
    },
    attachments,
    compareAndSetComputerDraft,
    draft,
    error,
    isBusy: isPreparing || isStreaming,
    isPreparing,
    isStreaming,
    messages: safeMessages,
    runs,
    toolActivities,
    approvalBusyIds,
    interactionBusyIds,
    receiptBusyIds,
    reconcileOperation,
    readComputerDraft,
    reset,
    continueTask,
    resumableRunId,
    resolveApproval,
    submitInteraction,
    restore,
    sessionId,
    setDraft,
    stop,
    submit,
    warning,
  };
}
