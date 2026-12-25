import crypto from 'node:crypto';
import type { AgentChatRequest } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AgentSessionStore } from '../agent-session-store';
import type { AgentToolPrepareBroker } from '../agent-tool-prepare-broker';
import { hashAgentToolInputForPreparation, type AgentToolExecutionContext, type AgentToolMainPreparationContext, type AgentToolMainPreparationIdentity, type AgentToolPermissionDecision, type AgentToolSnapshot } from '../agent-tool-registry';
import type { AgentToolMainAiDestinationSnapshot } from '../agent-ai-destination';
import type { AgentApprovalPreparation } from './contracts';
import type { ToolActivity } from './tool-activity';
import type { ToolInvocation, ToolSelection } from './tool-invocation';
import { emit, updateRunAndEmit } from './events';
import { hashToolInput, isAbortError, normalizeAgentErrorMessage, now, throwIfAborted } from './run-helpers';
import { createPreparedRuntime } from './tool-prepared-action';

type PreparedTool = ToolSelection & { tool: AgentToolSnapshot };
type PluginPreparation = Pick<AgentToolMainPreparationContext, 'preparePluginRename' | 'preparePluginFileOutput'>;

function rendererFinalizer(
  invocation: ToolInvocation, selection: PreparedTool, executionContext: AgentToolExecutionContext,
  perception: AgentChatRequest['perception'], toolPrepareBroker: Pick<AgentToolPrepareBroker, 'prepareRenderer' | 'prepareMain'>,
): AgentApprovalPreparation['finalize'] {
  const { sender, runId, sessionId, toolRunId, input, signal, call, accessGuard } = invocation;
  const { tool, activeSkillId, capabilitySnapshot } = selection;
  return async (requestedAction, preparedActionId = crypto.randomUUID()) => {
    const prepareInput = tool.createRendererPrepareRequest!(call.input, executionContext, requestedAction);
    const preparation = toolPrepareBroker.prepareRenderer({
      appContext: input.appContext,
      callId: call.id,
      inputHash: hashToolInput(call.input),
      onCancel: prepareId => emit(sender, {
        prepareId,
        runId,
        sessionId,
        type: 'tool-prepare-cancelled',
      }),
      ownerScope: input.ownerScope,
      ownerWebContentsId: sender.id,
      prepareInput,
      runId,
      sessionId,
      signal,
      toolRunId,
      toolName: call.name,
    });
    emit(sender, {
      preparation: preparation.request,
      runId,
      sessionId,
      type: 'tool-prepare-requested',
    });
    const rendererPreparation = await preparation.outcome;
    throwIfAborted(signal);
    return toolPrepareBroker.prepareMain({
      prepare: async (preparationSignal) => {
        const preparationContext: AgentToolExecutionContext = {
          activeSkillId,
          appContext: input.appContext,
          onProgress: () => undefined,
          perception,
          runCapabilitySnapshot: capabilitySnapshot,
          signal: preparationSignal,
        };
        const result = await tool.finalizeRendererPreparation!(
          call.input,
          rendererPreparation,
          requestedAction,
          preparationContext,
        );
        throwIfAborted(preparationSignal);
        return createPreparedRuntime(result, call.name, tool.risk, tool.preparedRisk, 'renderer', {
          permissionMode: await accessGuard?.canAutoApproveTool(call, toolRunId, result.publicAction) ? 'full-access' : capabilitySnapshot.shellPermissionMode,
          preparedActionId,
        });
      },
      signal,
      toolName: call.name,
    });
  };
}

function mainFinalizer(
  invocation: ToolInvocation, selection: PreparedTool,
  perception: AgentChatRequest['perception'], toolPrepareBroker: Pick<AgentToolPrepareBroker, 'prepareRenderer' | 'prepareMain'>,
  aiDestination: AgentToolMainAiDestinationSnapshot, plugins: PluginPreparation,
): AgentApprovalPreparation['finalize'] {
  const { sender, runId, sessionId, toolRunId, input, signal, call, accessGuard } = invocation;
  const { tool, activeSkillId, capabilitySnapshot } = selection;
  const ownerScope = Object.freeze(normalizeAgentOwnerScope(input.ownerScope));
  const libraryId = Number(input.appContext.libraryId);
  if (!Number.isSafeInteger(libraryId) || libraryId <= 0) {
    throw new Error('Agent main Tool 缺少有效的资料库身份');
  }
  const toolInputHash = hashAgentToolInputForPreparation(call.input);
  return async (requestedAction, preparedActionId = crypto.randomUUID()) => {
    const preparationIdentity: AgentToolMainPreparationIdentity = Object.freeze({
      aiDestinationIdentity: aiDestination.identity,
      callId: call.id,
      libraryId,
      ownerScope,
      ownerWebContentsId: sender.id,
      preparedActionId,
      runCapabilityIdentity: capabilitySnapshot.identity,
      runId,
      sessionId,
      toolInputHash,
      toolName: call.name,
      toolRegistrationId: tool.registrationId,
      toolRunId,
    });
    return toolPrepareBroker.prepareMain({
      prepare: async (preparationSignal) => {
        const preparationContext: AgentToolMainPreparationContext = {
          ...plugins,
          activeSkillId,
          aiDestination,
          appContext: input.appContext,
          ownerScope,
          ownerWebContentsId: sender.id,
          perception,
          preparationIdentity,
          runCapabilitySnapshot: capabilitySnapshot,
          signal: preparationSignal,
        };
        const result = await tool.prepareMain!(
          call.input,
          requestedAction,
          preparationContext,
        );
        throwIfAborted(preparationSignal);
        return createPreparedRuntime(result, call.name, tool.risk, tool.preparedRisk, 'main', {
          computerText: selection.privateComputerText,
          pluginOperation: tool.pluginOperation,
          permissionMode: tool.pluginOperation ? 'ask' : await accessGuard?.canAutoApproveTool(call, toolRunId, result.publicAction) ? 'full-access' : capabilitySnapshot.shellPermissionMode,
          permissionTool: tool,
          identity: preparationIdentity,
          sealMain: sealInput => capabilitySnapshot.sealMainPreparedExecution(
            call.name,
            sealInput,
            activeSkillId,
            tool.registrationId,
          ),
        });
      },
      signal,
      toolName: call.name,
    });
  };
}

