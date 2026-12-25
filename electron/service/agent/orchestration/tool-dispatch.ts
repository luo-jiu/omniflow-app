import { AgentDocumentIssue } from '../../../../src/shared/agent/agent-document-issue';
import { releaseAgentPluginOutputs } from '../agent-plugin-service';
import type { AgentActionPreview, AgentChatRequest, AgentPerceptionSnapshot, AgentToolApprovalSnapshot, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentSessionStore } from '../agent-session-store';
import { normalizeAgentToolResult, type AgentToolBroker, type AgentToolExecutionOutcome } from '../agent-tool-broker';
import { projectAgentComputerTextResult } from '../agent-tool-audit';
import type { AgentToolDispatchContext, AgentToolExecutionContext, AgentToolSnapshot } from '../agent-tool-registry';
import type { AgentApprovals } from './approvals';
import type { AgentApprovalOutcome } from './contracts';
import type { ToolActivity } from './tool-activity';
import type { ToolInvocation, ToolSelection } from './tool-invocation';
import type { ToolDecision } from './tool-preparation';
import { emit } from './events';
import { isAbortError, normalizeAgentErrorMessage } from './run-helpers';
import { withMainPreparedExecution } from './tool-prepared-action';

export function createToolDispatch(
  toolBroker: Pick<AgentToolBroker, 'prepareRendererExecution' | 'executeMain'>,
  waitForApproval: AgentApprovals['waitForApproval'],
  releasePluginOutputs: typeof releaseAgentPluginOutputs | undefined,
) {
  return async function dispatch(
    invocation: ToolInvocation, selection: ToolSelection, executionContext: AgentToolExecutionContext,
    plan: ToolDecision & { safeCallInput: unknown }, store: AgentSessionStore, activity: ToolActivity,
    acceptRendererPerception: (next: AgentPerceptionSnapshot) => Promise<void>,
    perception: AgentChatRequest['perception'],
    cancelRendererExecution: (executionId: string) => void,
  ) {
    const { tool, privateComputerText, mainExecutionTimeoutMs } = selection;
    const { sender, sessionId, runId, toolRunId, input, signal, call, accessGuard } = invocation;
    const { decision, approvalId, preparedApproval, rendererExecutionInput, safeCallInput } = plan;
    const { activeSkillId, capabilitySnapshot } = selection;
    const runToolRegistry = {
      execute: (
        name: string,
        toolInput: unknown,
        toolContext: AgentToolDispatchContext,
        expectedRegistrationId?: string,
      ) => capabilitySnapshot.execute(
        name,
        toolInput,
        toolContext,
        activeSkillId,
        expectedRegistrationId,
      ),
    };

    function rendererRequest(tool: AgentToolSnapshot) {
      return {
        verifyAccess: accessGuard ? async (batchIndex?: number) => {
          await accessGuard.authorizeTool(call, toolRunId, preparedApproval?.current.action, false, batchIndex);
        } : undefined,
        appContext: input.appContext,
        executionInput: rendererExecutionInput,
        ownerScope: input.ownerScope,
        ownerWebContentsId: sender.id,
        onProgress: executionContext.onProgress,
        onCancel: cancelRendererExecution,
        signal,
        timeoutMs: Math.max(1_000, tool.timeoutMs || 30_000),
      };
    }

    function requestApproval(
      tool: AgentToolSnapshot, approvalId: string, preview: AgentActionPreview,
    ): Promise<AgentApprovalOutcome> {
      const approval: AgentToolApprovalSnapshot = {
        approvalId,
        call: { id: call.id, input: safeCallInput, name: call.name },
        ...(preparedApproval
          ? {
              preparation: {
                action: preparedApproval.current.action,
                preparedActionId: preparedApproval.current.preparedActionId,
                snapshotHash: preparedApproval.current.snapshotHash,
              },
            }
          : {}),
        preview,
        runId,
        sessionId,
      };
      const approvalResult = waitForApproval({
        ...rendererRequest(tool), approval, executor: tool.executor || 'main', sender, store,
        ...(preparedApproval ? { prepared: preparedApproval } : {}),
      });
      emit(sender, {
        activity: activity.current!,
        approval,
        runId,
        sessionId,
        type: 'tool-approval-required',
      });
      return approvalResult;
    }

    type Approved = Extract<AgentApprovalOutcome, { approved: true }>;

    function executeRenderer(tool: AgentToolSnapshot, approved?: Approved): Promise<AgentToolExecutionOutcome> {
      if (approved) {
        if (!approved.execution) throw new Error(`工具 ${call.name} 缺少 Renderer 执行请求`);
        return approved.execution;
      } else {
        const execution = toolBroker.prepareRendererExecution({ ...rendererRequest(tool), runId, sessionId, toolName: call.name });
        emit(sender, { execution: execution.request, runId, sessionId, type: 'tool-execution-requested' });
        return execution.outcome;
      }
    }

    function executeMain(tool: AgentToolSnapshot, approved?: Approved): Promise<AgentToolResult> {
      // 审批可能重新准备动作。仅使用最终被批准的能力和当时冻结的感知。
      const context = approved ? { ...executionContext, perception } : executionContext;
      const prepared = approved ? approved.prepared : preparedApproval?.current;
      const mainExecutionContext = tool.prepareMain ? withMainPreparedExecution(context, prepared) : context;
      return toolBroker.executeMain(call.name, call.input, mainExecutionContext,
        mainExecutionTimeoutMs, runToolRegistry, tool.cancellationSettleTimeoutMs);
    }

    let result: AgentToolResult;
    try {
      if (decision.behavior !== 'deny') await accessGuard?.authorizeTool(call, toolRunId, preparedApproval?.current.action, false);
      if (decision.behavior === 'deny') {
        result = { message: decision.message, ok: false };
      } else if (!tool) {
        result = { message: `Agent Tool 不存在：${call.name}`, ok: false };
      } else {
        // 审批结果发出后须在同一轮交给 broker，避免窗口确认回调抢先取消执行。
        let approved: AgentApprovalOutcome | undefined;
        if (decision.behavior === 'ask' && approvalId) {
          approved = await requestApproval(tool, approvalId, decision.preview);
          activity.current = approved.activity;
          emit(sender, {
            activity: approved.activity,
            approvalId: approved.approvalId,
            approved: approved.approved,
            runId,
            sessionId,
            type: 'tool-approval-resolved',
          });
        }
        if (decision.behavior === 'ask' && approved && !approved.approved) {
          result = { message: `用户取消了 ${decision.preview.title}`, ok: false };
        } else if ((tool.executor || 'main') === 'renderer') {
          const outcome = await executeRenderer(tool, approved?.approved ? approved : undefined);
          if (outcome.perception) await acceptRendererPerception(outcome.perception);
          result = outcome.result;
        } else {
          result = await executeMain(tool, approved?.approved ? approved : undefined);
        }
      }
    } catch (error) {
      if (isAbortError(error, signal)) {
        await activity.cancel();
        throw error;
      }
      result = {
        ...(error instanceof AgentDocumentIssue && !privateComputerText && !tool?.pluginSource
          ? { data: { documentIssue: error.key } } : {}),
        message: privateComputerText ? '文字输入未发送，请重新查看窗口' : normalizeAgentErrorMessage(error, `${call.name} 执行失败`),
        ok: false,
      };
    } finally {
      if (tool?.pluginOperation === 'file-output') await (releasePluginOutputs ?? releaseAgentPluginOutputs)(runId, toolRunId).catch(() => undefined);
    }

    const textAction = preparedApproval?.current.action;
    result = normalizeAgentToolResult(privateComputerText ? projectAgentComputerTextResult(result,
      textAction?.kind === 'computer.setText' || textAction?.kind === 'computer.input' && textAction.operation === 'typeText' ? textAction : undefined) : result);
    return activity.finish(result, safeCallInput);
  };
}
