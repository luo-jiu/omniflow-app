import { createAgentContextUsageLedger, type AgentContextRequest } from '../agent-context-usage-ledger';
import type { AgentContextUsageSnapshot } from '../../../../src/shared/agent/agent-context-usage';
import type { AgentChatRequest, AgentMemoryItem, AgentRunSnapshot } from '@/shared/agent/agent.types';
import { streamAIServiceProfile } from '../../aiServiceClient';
import { retryBufferedAgentTransport } from '../agent-transport-retry';
import type { AgentProviderMessage } from '../agent-provider-model';
import {
  appendAgentActiveToolResult,
  compactAgentActiveContextToFit,
  markAgentActiveToolResultsConsumed,
  type AgentActiveToolResultRecord,
} from '../agent-active-context';
import {
  AGENT_ACTIVE_CONTEXT_SUMMARY_MAX_CHARACTERS,
  AGENT_ACTIVE_CONTEXT_SUMMARY_MAX_OUTPUT_TOKENS,
  AGENT_ACTIVE_CONTEXT_SUMMARY_SYSTEM_PROMPT,
  buildAgentActiveContextSummaryPayload,
  normalizeAgentActiveContextSummary,
} from '../agent-active-context-summary';
import type { AgentContextManager } from '../agent-context-manager';
import { estimateAgentProviderTurnTokens, getAgentProviderRequestTokenLimit } from '../agent-context-projection';
import { buildAgentMemoryContextMessagesWithinBudget } from '../agent-memory-context';
import type { AgentRunUpdate } from '../agent-session-store';
import { now } from './run-helpers';
import type { FrozenRunModel } from './start-preflight';
import type { RunProgress } from './run-progress';

interface RunHistory {
  contextProjection: Awaited<ReturnType<AgentContextManager['prepare']>>;
  fallbackContextMessages: AgentProviderMessage[];
  recalledMemories: AgentMemoryItem[];
  continuationInstruction: string;
}

interface ContextOptions {
  input: Pick<AgentChatRequest, 'model' | 'userPrompt' | 'profileId'>;
  progress: Pick<RunProgress, 'reviewPending'>;
  signal: AbortSignal;
  update: (patch: AgentRunUpdate) => Promise<AgentRunSnapshot>;
}

export type RunContext = ReturnType<typeof createRunContext>;

