import crypto from 'node:crypto';
import type { WebContents } from 'electron';
import type { AgentChatRequest, AgentToolExecutionCompletion, AgentToolExecutionCommit, AgentToolExecutionProgressRequest, AgentToolPrepareCompletion, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentProviderToolCall } from '../agent-provider-model';
import { normalizeAgentRunPlan } from '../agent-plan-model';
import type { AgentSessionStore } from '../agent-session-store';
import type { AgentToolBroker } from '../agent-tool-broker';
import type { AgentToolPrepareBroker } from '../agent-tool-prepare-broker';
import type { AgentComputerTextAuditSourceResolver } from '../agent-tool-audit';
import type { AgentToolExecutionContext } from '../agent-tool-registry';
import type { AgentToolMainAiDestinationSnapshot } from '../agent-ai-destination';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import type { AgentInteractions } from './interactions';
import type { AgentMediaArtifacts } from './media-artifacts';
import { emit, emitRunUpdated } from './events';
import { now } from './run-helpers';
import { createToolActivity } from './tool-activity';
import { preflightTool, assessTool, recordDecision } from './tool-authorization';
import { selectTool, type ToolInvocation, type ActiveRunLookup } from './tool-invocation';
import type { createToolPlugins } from './tool-plugins';
import type { createToolResources } from './tool-resources';
import type { createToolDispatch } from './tool-dispatch';
import type { createToolFiles } from './tool-files';
import type { createToolPreparation } from './tool-preparation';

export function createToolCompletions(
  toolBroker: Pick<AgentToolBroker, 'completeRendererExecution' | 'markRendererExecutionCommitted' | 'reportRendererProgress'>,
  toolPrepareBroker: Pick<AgentToolPrepareBroker, 'completeRenderer'>,
  media: Pick<AgentMediaArtifacts, 'touchExecution'>,
) {
  function completeToolExecution(
    ownerWebContentsId: number,
    input: AgentToolExecutionCompletion,
  ): boolean {
    return toolBroker.completeRendererExecution(ownerWebContentsId, input);
  }

  function completeToolPreparation(
    ownerWebContentsId: number,
    input: AgentToolPrepareCompletion,
  ): boolean {
    return toolPrepareBroker.completeRenderer(ownerWebContentsId, input);
  }

  function markToolExecutionCommitted(
    ownerWebContentsId: number,
    input: AgentToolExecutionCommit,
  ): boolean {
    return toolBroker.markRendererExecutionCommitted(ownerWebContentsId, input);
  }

  function reportToolExecutionProgress(
    ownerWebContentsId: number,
    input: AgentToolExecutionProgressRequest,
  ): boolean {
    const reported = toolBroker.reportRendererProgress(ownerWebContentsId, input);
    media.touchExecution(ownerWebContentsId, input);
    return reported;
  }

  return { completeToolExecution, completeToolPreparation, markToolExecutionCommitted, reportToolExecutionProgress };
}

interface ToolServices {
  getActiveRun: ActiveRunLookup;
  waitForInteraction: AgentInteractions['waitForInteraction'];
  interactionTimeoutMs: number;
  bindFiles: ReturnType<typeof createToolFiles>['bind'];
  bindResources: ReturnType<typeof createToolResources>;
  bindPlugins: ReturnType<typeof createToolPlugins>;
  prepare: ReturnType<typeof createToolPreparation>;
  dispatch: ReturnType<typeof createToolDispatch>;
}

export function createToolCalls({
  getActiveRun, waitForInteraction, interactionTimeoutMs, bindFiles, bindResources, bindPlugins, prepare, dispatch,
}: ToolServices) {
  async function executeToolCall(
    owner: Pick<ToolInvocation, 'sender' | 'sessionId' | 'runId' | 'input' | 'signal'>,
    store: AgentSessionStore,
    scope: {
      capabilitySnapshot: AgentRunCapabilitySnapshot;
      resolveComputerTextAuditSource: AgentComputerTextAuditSourceResolver;
      onPerception: (next: AgentChatRequest['perception']) => void;
    },
    call: AgentProviderToolCall,
    perception: AgentChatRequest['perception'],
    activeSkillId: string | undefined,
    aiDestination: AgentToolMainAiDestinationSnapshot,
    readOutputTokenBudget?: number,
  ): Promise<AgentToolResult> {
    const { sender, sessionId, runId, input, signal } = owner;
    const { capabilitySnapshot, resolveComputerTextAuditSource, onPerception } = scope;
    const selection = selectTool(call, capabilitySnapshot, activeSkillId, resolveComputerTextAuditSource, interactionTimeoutMs);
    if (selection.ok === false) return selection;
    const { tool, privateComputerText, preparationMode } = selection;
    const invocation: ToolInvocation = {
      sender, sessionId, runId, toolRunId: crypto.randomUUID(), input, signal, call,
      accessGuard: getActiveRun(sessionId)?.accessGuard,
    };
    const activity = createToolActivity(invocation, store, privateComputerText, waitForInteraction);
    const cancelRendererExecution = (executionId: string) => emit(sender, {
      executionId,
      runId,
      sessionId,
      type: 'tool-execution-cancelled',
    });
    const pluginTools = bindPlugins(invocation, tool, aiDestination, activity.onProgress);
    const resources = bindResources(invocation, tool, aiDestination, capabilitySnapshot, () => executionContext,
      perception, onPerception, readOutputTokenBudget);
    const executionContext: AgentToolExecutionContext = {
      ...bindFiles(invocation, tool, () => executionContext, activity.onProgress,
        cancelRendererExecution, resources.acceptRendererPerception),
      ...pluginTools.execution,
      ...resources.execution,
      activeSkillId,
      appContext: input.appContext,
      onProgress: activity.onProgress,
      perception,
      runCapabilitySnapshot: capabilitySnapshot,
      requestInteraction: activity.requestInteraction,
      signal,
    };
    const preflight = await preflightTool(invocation, selection, executionContext, store, activity, resources.observeAccess);
    const decision = !preflight.preflightDecision && !invocation.call.inputError && tool && preparationMode !== 'none'
      ? await prepare(invocation, { ...selection, tool }, executionContext, store, activity, preflight.safeCallInput,
        aiDestination, resources.snapshot, pluginTools.preparation)
      : await assessTool(invocation.call, selection, executionContext, preflight);
    const plan = await recordDecision(invocation, selection, preflight, decision, activity, store);
    if (plan.ok === false) return plan;
    return dispatch(invocation, selection, executionContext, plan, store, activity, resources.acceptRendererPerception,
      resources.snapshot, cancelRendererExecution);
  }

  async function executePlanControlCall(
    sender: WebContents,
    store: AgentSessionStore,
    sessionId: string,
    runId: string,
    call: AgentProviderToolCall,
    availableToolNames: ReadonlySet<string>,
  ): Promise<AgentToolResult> {
    if (call.inputError) return { message: call.inputError, ok: false };
    try {
      const createdAt = now();
      const plan = normalizeAgentRunPlan(
        call.input,
        availableToolNames,
        createdAt,
      );
      const runSnapshot = await store.setRunPlan(runId, plan);
      emitRunUpdated(sender, sessionId, runId, runSnapshot);
      return {
        data: plan,
        message: `已记录 ${plan.steps.length} 个计划步骤`,
        ok: true,
      };
    } catch (error) {
      return {
        message: error instanceof Error ? error.message : 'Agent 计划无效',
        ok: false,
      };
    }
  }

  return { executeToolCall, executePlanControlCall };
}

export type ToolCalls = ReturnType<typeof createToolCalls>;
