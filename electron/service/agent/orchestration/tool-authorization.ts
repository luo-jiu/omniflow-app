import { resolveAgentFileToolInput } from '../agent-file-path-resolver';
import crypto from 'node:crypto';
import type { AgentProviderToolCall } from '../agent-provider-model';
import { isAgentSensitiveInteractionRequestError, normalizeAgentInteractionRequest } from '../agent-interaction-model';
import { assessAgentToolPermission, resolveAgentRunPermissionDecision } from '../agent-permission-gate';
import { sanitizeAgentSensitiveText } from '../agent-sensitive-data';
import type { AgentSessionStore } from '../agent-session-store';
import { projectAgentToolAuditInput } from '../agent-tool-audit';
import { agentToolRegistry, type AgentToolExecutionContext, type AgentToolPermissionDecision } from '../agent-tool-registry';
import { interactionRequestTool } from '../tools/interaction-request-tool';
import type { ToolActivity } from './tool-activity';
import type { ToolInvocation, ToolSelection } from './tool-invocation';
import type { ToolDecision } from './tool-preparation';
import { hashToolInput, now } from './run-helpers';
import { updateRunAndEmit } from './events';
import { normalizeActionPreview } from './tool-prepared-action';

export async function preflightTool(
  invocation: ToolInvocation,
  selection: ToolSelection,
  executionContext: AgentToolExecutionContext,
  store: AgentSessionStore,
  activity: ToolActivity,
  observeAccess: () => void,
) {
  const { tool, registeredTool, privateComputerText, computerTextAuditSource, pluginInputError, preparationMode } = selection;
  const { signal, toolRunId, accessGuard, runId, call: providerCall } = invocation;
  let call = providerCall;
  let omitDeniedAudit = false;
  let preflightDecision: AgentToolPermissionDecision | undefined = pluginInputError ? { behavior: 'deny', risk: 'read', message: pluginInputError } : undefined;
  let scopeMayAutoApprove = false;
  const builtInFileRegistration = tool && agentToolRegistry.get(call.name);
  if (!preflightDecision && !call.inputError && tool?.kind === 'business' && !tool.pluginSource && !tool.pluginOperation
    && tool.registrationId === builtInFileRegistration?.registrationId) {
    try {
      // Resolve once before auditing, approval and preparation. A later UI directory
      // change must not redirect an already approved relative file operation.
      const resolvedInput = await resolveAgentFileToolInput(call.name, call.input, executionContext);
      // Keep the model's original arguments in its already-budgeted transcript.
      // Approval, audit and execution share the separately frozen target.
      if (resolvedInput !== call.input) {
        call = { ...call, input: resolvedInput };
        invocation.call = call;
      }
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) throw error;
      preflightDecision = { behavior: 'deny', risk: tool.risk,
        message: error instanceof Error ? error.message : '文件路径上下文无效' };
    }
  }
  if (!call.inputError && call.name === interactionRequestTool.name) {
    try {
      call.input = normalizeAgentInteractionRequest(call.input);
    } catch (error) {
      omitDeniedAudit = isAgentSensitiveInteractionRequestError(error);
      preflightDecision = {
        behavior: 'deny',
        message: error instanceof Error ? error.message : '交互请求无效',
        risk: interactionRequestTool.risk,
      };
    }
  }
  const auditProjection = projectAgentToolAuditInput(call.input, computerTextAuditSource || tool);
  const providerAuditProjection = providerCall === call ? auditProjection
    : projectAgentToolAuditInput(providerCall.input, computerTextAuditSource || tool);
  let safeCallInput = privateComputerText ? auditProjection.input : call.input;
  if (!preflightDecision && (!auditProjection.complete || auditProjection.sensitive
    || !providerAuditProjection.complete || providerAuditProjection.sensitive)) {
    const sensitive = auditProjection.sensitive || providerAuditProjection.sensitive;
    omitDeniedAudit = call.name === interactionRequestTool.name && sensitive;
    preflightDecision = {
      behavior: 'deny',
      message: sensitive
        ? 'Agent Tool 参数包含不能进入会话的敏感凭据'
        : 'Agent Tool 参数超过安全审计上限',
      risk: registeredTool?.risk || 'external',
    };
  }
  // 插件来源在资源审批之前落盘；停止等待审批时也保留真实调用身份。
  if (!preflightDecision && !call.inputError && tool?.pluginSource && accessGuard) {
    activity.current = await store.createToolRun({ callId: call.id, id: toolRunId, input: auditProjection.input,
      now: now(), permissionBehavior: tool.pluginOperation ? 'ask' : 'allow', runId, status: preparationMode === 'none' ? 'running' : 'preparing', toolKind: tool.kind,
      toolName: call.name, pluginSource: tool.pluginSource });
    activity.started(safeCallInput);
    activity.onProgress({ message: '检查插件读取范围' });
  }
  if (!preflightDecision && !call.inputError && tool && accessGuard) {
    try {
      scopeMayAutoApprove = await accessGuard.authorizeTool(call, toolRunId);
      observeAccess();
    } catch (error) {
      if (signal.aborted) throw error;
      preflightDecision = { behavior: 'deny', risk: tool.risk, message: error instanceof Error ? error.message : '文件访问未获授权' };
    }
  }

  function redactDeniedInput() {
    if (!privateComputerText) call.input = omitDeniedAudit
      ? { _omniflowAudit: 'sensitive interaction request omitted' }
      : auditProjection.input;
    if (!privateComputerText && providerCall !== call) providerCall.input = omitDeniedAudit
      ? { _omniflowAudit: 'sensitive interaction request omitted' }
      : providerAuditProjection.input;
    if (!privateComputerText) safeCallInput = call.input;
    return omitDeniedAudit;
  }
  return { preflightDecision, scopeMayAutoApprove, get safeCallInput() { return safeCallInput; }, redactDeniedInput };
}

