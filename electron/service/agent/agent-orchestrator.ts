import { getAgentFileChangeStore } from './agent-file-change-runtime';
import type { AgentFileChangeStore } from './agent-file-change-store';
import {
  prepareAgentPluginRename,
  executeAgentPluginRename,
  prepareAgentPluginFileOutput,
  executeAgentPluginFileOutput,
  getAgentPluginToolRegistrations,
  executeAgentPluginTool,
} from './agent-plugin-service';
import { reconcileAgentPluginOperation } from './agent-plugin-receipts';
import crypto from 'node:crypto';
import { attachmentManifest } from '../../../src/shared/agent/agent-attachments';
import { getAgentAttachmentStore } from './agent-attachment-runtime';
import { keepAgentOwnerRendering, releaseAgentComputerRun } from './computer/agent-computer-service-runtime';
import { readAgentLibraryText } from './agent-library-text-reader';
import type { WebContents } from 'electron';
import type {
  AgentChatRequest,
  AgentChatStartResult,
  AgentPluginOperationReconcileRequest,
  AgentSessionSnapshot,
  AgentToolAccessCheck,
} from '@/shared/agent/agent.types';
import { aiServiceRunSessionRegistry } from '../aiServiceRunSession';
import { getAIServiceRuntimeProfile } from '../aiServiceStore';
import { sessionTitleFromPrompt } from './agent-session-title';
import { createAgentLibraryAccessGuard } from './agent-library-access';
import { pickAgentSessionSummary, type AgentLibraryAccessSnapshot } from '../../../src/shared/agent/agent-session-management';
import { createAgentContextManager } from './agent-context-manager';
import { assertAgentCurrentRunFitsContext } from './agent-context-projection';
import { agentFileAuthorityBroker } from './agent-file-authority-broker';
import { normalizeAgentLibraryReadResult } from '../../../src/shared/agent/agent-library-query';
import { agentModelCatalog } from './agent-model-catalog';
import type { AgentSessionStore } from './agent-session-store';
import { getAgentPersistenceRuntime } from './agent-persistence-runtime';
import { createAgentToolBroker } from './agent-tool-broker';
import { createAgentToolPrepareBroker } from './agent-tool-prepare-broker';
import { agentToolRegistry } from './agent-tool-registry';
import { createAgentRunCapabilitySnapshot } from './agent-run-capability-snapshot';
import { createBuiltInAgentCapabilitySnapshot } from './capabilities/agent-capability-runtime';
import { ensureBuiltInAgentCapabilities } from './skills/agent-skill-runtime';
import { getBuiltInAgentTools } from './tools/built-in-tools';
import { getAgentShellProviderSnapshotForRun } from './shell/agent-shell-service-runtime';
import { createAgentApprovals } from './orchestration/approvals';
import type { AgentOrchestratorOptions } from './orchestration/contracts';
import { emit } from './orchestration/events';
import { createAgentInteractions } from './orchestration/interactions';
import { createAgentMediaArtifacts } from './orchestration/media-artifacts';
import { createMemoryOperations } from './orchestration/memory-operations';
import { normalizePerception } from './orchestration/perception';
import { isAbortError, normalizeAgentErrorMessage, now, throwIfAborted } from './orchestration/run-helpers';
import { createAgentRunLifecycle } from './orchestration/run-lifecycle';
import { createSessionOperations } from './orchestration/session-operations';
import { createShellHistory } from './orchestration/shell-history';
import { captureToolAccess, registerRunAccess } from './orchestration/start-access';
import { createRunModelResolver, estimateStartTokens, restrictRunCapabilities } from './orchestration/start-preflight';
import { MAX_AGENT_SESSION_ID_CHARACTERS, normalizeStartRequest, resumeRequest, selectSessionPolicy } from './orchestration/start-request';
import { createToolCalls, createToolCompletions } from './orchestration/tool-calls';
import { createToolDispatch } from './orchestration/tool-dispatch';
import { createToolFiles } from './orchestration/tool-files';
import { createToolPlugins } from './orchestration/tool-plugins';
import { createToolPreparation } from './orchestration/tool-preparation';
import { createToolResources } from './orchestration/tool-resources';
import { createAgentRun } from './orchestration/run';

export { updatePerceptionAfterLibraryMutation } from './orchestration/perception';

getBuiltInAgentTools().forEach((tool) => {
  if (!agentToolRegistry.get(tool.name)) agentToolRegistry.register(tool);
});
ensureBuiltInAgentCapabilities();

