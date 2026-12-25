import { releaseAgentPluginOutputs } from '../agent-plugin-service';
import { releaseAgentComputerRun } from '../computer/agent-computer-service-runtime';
import { agentLibraryTextReader } from '../agent-library-text-reader';
import type { WebContents } from 'electron';
import type {
  AgentChatRequest,
  AgentMemoryItem,
  AgentMessage,
  AgentRunSnapshot,
  AgentSessionSnapshot,
  AgentToolActivitySnapshot,
} from '@/shared/agent/agent.types';
import {
  createAgentAssistantOutput,
  MAX_ASSISTANT_TURN_CHARACTERS,
  openAgentAssistantTurn,
} from '../agent-assistant-output';
import { AGENT_COMPLETION_CHECK_PROMPT } from '../agent-completion-check';
import type { AgentProviderToolCall } from '../agent-provider-model';
import type { AgentContextManager } from '../agent-context-manager';
import { estimateAgentProviderMessagesTokens, type AgentContextBudget } from '../agent-context-projection';
import { AGENT_PLAN_CONTROL_TOOL_NAME } from '../agent-plan-model';
import type { AgentRunUpdate, AgentSessionStore } from '../agent-session-store';
import type { AgentComputerTextAuditSourceResolver } from '../agent-tool-audit';
import { createAgentAiDestinationSnapshot } from '../agent-ai-destination';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { AGENT_READ_DEFAULT_OUTPUT_TOKENS } from '../agent-text-reader';
import { releaseAgentShellRun } from '../shell/agent-shell-service-runtime';
import { isAbortError, now, normalizeAgentErrorMessage } from './run-helpers';
import { emit, emitRunUpdated, updateRunAndEmit } from './events';
import type { FrozenRunModel } from './start-preflight';
import type { AgentOrchestratorOptions, ActiveAgentRun } from './contracts';
import type { AgentMediaArtifacts } from './media-artifacts';
import type { AgentRunLifecycle } from './run-lifecycle';
import type { AgentSessionOperations } from './session-operations';
import type { ToolCalls } from './tool-calls';
import { createRunCapabilities } from './run-capabilities';
import { createRunContext } from './run-context';
import { createRunProgress } from './run-progress';
import { createRunProvider } from './run-provider';
import { executeToolTurn } from './run-tools';

interface RunDependencies {
  contextManager: AgentContextManager;
  lifecycle: Pick<AgentRunLifecycle, 'getActiveRun' | 'finishActiveRun' | 'releaseRunRendering'>;
  scheduleSessionTitle: AgentSessionOperations['scheduleSessionTitle'];
  runSessionRegistry: Pick<NonNullable<AgentOrchestratorOptions['runSessionRegistry']>, 'end'>;
  media: Pick<AgentMediaArtifacts, 'waitForRunSaves' | 'releaseRun'>;
  toolCalls: ToolCalls;
  releasePluginOutputs?: AgentOrchestratorOptions['releasePluginOutputs'];
  hasMetadataReader: boolean;
}

const MAX_AGENT_PROVIDER_OUTPUT_TOKENS = Math.floor(MAX_ASSISTANT_TURN_CHARACTERS / 4);

function resolveAgentProviderOutputTokens(contextBudget: AgentContextBudget): number {
  return Math.min(contextBudget.outputReserveTokens, MAX_AGENT_PROVIDER_OUTPUT_TOKENS);
}

function canonicalRunReader(store: AgentSessionStore, sessionId: string, runId: string, input: AgentChatRequest) {
  return async (): Promise<{
    messages?: AgentMessage[];
    run?: AgentRunSnapshot;
    toolActivities?: AgentToolActivitySnapshot[];
  }> => {
    try {
      const snapshot = await store.getSession(
        sessionId,
        input.ownerScope,
        Number(input.appContext.libraryId),
      );
      if (!snapshot) return {};
      const runSnapshot = snapshot.runs.find(item => item.id === runId);
      return {
        messages: snapshot.messages.filter(message => message.runId === runId),
        ...(runSnapshot ? { run: runSnapshot } : {}),
        toolActivities: snapshot.toolActivities.filter(item => item.runId === runId),
      };
    } catch {
      return {};
    }
  };
}