export interface ToolDecision {
  decision: AgentToolPermissionDecision;
  rendererExecutionInput?: unknown;
  preparedApproval?: AgentApprovalPreparation;
  approvalId?: string;
}

export function createToolPreparation(toolPrepareBroker: Pick<AgentToolPrepareBroker, 'prepareRenderer' | 'prepareMain'>) {
  async function prepare(
    invocation: ToolInvocation, selection: PreparedTool, executionContext: AgentToolExecutionContext,
    store: AgentSessionStore, activity: ToolActivity, safeCallInput: unknown,
    aiDestination: AgentToolMainAiDestinationSnapshot, perception: AgentChatRequest['perception'], plugins: PluginPreparation,
  ): Promise<ToolDecision> {
    const { tool, registeredTool, preparationMode, privateComputerText } = selection;
    const { sender, runId, sessionId, toolRunId, signal, call } = invocation;
    let decision: AgentToolPermissionDecision;
    let rendererExecutionInput: unknown;
    let preparedApproval: AgentApprovalPreparation | undefined;
    let approvalId: string | undefined;
    const validation = await tool.validate?.(call.input, executionContext);
    if (validation && !validation.ok) {
      return { decision: {
        behavior: 'deny',
        message: privateComputerText ? '文字输入参数无效' : validation.message,
        risk: tool.risk,
      } };
    }
    if (!activity.current) activity.current = await store.createToolRun({
      callId: call.id,
      id: toolRunId,
      input: safeCallInput,
      now: now(),
      permissionBehavior: tool.risk === 'read' ? 'allow' : 'ask',
      runId,
      status: 'preparing',
      toolKind: tool.kind,
      toolName: call.name,
      ...(registeredTool?.pluginSource ? { pluginSource: registeredTool.pluginSource } : {}),
    });
    activity.started(safeCallInput);
    await updateRunAndEmit(sender, store, sessionId, runId, {
      currentStep: `准备 ${call.name}`,
      livePhase: { kind: 'tool-preparation' },
      status: 'preparing',
      updatedAt: now(),
    });
    try {
      const finalizePrepared = preparationMode === 'renderer'
        ? rendererFinalizer(invocation, selection, executionContext, perception, toolPrepareBroker)
        : mainFinalizer(invocation, selection, perception, toolPrepareBroker, aiDestination, plugins);
      const prepared = await finalizePrepared();
      throwIfAborted(signal);
      decision = prepared.permissionBehavior === 'ask'
        ? { behavior: 'ask', preview: prepared.preview, risk: prepared.preview.risk }
        : { behavior: 'allow', risk: prepared.preview.risk };
      if (preparationMode === 'renderer') {
        rendererExecutionInput = prepared.executionInput;
      }
      approvalId = prepared.permissionBehavior === 'ask' ? crypto.randomUUID() : undefined;
      preparedApproval = {
        current: prepared,
        finalize: finalizePrepared,
      };
      activity.current = await store.completeToolPreparation({
        action: prepared.action,
        approvalId: approvalId || crypto.randomUUID(),
        approvalInputHash: prepared.snapshotHash,
        approvalPreview: prepared.preview,
        id: toolRunId,
        permissionBehavior: prepared.permissionBehavior,
        preparedActionId: prepared.preparedActionId,
        snapshotHash: prepared.snapshotHash,
      });
      activity.started(safeCallInput);
      await updateRunAndEmit(sender, store, sessionId, runId, {
        currentStep: prepared.permissionBehavior === 'ask'
          ? `等待确认 ${call.name}`
          : `执行 ${call.name}`,
        livePhase: { kind: prepared.permissionBehavior === 'ask' ? 'hidden' : 'tool-call' },
        status: prepared.permissionBehavior === 'ask' ? 'awaiting_approval' : 'running',
        updatedAt: now(),
      });
    } catch (error) {
      if (isAbortError(error, signal)) {
        activity.current = await store.completeToolRun(
          toolRunId,
          { message: 'Agent Tool 准备已取消', ok: false },
          now(),
          'cancelled',
        );
        throw error;
      }
      decision = {
        behavior: 'deny',
        message: privateComputerText ? '文字输入准备失败，请重新查看窗口' : normalizeAgentErrorMessage(error, `${call.name} 准备失败`),
        risk: tool.risk,
      };
      await updateRunAndEmit(sender, store, sessionId, runId, {
        currentStep: `${call.name} 准备失败`,
        livePhase: { kind: 'thinking' },
        status: 'running',
        updatedAt: now(),
      });
    }
    return { decision, approvalId, rendererExecutionInput, preparedApproval };
  }

  return prepare;
}
