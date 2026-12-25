import type { WebContents } from 'electron';
import type { AgentChatRequest } from '@/shared/agent/agent.types';
import type { AgentLibraryAccessGuard } from '../agent-library-access';
import type { AgentProviderToolCall } from '../agent-provider-model';
import { isBuiltinComputerPrivateTextCall, type AgentComputerTextAuditSourceResolver } from '../agent-tool-audit';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { AGENT_INTERACTION_SETTLEMENT_GRACE_MS, INTERACTION_REQUEST_TOOL_REGISTRATION_ID, interactionRequestTool } from '../tools/interaction-request-tool';
import type { ActiveAgentRun, AgentPreparedRuntime } from './contracts';

export type ActiveRunLookup = (sessionId: string) => Pick<ActiveAgentRun, 'runId' | 'accessGuard' | 'ownerWebContentsId'> | undefined;

// 一次调用始终绑定同一 Run 和窗口。文件路径只在预检时从原始参数解析一次。
export interface ToolInvocation {
  sender: WebContents;
  input: AgentChatRequest;
  sessionId: string;
  runId: string;
  toolRunId: string;
  signal: AbortSignal;
  call: AgentProviderToolCall;
  accessGuard?: AgentLibraryAccessGuard;
}

export function selectTool(
  call: AgentProviderToolCall, capabilitySnapshot: AgentRunCapabilitySnapshot, activeSkillId: string | undefined,
  resolveComputerTextAuditSource: AgentComputerTextAuditSourceResolver, interactionTimeoutMs: number,
) {
  const tool = capabilitySnapshot.getTool(call.name, activeSkillId);
  let pluginInputError: string | undefined;
  const registeredTool = capabilitySnapshot.toolSnapshot.get(call.name);
  const computerTextAuditSource = resolveComputerTextAuditSource(call.name);
  const privateComputerText = isBuiltinComputerPrivateTextCall(computerTextAuditSource, call.input);
  const mainExecutionTimeoutMs = tool?.name === interactionRequestTool.name
    && tool.registrationId === INTERACTION_REQUEST_TOOL_REGISTRATION_ID && tool.executor === 'main'
    && tool.kind === 'business' && tool.risk === 'write' && !tool.pluginSource && !tool.pluginOperation
    ? interactionTimeoutMs + AGENT_INTERACTION_SETTLEMENT_GRACE_MS : tool?.timeoutMs;
  const preparationMode: AgentPreparedRuntime['preparationMode'] | 'none' = tool?.prepareMain
    ? 'main'
    : tool?.createRendererPrepareRequest && tool.finalizeRendererPreparation
      ? 'renderer'
      : 'none';
  if (tool && !call.inputError) {
    const schemaValidation = capabilitySnapshot.validateInput(
      tool.name,
      call.input,
      activeSkillId,
      tool.registrationId,
    );
    if (!schemaValidation.ok) {
      call.input = { _omniflowAudit: 'invalid Tool input omitted' };
      if (!tool.pluginSource) return { message: privateComputerText ? '文字输入参数无效' : schemaValidation.message, ok: false as const };
      pluginInputError = schemaValidation.message;
    }
  }
  // 权限只认选取工具时的运行快照，不能从交给工具校验的可写上下文反推。
  return {
    tool, registeredTool, privateComputerText, computerTextAuditSource, pluginInputError,
    preparationMode, mainExecutionTimeoutMs, activeSkillId, capabilitySnapshot,
  };
}

export type ToolSelection = Extract<ReturnType<typeof selectTool>, { preparationMode: string }>;