export function createAgentOrchestrator(options: AgentOrchestratorOptions = {}) {
  const resolveRuntimeProfile = options.getRuntimeProfile || getAIServiceRuntimeProfile;
  const { resolveMemoryStore, retrieveMemories, listMemories, updateMemory, deleteMemory } = createMemoryOperations({
    getMemoryStore: options.getMemoryStore,
    retrieveMemories: options.retrieveMemories,
    hasCustomSessionStore: Boolean(options.getSessionStore),
  });
  const resolveSessionStore = options.getSessionStore
    || (async () => (await getAgentPersistenceRuntime()).sessionStore);
  const resolveFileChangeStore = options.getFileChangeStore || (options.getSessionStore
    ? async (): Promise<AgentFileChangeStore> => { throw new Error('当前运行时未配置文件改动记录'); }
    : getAgentFileChangeStore);
  const runSessionRegistry = options.runSessionRegistry || aiServiceRunSessionRegistry;
  const resolveCapabilitySnapshot = options.resolveCapabilitySnapshot
    || createBuiltInAgentCapabilitySnapshot;
  const resolveModel = createRunModelResolver(options.contextBudget, options.resolveContextBudget);
  const contextManager = options.contextManager || createAgentContextManager({
    budget: options.contextBudget,
  });
  const toolBroker = options.toolBroker || createAgentToolBroker({ normalizePerception });
  const toolPrepareBroker = options.toolPrepareBroker || createAgentToolPrepareBroker();
  const readShellLogPage = createShellHistory(resolveSessionStore, options.readShellLogPage);
  let shuttingDown = false;

  const runs = createAgentRunLifecycle(options.keepOwnerRendering);
  const { getActiveRun, stop } = runs;
  const sessions = createSessionOperations({
    resolveSessionStore, resolveFileChangeStore, runs,
    generateTitle: options.generateSessionTitle, isShuttingDown: () => shuttingDown,
  });
  const {
    listSessions, getSession, renameSession, deleteSession, scheduleSessionTitle,
    listGroups, saveGroup, deleteGroup, organizeSession, archiveSession,
  } = sessions;
  const { waitForApproval, requestDirectoryApproval, resolveToolApproval } =
    createAgentApprovals(options.approvalTimeoutMs, toolBroker, getActiveRun);
  const { waitForInteraction, submitInteraction, interactionTimeoutMs } = createAgentInteractions(options.interactionTimeoutMs);
  const media = createAgentMediaArtifacts({
    inspectMediaSource: options.inspectMediaSource,
    extractMediaAudio: options.extractMediaAudio,
    mediaArtifactStore: options.mediaArtifactStore,
    mediaArtifactUploadManager: options.mediaArtifactUploadManager,
    saveMediaArtifactAs: options.saveMediaArtifactAs,
  }, toolBroker, getActiveRun);
  const { extractMediaAudio, inspectMedia, releaseMediaArtifact, saveMediaArtifact, uploadMediaArtifact } = media;
  const { prepareFileChange, listFileChanges, readFileDiff, bind: bindFiles } =
    createToolFiles(toolBroker, resolveSessionStore, resolveFileChangeStore);
  const { completeToolExecution, completeToolPreparation, markToolExecutionCommitted, reportToolExecutionProgress } =
    createToolCompletions(toolBroker, toolPrepareBroker, media);
  const toolCalls = createToolCalls({
    getActiveRun, interactionTimeoutMs, waitForInteraction, bindFiles,
    prepare: createToolPreparation(toolPrepareBroker),
    dispatch: createToolDispatch(toolBroker, waitForApproval, options.releasePluginOutputs),
    bindPlugins: createToolPlugins({
      preparePluginRename: options.preparePluginRename, executePluginRename: options.executePluginRename,
      preparePluginFileOutput: options.preparePluginFileOutput, executePluginFileOutput: options.executePluginFileOutput,
      executePluginTool: options.executePluginTool,
    }, getActiveRun, resolveRuntimeProfile),
    bindResources: createToolResources({
      readLibraryText: options.readLibraryText, readLibraryMetadata: options.readLibraryMetadata,
    }, getActiveRun, resolveSessionStore, resolveMemoryStore),
  });
  const run = createAgentRun({
    contextManager, lifecycle: runs, scheduleSessionTitle, runSessionRegistry, media, toolCalls,
    releasePluginOutputs: options.releasePluginOutputs,
    hasMetadataReader: Boolean(options.readLibraryMetadata),
  });

  async function start(sender: WebContents, input: AgentChatRequest): Promise<AgentChatStartResult> {
    if (shuttingDown) throw new Error('Agent 正在退出，暂时不能开始新任务');
    const normalized = normalizeStartRequest(input);
    const {
      resumeRunId, profileId, model, requestedReasoningEffort, requestedFastMode, ownerScope, context, libraryId,
    } = normalized;
    let { userPrompt, perception } = normalized;
    const attachmentBindings = input.attachmentIds?.length ? options.attachmentBindings || getAgentAttachmentStore() : undefined;
    let attachments = attachmentBindings
      ? await attachmentBindings.resolve({ ownerScope, libraryId }, input.attachmentIds!) : [];
    const requestedSessionId = String(input?.sessionId || '').trim();
    if (requestedSessionId.length > MAX_AGENT_SESSION_ID_CHARACTERS) {
      throw new Error('Agent 会话 ID 过长');
    }
    const reservation = runs.reserve(requestedSessionId, resumeRunId, sender.id);
    const { controller, runId } = reservation;
    let runSessionStarted = false;
    let createdSession = false;
    let runCreated = false;
    let runCreationAttempted = false;
    let addedAttachmentBindings: string[] = [];
    let store: AgentSessionStore | null = null;
    let session: AgentSessionSnapshot | null = null;
    try {
      if (reservation.previous) await reservation.previous;
      throwIfAborted(controller.signal);
      store = await resolveSessionStore();
      session = requestedSessionId ? await store.getSession(requestedSessionId, ownerScope, libraryId) : null;
      throwIfAborted(controller.signal);
      if (requestedSessionId && !session) throw new Error('Agent 会话不存在或不属于当前资料库');
      let continuationInstruction = '';
      if (resumeRunId) {
        ({ userPrompt, attachments, continuationInstruction } = resumeRequest(session, resumeRunId));
      }

      const { selectedGroupId, permissionMode } = selectSessionPolicy(session, input);
      if (selectedGroupId) reservation.reserveGroup(ownerScope, libraryId, selectedGroupId);
      const selectedGroup = selectedGroupId ? await store.getGroup(ownerScope, libraryId, selectedGroupId) : null;
      if (selectedGroupId && !selectedGroup) throw new Error('会话组不存在或不属于当前资料库');
      const libraryAccess: AgentLibraryAccessSnapshot = { version: 1, mode: permissionMode,
        groupId: selectedGroupId, policyRevision: selectedGroup?.policyRevision || 0,
        directories: selectedGroup?.directories || [], access: selectedGroup?.access || 'read' };
      const { combinedToolSnapshot, resolveComputerTextAuditSource, sources } = captureToolAccess(options.getPluginTools);
      const accessGuard = createAgentLibraryAccessGuard({ ...sources, policy: libraryAccess, context, signal: controller.signal,
        read: async (query, signal) => {
          if (!options.readLibraryMetadata) throw new Error('当前运行时无法验证资料库目录授权');
          return normalizeAgentLibraryReadResult(await options.readLibraryMetadata({ sender, libraryId, ownerScope,
            sessionId: session?.id || `preflight:${runId}`, runId, toolRunId: `scope-check:${runId}`, signal,
            internalScopeLookup: true, operation: { operation: 'query-library-metadata', query } }), libraryId);
        },
        approve: request => {
          if (!session || !runCreated) throw new Error('运行尚未开始，不能申请临时访问');
          return requestDirectoryApproval(sender, store!, session.id, runId, context, ownerScope, controller.signal, request);
        },
        assertCurrent: async () => {
          controller.signal.throwIfAborted();
          if (libraryAccess.mode !== 'group' || !selectedGroupId) return;
          const current = await store!.getGroup(ownerScope, libraryId, selectedGroupId);
          if (!current || current.policyRevision !== libraryAccess.policyRevision) throw new Error('会话组授权已变化，请重新开始任务');
        },
      });
      if (accessGuard && permissionMode !== 'full-access') {
        perception = await accessGuard.initialPerception(perception);
        context.currentDirectory = perception?.currentDirectory
          ? { id: perception.currentDirectory.id, name: perception.currentDirectory.name }
          : context.currentDirectory ? { id: context.currentDirectory.id, name: '当前目录' } : undefined;
      }

      const runtimeConnection = { ...resolveRuntimeProfile(profileId) };
      const metadata = options.getModelMetadata ? await options.getModelMetadata(runtimeConnection, model)
        : options.resolveContextBudget ? undefined : await agentModelCatalog.get(runtimeConnection, model);
      const { modelRuntime, reasoningEffort } = resolveModel(
        runtimeConnection, metadata, { model, requestedFastMode, requestedReasoningEffort }, attachments,
      );
      const { contextBudget, modelAdapter, frozenServiceTier } = modelRuntime;
      const { toolSnapshot, skillSnapshot, capabilityIds } = restrictRunCapabilities(combinedToolSnapshot, modelAdapter);
      const environmentCapabilitySnapshot = await resolveCapabilitySnapshot({
        capabilityIds,
        libraryId,
        ownerScope,
        signal: controller.signal,
      });
      throwIfAborted(controller.signal);
      const shellProviderSnapshot = getAgentShellProviderSnapshotForRun();
      const capabilitySnapshot = createAgentRunCapabilitySnapshot({
        libraryAccess,
        modelAdapterIdentity: modelAdapter.identity,
        capabilitySnapshot: environmentCapabilitySnapshot,
        shellPermissionMode: options.getPermissionMode ? options.getPermissionMode() : permissionMode === 'full-access' ? 'full-access' : 'ask',
        ...(shellProviderSnapshot ? { shellProviderSnapshot } : {}),
        skillSnapshot,
        toolSnapshot,
      });
      const recalledMemories = await retrieveMemories({
        libraryId,
        ownerScope,
        query: userPrompt,
      }).catch(() => []);
      const preflightTokens = estimateStartTokens(context, perception, modelAdapter, capabilitySnapshot, continuationInstruction);
      assertAgentCurrentRunFitsContext(
        [{ content: userPrompt + attachmentManifest(attachments), role: 'user', ...(attachments.length ? { attachments } : {}) }],
        preflightTokens,
        contextBudget,
      );

      runSessionRegistry.begin({
        connection: runtimeConnection,
        ownerWebContentsId: sender.id,
        profileId,
      }, runId);
      runSessionStarted = true;
      const startedAt = now();
      if (!session) {
        session = await store.createSession({
          groupId: selectedGroupId,
          permissionMode,
          appContext: context,
          id: crypto.randomUUID(),
          now: startedAt,
          ownerScope,
          title: sessionTitleFromPrompt(userPrompt),
        });
        createdSession = true;
      } else {
        await store.updateSessionContext(session.id, ownerScope, libraryId, context, startedAt);
      }
      throwIfAborted(controller.signal);

      if (attachments.length && !resumeRunId) addedAttachmentBindings = await attachmentBindings!.bind({ ownerScope, libraryId }, attachments.map(item => item.id), session.id);
      throwIfAborted(controller.signal);
      runCreationAttempted = true;
      const createdRun = await store.createRun({
        libraryAccess,
        ...(resumeRunId ? { resumesRunId: resumeRunId } : {}),
        ...(attachments.length ? { attachments } : {}),
        capabilityIdentity: capabilitySnapshot.identity,
        id: runId,
        model,
        now: startedAt,
        profileId,
        reasoningEffort,
        requestedReasoningEffort,
        ...(requestedFastMode !== undefined ? { requestedFastMode, fastMode: frozenServiceTier === 'priority' || frozenServiceTier === 'fast' } : {}),
        sessionId: session.id,
        skillCatalogRevision: capabilitySnapshot.skillRevision,
        toolCatalogRevision: capabilitySnapshot.toolRevision,
        userPrompt,
      });
      runCreated = true;
      throwIfAborted(controller.signal);
      session = await store.getSession(session.id, ownerScope, libraryId);
      if (!session) throw new Error('Agent 会话初始化失败');
      throwIfAborted(controller.signal);

      const runtime = reservation.activate(session.id, accessGuard);
      if (accessGuard) runtime.releaseAccess = registerRunAccess(accessGuard, sender, ownerScope, libraryId, session.id, runId);
      emit(sender, {
        run: createdRun,
        runId,
        sessionId: session.id,
        type: 'started',
      });
      runtime.task = run(sender, store, session, runtime, {
        appContext: context,
        model,
        ownerScope,
        perception,
        profileId,
        reasoningEffort,
        sessionId: session.id,
        userPrompt,
      }, modelRuntime, recalledMemories, capabilitySnapshot, resolveComputerTextAuditSource, continuationInstruction);
      return { runId, sessionId: session.id, session: pickAgentSessionSummary(session) };
    } catch (error) {
      let confirmedUncreated = !runCreated && !runCreationAttempted;
      if (session && store && !runCreated && runCreationAttempted) {
        try {
          const persisted = await store.getSession(session.id, ownerScope, libraryId);
          runCreated = Boolean(persisted?.runs.some(item => item.id === runId));
          confirmedUncreated = !runCreated;
        } catch { /* Keep bindings when the database cannot confirm the commit outcome. */ }
      }
      try {
        if (session && store) {
          if (confirmedUncreated) {
            if (addedAttachmentBindings.length) await attachmentBindings!.rollbackBinding({ ownerScope, libraryId }, addedAttachmentBindings, session.id);
            if (createdSession) await store.deleteSession(session.id, ownerScope, libraryId).catch(() => undefined);
          } else if (runCreated) {
            const cancelled = isAbortError(error, controller.signal);
            const finishedAt = now();
            await store.updateRun(runId, {
              currentStep: cancelled ? '已取消' : '启动失败',
              finishedAt,
              status: cancelled ? 'cancelled' : 'failed',
              ...(cancelled ? {} : { error: normalizeAgentErrorMessage(error, 'Agent 启动失败') }),
              updatedAt: finishedAt,
            }).catch(() => undefined);
          }
        }
      } finally {
        if (session) reservation.rollback(session.id);
        releaseAgentComputerRun(runId);
        if (runSessionStarted) runSessionRegistry.end(runId, sender.id);
      }
      throw error;
    } finally {
      reservation.release();
    }
  }

  function releaseOwner(ownerWebContentsId: number): void {
    sessions.releaseTitles(ownerWebContentsId);
    runs.releaseOwner(ownerWebContentsId);
    toolBroker.releaseOwner(ownerWebContentsId);
    toolPrepareBroker.releaseOwner(ownerWebContentsId);
    media.releaseOwner(ownerWebContentsId);
  }

  async function shutdown(timeoutMs = 6_000): Promise<boolean> {
    shuttingDown = true;
    const owners = new Set<number>();
    runs.collectOwners(owners);
    sessions.collectTitleOwners(owners);
    media.collectSaveOwners(owners);
    owners.forEach(releaseOwner);

    const deadline = Date.now() + Math.max(0, timeoutMs);
    while (runs.hasWork() || media.hasActiveSaves() || sessions.hasPendingTitles()) {
      if (Date.now() >= deadline) return false;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return true;
  }

  return {
    completeToolPreparation,
    prepareFileChange,
    listFileChanges,
    readFileDiff,
    reconcilePluginOperation: async (sender: WebContents, request: AgentPluginOperationReconcileRequest) =>
      reconcileAgentPluginOperation(await resolveSessionStore(), sender, request),
    completeToolExecution,
    deleteMemory,
    deleteSession,
    extractMediaAudio,
    getSession,
    inspectMedia,
    listMemories,
    listSessions,
    markToolExecutionCommitted,
    releaseMediaArtifact,
    releaseOwner,
    readShellLogPage,
    renameSession,
    verifyToolAccess: (ownerWebContentsId: number, input: AgentToolAccessCheck) => toolBroker.verifyRendererAccess(ownerWebContentsId, input),
    listGroups,
    saveGroup,
    deleteGroup,
    organizeSession,
    archiveSession,
    reportToolExecutionProgress,
    resolveToolApproval,
    saveMediaArtifact,
    shutdown,
    submitInteraction,
    uploadMediaArtifact,
    start,
    stop,
    updateMemory,
  };
}

export const agentOrchestrator = createAgentOrchestrator({
  getFileChangeStore: getAgentFileChangeStore,
  keepOwnerRendering: keepAgentOwnerRendering,
  preparePluginFileOutput: prepareAgentPluginFileOutput,
  executePluginFileOutput: executeAgentPluginFileOutput,
  getPluginTools: getAgentPluginToolRegistrations,
  preparePluginRename: prepareAgentPluginRename,
  executePluginRename: executeAgentPluginRename,
  executePluginTool: executeAgentPluginTool,
  readLibraryText: readAgentLibraryText,
  readLibraryMetadata: async input => {
    const result = await agentFileAuthorityBroker.request(input);
    if (result.operation !== 'query-library-metadata') throw new Error('资料库查询响应类型不匹配');
    return result.data;
  },
});