// The projection, provider history and tool records must be compacted together.
// The plain fallback is a separate snapshot of the original filtered history.
export function createRunContext(
  { contextProjection, fallbackContextMessages, recalledMemories, continuationInstruction }: RunHistory,
  { contextBudget, windowSource, modelAdapter, runtimeConnection }: FrozenRunModel,
  { input, progress, signal, update }: ContextOptions,
) {
  const deepseekThinking = modelAdapter.deepseekThinking === true;
  const memoryContextMessages = buildAgentMemoryContextMessagesWithinBudget(
    recalledMemories,
    contextProjection.historyBudgetTokens - contextProjection.estimatedHistoryTokens,
    deepseekThinking,
  );
  const messages: AgentProviderMessage[] = [
    // 与协议降级共用启动时已按权限过滤、脱敏并计入预算的快照。
    ...(!modelAdapter.toolCalling ? fallbackContextMessages : []),
    ...memoryContextMessages,
    ...contextProjection.messages,
    ...(continuationInstruction ? [{ role: 'user' as const, content: continuationInstruction }] : []),
  ];
  const activeToolResults: AgentActiveToolResultRecord[] = [];
  const usageLedger = createAgentContextUsageLedger(contextBudget, windowSource);
  if (contextProjection.droppedMessageCount > 0) usageLedger.compacted();
  const getProviderRequestLimit = usageLedger.requestLimit;

  const reportRetry = async (attempt: number, maximum: number) => {
    signal.throwIfAborted();
    await update({
      currentStep: `正在重新连接 ${attempt}/${maximum}`, status: 'running', updatedAt: now(),
      livePhase: { kind: 'reconnecting', attempt, maximum },
    });
  };
  const publishContextUsage = async (
    request: AgentContextRequest,
    phase: AgentContextUsageSnapshot['phase'],
    preparingTools = false,
  ) => {
    if (signal.aborted) return;
    const updatedAt = now();
    await update({
      contextUsage: usageLedger.snapshot(request, phase, updatedAt),
      currentStep: preparingTools ? '准备执行工具' : progress.reviewPending ? '正在核对结果'
        : phase === 'before-request' ? '请求 AI 服务' : phase === 'after-response' ? '处理模型响应' : '准备工具续接',
      livePhase: { kind: preparingTools ? 'tool-preparation' : progress.reviewPending ? 'review'
        : phase === 'before-request' ? 'thinking' : phase === 'after-response' ? 'hidden' : 'tool-result' },
      status: 'running', updatedAt,
    });
  };
  const assertProviderTurnFitsObservedContext = (
    providerInput: AgentContextRequest,
    phase: string,
  ) => {
    const estimatedTokens = estimateAgentProviderTurnTokens(providerInput);
    const requestTokenLimit = getProviderRequestLimit();
    if (estimatedTokens > requestTokenLimit) {
      throw new Error(
        `${phase}超过模型上下文窗口：请求预计 ${estimatedTokens} token，`
        + `当前最多可使用 ${requestTokenLimit} token；已停止调用，未静默省略当前任务内容`,
      );
    }
    return estimatedTokens;
  };
  const plainMessages = messages.map(message => ({
    content: message.content,
    ...(message.role === 'user' && message.attachments?.length ? { attachments: message.attachments } : {}),
    role: message.role as 'user' | 'assistant',
  }));

  const summaryMaxOutputTokens = Math.min(AGENT_ACTIVE_CONTEXT_SUMMARY_MAX_OUTPUT_TOKENS, contextBudget.outputReserveTokens);
  const getSummaryRequestLimit = () => usageLedger.requestLimit(getAgentProviderRequestTokenLimit({
    ...contextBudget, outputReserveTokens: summaryMaxOutputTokens,
  }));
  const summaryTokens = (payload: string) => estimateAgentProviderTurnTokens({
    messages: [{ content: payload, role: 'user' }],
    systemPrompt: AGENT_ACTIVE_CONTEXT_SUMMARY_SYSTEM_PROMPT,
    tools: [],
  });
  const compactActiveContext = async (fitInput: {
    estimateTokens: (candidateMessages: readonly AgentProviderMessage[]) => number;
    preserveLatestToolResult?: boolean;
    requestTokenLimit: number;
  }) => compactAgentActiveContextToFit({
    ...fitInput,
    canSummarizeCandidate: candidate => {
      try {
        const payload = buildAgentActiveContextSummaryPayload({ candidate, userPrompt: input.userPrompt });
        return summaryTokens(payload) <= getSummaryRequestLimit();
      } catch { return false; }
    },
    onCompacted: () => usageLedger.compacted(),
    messages,
    summarize: async (candidate) => {
      const payload = buildAgentActiveContextSummaryPayload({
        candidate,
        userPrompt: input.userPrompt,
      });
      if (summaryTokens(payload) > getSummaryRequestLimit()) {
        throw new Error('Agent 当前 Run 语义压缩超过模型上下文，无法安全继续');
      }
      await update({
        currentStep: '整理当前任务上下文',
        livePhase: { kind: 'compaction' },
        status: 'running',
        updatedAt: now(),
      });
      const output = await retryBufferedAgentTransport(() => streamAIServiceProfile({
        maxOutputTokens: summaryMaxOutputTokens,
        messages: [{ content: payload, role: 'user' }],
        model: input.model,
        profileId: input.profileId,
        reasoningEffort: 'auto',
        systemPrompt: AGENT_ACTIVE_CONTEXT_SUMMARY_SYSTEM_PROMPT,
        temperature: 0,
      }, () => undefined, runtimeConnection, signal, {
        maxContentCharacters: AGENT_ACTIVE_CONTEXT_SUMMARY_MAX_CHARACTERS,
      }), signal, undefined, reportRetry);
      return normalizeAgentActiveContextSummary(output);
    },
    toolResults: activeToolResults,
  });

  return {
    messages, plainMessages, observeUsage: usageLedger.observe,
    consumeToolResults: () => markAgentActiveToolResultsConsumed(activeToolResults),
    appendToolResult(result: Omit<Parameters<typeof appendAgentActiveToolResult>[0], 'messages' | 'toolResults'>) {
      appendAgentActiveToolResult({ ...result, messages, toolResults: activeToolResults });
    },
    getProviderRequestLimit, reportRetry, publishContextUsage,
    assertProviderTurnFitsObservedContext, compactActiveContext,
  };
}