export function createAgentRun({
  contextManager, lifecycle, scheduleSessionTitle, runSessionRegistry, media, toolCalls,
  releasePluginOutputs, hasMetadataReader,
}: RunDependencies) {
  const { getActiveRun, finishActiveRun, releaseRunRendering } = lifecycle;
  const { executeToolCall, executePlanControlCall } = toolCalls;
  return async function run(
    sender: WebContents,
    store: AgentSessionStore,
    session: AgentSessionSnapshot,
    { runId, controller }: Pick<ActiveAgentRun, 'runId' | 'controller'>,
    input: AgentChatRequest,
    modelRuntime: FrozenRunModel,
    recalledMemories: AgentMemoryItem[],
    capabilitySnapshot: AgentRunCapabilitySnapshot,
    resolveComputerTextAuditSource: AgentComputerTextAuditSourceResolver,
    continuationInstruction = '',
  ): Promise<void> {
    const { modelAdapter, runtimeConnection, contextBudget } = modelRuntime;
    const sessionId = session.id;
    const deepseekThinking = modelAdapter.deepseekThinking === true;
    const providerMaxOutputTokens = resolveAgentProviderOutputTokens(contextBudget);
    const output = createAgentAssistantOutput(sessionId, runId, event => emit(sender, event));
    const runtime = getActiveRun(sessionId);
    if (runtime?.runId === runId) runtime.readAssistantItem = output.snapshot;
    let computerRunCompleted = false;
    const readCanonicalRunProjection = canonicalRunReader(store, sessionId, runId, input);
    // Tool signals end with each broker execution. Window sharing must also
    // release synchronously when the actual Run is stopped between tools.
    const releaseComputerOnAbort = () => releaseAgentComputerRun(runId);
    controller.signal.addEventListener('abort', releaseComputerOnAbort, { once: true });
    if (controller.signal.aborted) releaseComputerOnAbort();
    try {
      const capabilities = createRunCapabilities(input, capabilitySnapshot, modelAdapter);
      const { fixedInputTokens, fallbackContextMessages } = capabilities;
      const contextProjection = await contextManager.prepare({
        budget: contextBudget,
        deepseekThinking,
        fixedInputTokens: fixedInputTokens + (continuationInstruction
          ? estimateAgentProviderMessagesTokens([{ role: 'user', content: continuationInstruction }]) : 0),
        libraryId: Number(input.appContext.libraryId),
        messages: session.messages,
        model: input.model,
        ownerScope: input.ownerScope,
        profileId: input.profileId,
        runs: session.runs,
        runtimeConnection,
        sessionId,
        signal: controller.signal,
        store,
        toolActivities: session.toolActivities,
      });

      const update = (patch: AgentRunUpdate) => updateRunAndEmit(sender, store, sessionId, runId, patch);
      const progress = createRunProgress();
      const signal = controller.signal;
      const context = createRunContext({
        contextProjection, fallbackContextMessages, recalledMemories, continuationInstruction,
      }, modelRuntime, { input, progress, signal, update });
      const requestTurn = createRunProvider(modelRuntime, {
        input, signal, providerMaxOutputTokens, resolveComputerTextAuditSource,
      }, {
        output, sessionId, update,
        startTurn: () => openAgentAssistantTurn(store, runId),
        finishCommentary: patch => store.finishAssistantCommentary(patch),
      }, capabilities, context, progress);

      const runOwner = { sender, sessionId, runId, input, signal };
      const toolScope = {
        capabilitySnapshot, resolveComputerTextAuditSource, onPerception: capabilities.receivePerception,
      };
      const dispatch = (call: AgentProviderToolCall, businessTools: ReadonlySet<string>, minimumTokens: number) => {
        const { activeSkillId, perception } = capabilities;
        if (call.name === AGENT_PLAN_CONTROL_TOOL_NAME) {
          return executePlanControlCall(sender, store, sessionId, runId, call, businessTools);
        }
        if (capabilitySnapshot.getTool(call.name, activeSkillId)?.risk !== 'read') progress.attemptedNonRead();
        return executeToolCall(
          runOwner, store, toolScope, call, perception, activeSkillId,
          createAgentAiDestinationSnapshot({ model: input.model, profileId: input.profileId, runtimeConnection }),
          Math.min(AGENT_READ_DEFAULT_OUTPUT_TOKENS, Math.max(1, context.getProviderRequestLimit() - minimumTokens)),
        );
      };
      const source = {
        capabilitySnapshot, ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId),
        sessionId, hasMetadataReader,
      };
      for (let round = 0; ; round += 1) {
        const turn = await requestTurn(round);
        await turn.ready;
        const action = turn.accept();
        if (action === 'retry') continue;
        if (action === 'finish') break;
        output.finish(await store.finishAssistantCommentary({ ...output.close(), now: now() }));
        if (action === 'review') {
          progress.beginReview();
          context.messages.push({ role: 'user', content: AGENT_COMPLETION_CHECK_PROMPT });
          continue;
        }
        const batch = await executeToolTurn(action, { dispatch, source, update }, capabilities, context, progress);
        if (batch) {
          await batch.published;
          progress.assertToolTurnMadeProgress(batch.toolTurnProgress);
        }
      }
      if (!output.hasTurn) {
        throw new Error('Agent 最终回答缺少 assistant item');
      }
      controller.signal.throwIfAborted();
      const finalItem = output.close();
      const finishedAt = now();
      const completedResult = await store.finishRunWithAssistantFinal({
        content: finalItem.content,
        currentStep: '已完成',
        expectedRevision: finalItem.expectedRevision,
        id: finalItem.id,
        now: finishedAt,
        runId,
      });
      output.finish(completedResult.assistantItem);
      if (!completedResult.assistantItem) {
        throw new Error('Agent final assistant item 终态缺失');
      }
      emitRunUpdated(sender, sessionId, runId, completedResult.run);
      emit(sender, {
        ...await readCanonicalRunProjection(),
        runId,
        sessionId,
        type: 'completed',
      });
      scheduleSessionTitle(sender, store, session, runId, input, runtimeConnection, completedResult.assistantItem.content);
      computerRunCompleted = completedResult.run.status === 'completed';
    } catch (error) {
      const finishedAt = now();
      const cancelled = isAbortError(error, controller.signal);
      const failedAssistantItem = output.discard();
      const terminalResult = await store.finishRunWithAssistantFailure({
        ...(failedAssistantItem ? { assistantItem: failedAssistantItem } : {}),
        currentStep: cancelled ? '已取消' : '执行失败',
        ...(!cancelled
          ? { error: normalizeAgentErrorMessage(error, 'Agent 请求失败') }
          : {}),
        now: finishedAt,
        runId,
        status: cancelled ? 'cancelled' : 'failed',
      });
      output.finish(terminalResult.assistantItem);
      emitRunUpdated(sender, sessionId, runId, terminalResult.run);
      if (cancelled) {
        emit(sender, {
          ...await readCanonicalRunProjection(),
          runId,
          sessionId,
          type: 'cancelled',
        });
      } else {
        const message = normalizeAgentErrorMessage(error, 'Agent 请求失败');
        emit(sender, {
          message,
          ...await readCanonicalRunProjection(),
          runId,
          sessionId,
          type: 'error',
        });
      }
    } finally {
      try {
        // Keep the existing Run abort hook through a normal visual fade so a
        // late cancellation can still upgrade it to immediate cleanup.
        await releaseAgentComputerRun(runId, computerRunCompleted && !controller.signal.aborted ? 'normal' : 'immediate');
      } finally { controller.signal.removeEventListener('abort', releaseComputerOnAbort); }
      const renderingOwner = getActiveRun(sessionId);
      if (renderingOwner?.runId === runId) releaseRunRendering(renderingOwner);
      await media.waitForRunSaves(runId);
      await (releasePluginOutputs ?? releaseAgentPluginOutputs)(runId).catch(() => undefined);
      agentLibraryTextReader.releaseRun(runId);
      await media.releaseRun(runId);
      await releaseAgentShellRun(runId).catch(() => undefined);
      finishActiveRun(sessionId, runId);
      runSessionRegistry.end(runId, sender.id);
    }
  };
}