export type ToolPreflight = Awaited<ReturnType<typeof preflightTool>>;

export async function assessTool(
  call: AgentProviderToolCall, selection: ToolSelection, executionContext: AgentToolExecutionContext, preflight: ToolPreflight,
): Promise<ToolDecision> {
  const { registeredTool, privateComputerText, tool } = selection;
  const { preflightDecision } = preflight;
  let rendererExecutionInput: unknown;
  let decision: AgentToolPermissionDecision = preflightDecision || (call.inputError
    ? {
        behavior: 'deny' as const,
        message: privateComputerText ? '文字输入参数无效' : call.inputError,
        risk: registeredTool?.risk || 'external' as const,
      }
    : tool
      ? await assessAgentToolPermission(tool, call.input, executionContext)
      : {
          behavior: 'deny' as const,
          message: `Agent Tool 不存在：${call.name}`,
          risk: 'external' as const,
        });
  if (
    decision.behavior !== 'deny'
    && (tool?.executor || 'main') === 'renderer'
  ) {
    if (!tool?.createRendererRequest) {
      decision = {
        behavior: 'deny',
        message: `工具 ${call.name} 缺少 Renderer 执行契约`,
        risk: registeredTool?.risk || 'write',
      };
    } else {
      try {
        rendererExecutionInput = tool.createRendererRequest(call.input, executionContext);
      } catch (error) {
        decision = {
          behavior: 'deny',
          message: error instanceof Error ? error.message : `${call.name} 执行参数无效`,
          risk: tool.risk,
        };
      }
    }
  }
  return { decision, rendererExecutionInput };
}

export async function recordDecision(
  invocation: ToolInvocation, selection: ToolSelection, preflight: ToolPreflight, plan: ToolDecision,
  activity: ToolActivity, store: AgentSessionStore,
) {
  const { call, toolRunId, sessionId, runId, sender } = invocation;
  const { registeredTool, preparationMode, tool, capabilitySnapshot } = selection;
  const { scopeMayAutoApprove } = preflight;
  let { decision, approvalId } = plan;
  if (preparationMode === 'none') {
    decision = resolveAgentRunPermissionDecision(call.name, decision, capabilitySnapshot.shellPermissionMode, undefined, tool || undefined);
    if (scopeMayAutoApprove && decision.behavior === 'ask' && decision.risk === 'write') decision = { behavior: 'allow', risk: 'write' };
  }
  if (decision.behavior === 'ask') {
    decision = {
      ...decision,
      preview: normalizeActionPreview(decision.preview),
    };
  }
  if (decision.behavior === 'deny') {
    const message = sanitizeAgentSensitiveText(String(decision.message || '')).slice(0, 2_000)
      || 'Agent Tool 请求已拒绝';
    decision = { ...decision, message };
    if (preflight.redactDeniedInput()) return { message, ok: false as const };
  }
  const { safeCallInput } = preflight;
  if (!activity.current) {
    approvalId = decision.behavior === 'ask' ? crypto.randomUUID() : undefined;
    activity.current = await store.createToolRun({
      ...(approvalId ? { approvalId } : {}),
      ...(decision.behavior === 'ask'
        ? {
            approvalInputHash: hashToolInput(call.input),
            approvalPreview: decision.preview,
          }
        : {}),
      callId: call.id,
      id: toolRunId,
      input: safeCallInput,
      now: now(),
      permissionBehavior: decision.behavior,
      runId,
      status: decision.behavior === 'ask' ? 'awaiting_approval' : 'running',
      toolKind: tool?.kind || registeredTool?.kind || 'business',
      toolName: call.name,
      ...(registeredTool?.pluginSource ? { pluginSource: registeredTool.pluginSource } : {}),
    });
    activity.started(safeCallInput);
    await updateRunAndEmit(sender, store, sessionId, runId, {
      currentStep: decision.behavior === 'ask'
        ? `等待确认 ${call.name}`
        : `执行 ${call.name}`,
      livePhase: { kind: decision.behavior === 'ask' ? 'hidden' : 'tool-call' },
      status: decision.behavior === 'ask' ? 'awaiting_approval' : 'running',
      updatedAt: now(),
    });
  }
  return { ...plan, decision, approvalId, safeCallInput };
}
