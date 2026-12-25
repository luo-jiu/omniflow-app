import type { AgentRunSnapshot, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentProviderMessage, AgentProviderToolCall } from '../agent-provider-model';
import { estimateAgentProviderTurnTokens } from '../agent-context-projection';
import type { AgentRunUpdate } from '../agent-session-store';
import {
  MINIMUM_AGENT_PROVIDER_TOOL_RESULT_CONTENT,
  projectAgentToolResultForProvider,
} from '../agent-tool-result-projection';
import { AGENT_SKILL_ACTIVATE_TOOL_NAME } from '../skills/agent-skill.types';
import { now } from './run-helpers';
import type { CapabilityView, RunCapabilities } from './run-capabilities';
import type { RunContext } from './run-context';
import type { RunProgress, AgentToolTurnProgressEntry } from './run-progress';
import { appendRunResult, DEFAULT_PROVIDER_TOOL_RESULT_TOKENS, projectActivation, type ResultSource } from './run-results';

interface ToolExecution {
  source: ResultSource;
  update: (patch: AgentRunUpdate) => Promise<AgentRunSnapshot>;
  dispatch: (
    call: AgentProviderToolCall, businessTools: ReadonlySet<string>, minimumTokens: number,
  ) => Promise<AgentToolResult>;
}

async function rejectMixedActivation(
  toolCalls: AgentProviderToolCall[],
  view: CapabilityView,
  capabilities: Pick<RunCapabilities, 'systemPrompt'>,
  context: RunContext,
  progress: Pick<RunProgress, 'assertToolTurnMadeProgress'>,
) {
  const { messages, appendToolResult, getProviderRequestLimit, compactActiveContext, assertProviderTurnFitsObservedContext } = context;
  const rejectionResult: AgentToolResult = {
    message: 'skill.activate 必须独占一次 Tool 调用；本轮所有 Tool 均未执行，请下一轮只调用 skill.activate',
    ok: false,
  };
  const rejection = projectAgentToolResultForProvider(
    rejectionResult,
    DEFAULT_PROVIDER_TOOL_RESULT_TOKENS,
  );
  const rejectedToolMessages: AgentProviderMessage[] = toolCalls.map(call => ({
    content: rejection.content,
    name: call.name,
    role: 'tool',
    toolCallId: call.id,
  }));
  const rejectionRequest = (history: readonly AgentProviderMessage[]) => ({
    messages: [...history, ...rejectedToolMessages],
    systemPrompt: capabilities.systemPrompt(view),
    tools: view.providerTools,
  });
  await compactActiveContext({
    estimateTokens: history => estimateAgentProviderTurnTokens(rejectionRequest(history)),
    preserveLatestToolResult: false,
    requestTokenLimit: getProviderRequestLimit(),
  });
  assertProviderTurnFitsObservedContext(rejectionRequest(messages), 'Agent Skill 激活协议拒绝续接请求');
  toolCalls.forEach((call) => {
    appendToolResult({
      allowCompaction: true,
      projectedResult: rejection,
      toolCallId: call.id,
      toolName: call.name,
    });
  });
  progress.assertToolTurnMadeProgress(toolCalls.map(call => ({
    input: call.input,
    name: call.name,
    result: rejection.content,
  })));
}

// Preflight both the whole batch and each remaining suffix. Earlier calls may
// have changed perception or consumed more than their minimum result budget.
export async function executeToolTurn(
  { toolCalls, roundCapabilityView }: { toolCalls: AgentProviderToolCall[]; roundCapabilityView: CapabilityView },
  { source, update, dispatch }: ToolExecution,
  capabilities: RunCapabilities,
  context: RunContext,
  progress: RunProgress,
) {
  if (toolCalls.length !== 1 && toolCalls.some(call => call.name === AGENT_SKILL_ACTIVATE_TOOL_NAME)) {
    return rejectMixedActivation(toolCalls, roundCapabilityView, capabilities, context, progress);
  }
  const { expectedActivationResult, minimumContinuationCapabilityView } = capabilities.previewActivation(
    toolCalls, roundCapabilityView,
  );
  const { messages, compactActiveContext, getProviderRequestLimit } = context;
  const estimate = (remaining: AgentProviderMessage[]) => (history: readonly AgentProviderMessage[]) =>
    capabilities.estimateContinuation(minimumContinuationCapabilityView, [...history, ...remaining]);
  const reserve = (remaining: AgentProviderMessage[]) => compactActiveContext({
    estimateTokens: estimate(remaining),
    preserveLatestToolResult: false,
    requestTokenLimit: getProviderRequestLimit(),
  });
  const minimumToolResultMessages: AgentProviderMessage[] = toolCalls.map(call => ({
    content: MINIMUM_AGENT_PROVIDER_TOOL_RESULT_CONTENT,
    name: call.name,
    role: 'tool',
    toolCallId: call.id,
  }));
  await reserve(minimumToolResultMessages);
  const minimumContinuationTokens = estimate(minimumToolResultMessages)(messages);
  if (minimumContinuationTokens > getProviderRequestLimit()) {
    throw new Error(
      `Agent 工具调用已占满模型上下文：完整续接协议预计至少 ${minimumContinuationTokens} token，`
      + `当前最多可使用 ${getProviderRequestLimit()} token；本轮未执行工具`,
    );
  }

  const toolTurnProgress: AgentToolTurnProgressEntry[] = [];
  for (const [callIndex, call] of toolCalls.entries()) {
    const remaining = minimumToolResultMessages.slice(callIndex);
    const futureMinimumResultMessages = remaining.slice(1);
    await reserve(remaining);
    const preExecutionMinimumTokens = estimate(remaining)(messages);
    if (preExecutionMinimumTokens > getProviderRequestLimit()) {
      throw new Error(
        `Agent Tool 结果没有足够的模型上下文预算：完整续接协议至少需要 `
        + `${preExecutionMinimumTokens} token，当前最多可使用 `
        + `${getProviderRequestLimit()} token；当前工具未执行`,
      );
    }
    let expectedActivationProjection: ReturnType<typeof projectActivation> | undefined;
    if (expectedActivationResult) {
      expectedActivationProjection = projectActivation(call, capabilities.activationContext(expectedActivationResult));
      const expectedActivationMessage: AgentProviderMessage = {
        content: expectedActivationProjection.content,
        name: call.name,
        role: 'tool',
        toolCallId: call.id,
      };
      const activationFit = await reserve([expectedActivationMessage, ...futureMinimumResultMessages]);
      if (!activationFit.fits) {
        throw new Error(
          `Agent Skill 完整说明无法放入当前模型上下文；当前 Skill 未激活`,
        );
      }
    }

    // Budget checks can run a model compaction; restore the tool handoff
    // before control dispatch or permission/preparation work starts.
    await update({
      currentStep: '准备执行工具',
      livePhase: { kind: 'tool-preparation' },
      status: 'running',
      updatedAt: now(),
    });
    const result = await dispatch(call, roundCapabilityView.availableBusinessToolNames, preExecutionMinimumTokens);
    capabilities.afterMutation(call, result);
    toolTurnProgress.push({ input: call.input, name: call.name, result });
    if (expectedActivationResult) capabilities.acceptActivation(result, expectedActivationResult);

    const completion = await appendRunResult(
      source, capabilities, context, progress, call, result, futureMinimumResultMessages, expectedActivationProjection,
    );
    // Each publication gates the next call. The last gates the next model
    // request, so let the run loop wait for the same store operation directly.
    if (!futureMinimumResultMessages.length) return { published: completion.published, toolTurnProgress };
    await completion.published;
  }
}
