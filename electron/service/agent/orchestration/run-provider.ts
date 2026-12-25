import { hydrateAgentAttachmentImages } from '../agent-attachment-runtime';
import type { AgentChatRequest, AgentRunSnapshot } from '@/shared/agent/agent.types';
import {
  type createAgentAssistantOutput,
  MAX_ASSISTANT_TURN_CHARACTERS,
  type openAgentAssistantTurn,
} from '../agent-assistant-output';
import { streamAgentProviderTurn } from '../agent-provider-client';
import { waitForAgentRetry } from '../agent-transport-retry';
import type { AgentProviderMessage, AgentProviderToolCall } from '../agent-provider-model';
import { deepSeekAssistantHistory, estimateAgentProviderTurnTokens } from '../agent-context-projection';
import type { AgentModelAdapter } from '../agent-model-adapter';
import { buildAgentFallbackSystemPrompt } from '../agent-prompt-assembler';
import type { AgentRunUpdate, AgentSessionStore } from '../agent-session-store';
import {
  isBuiltinComputerPrivateTextCall,
  projectAgentComputerTextInput,
  type AgentComputerTextAuditSourceResolver,
} from '../agent-tool-audit';
import { now } from './run-helpers';
import type { FrozenRunModel } from './start-preflight';
import type { CapabilityView, RunCapabilities } from './run-capabilities';
import type { RunContext } from './run-context';
import type { RunProgress } from './run-progress';

function isToolProtocolUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    /(tools?|functions?).*(unsupported|not supported|does not support|not support|unknown|unrecognized)/.test(message)
    || /(unsupported|not supported|does not support|not support|unknown|unrecognized).*(tools?|functions?)/.test(message)
  );
}

type ProviderTurn = Awaited<ReturnType<typeof streamAgentProviderTurn>>;

function recordAssistantTurn(
  turn: ProviderTurn,
  round: number,
  progress: Pick<RunProgress, 'claimId'>,
  modelAdapter: AgentModelAdapter,
  resolveComputerTextAuditSource: AgentComputerTextAuditSourceResolver,
  messages: AgentProviderMessage[],
) {
  const deepseekThinking = modelAdapter.deepseekThinking === true;
  if (!modelAdapter.toolCalling && turn.toolCalls.length) throw new Error('当前模型适配未开放 Tool Calling；未执行任何工具');
  const toolCalls = turn.toolCalls.map((call, callIndex) => ({
    ...call,
    id: progress.claimId(call.id, round, callIndex),
  }));
  if (deepseekThinking && toolCalls.length > 0 && turn.reasoningContent === undefined) {
    throw new Error('DeepSeek 未返回完整思考续接数据，已暂停工具调用');
  }
  const assistantMessage: AgentProviderMessage = {
    content: turn.content,
    role: 'assistant',
    ...(deepseekThinking && turn.reasoningContent !== undefined ? { reasoningContent: turn.reasoningContent } : {}),
    ...(toolCalls.length > 0 ? { toolCalls: toolCalls.map(call =>
      isBuiltinComputerPrivateTextCall(resolveComputerTextAuditSource(call.name), call.input)
        ? { ...call, input: projectAgentComputerTextInput(call.input), inputError: call.inputError ? '文字输入参数无效' : undefined }
        : call) } : {}),
  };
  messages.push(deepseekThinking && assistantMessage.reasoningContent === undefined
    ? deepSeekAssistantHistory(assistantMessage.content) : assistantMessage);
  return toolCalls;
}

interface ProviderOptions {
  providerMaxOutputTokens: number;
  input: Pick<AgentChatRequest, 'model' | 'profileId' | 'appContext' | 'ownerScope' | 'reasoningEffort'>;
  signal: AbortSignal;
  resolveComputerTextAuditSource: AgentComputerTextAuditSourceResolver;
}

interface AssistantTurnSink {
  output: ReturnType<typeof createAgentAssistantOutput>;
  startTurn: () => ReturnType<typeof openAgentAssistantTurn>;
  finishCommentary: AgentSessionStore['finishAssistantCommentary'];
  update: (patch: AgentRunUpdate) => Promise<AgentRunSnapshot>;
  sessionId: string;
}

type ProviderAction = 'retry' | 'review' | 'finish' | { toolCalls: AgentProviderToolCall[]; roundCapabilityView: CapabilityView };

// Start the progress write (or retry delay) in the response turn. The caller
// awaits that exact operation before accepting the answer so there is no extra
// cancellation window between a successful update and the final store write.
interface PendingTurn {
  ready: Promise<void>;
  accept: () => ProviderAction;
}

export function createRunProvider(
  { modelAdapter, runtimeConnection, frozenServiceTier }: FrozenRunModel,
  { input, signal, providerMaxOutputTokens, resolveComputerTextAuditSource }: ProviderOptions,
  { output, sessionId, update, startTurn, finishCommentary }: AssistantTurnSink,
  capabilities: Pick<RunCapabilities, 'view' | 'systemPrompt' | 'fallbackContextMessages' | 'perception'>,
  context: RunContext,
  progress: RunProgress,
) {
  const deepseekThinking = modelAdapter.deepseekThinking === true;
  const { messages, plainMessages, observeUsage, consumeToolResults, getProviderRequestLimit,
    compactActiveContext, assertProviderTurnFitsObservedContext, reportRetry, publishContextUsage } = context;
  const maxAssistantContentCharacters = Math.min(MAX_ASSISTANT_TURN_CHARACTERS, providerMaxOutputTokens * 4);

  const hydrate = (history: AgentProviderMessage[]) => hydrateAgentAttachmentImages(history, {
    ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId),
  }, sessionId);

  return async function requestTurn(round: number): Promise<PendingTurn> {
    const bufferTurn = progress.reviewPending || progress.shouldCheck(0);
    const roundCapabilityView = capabilities.view();
    await update({
      currentStep: progress.reviewPending ? '正在核对结果' : round === 0 ? '请求 AI 服务' : '根据工具结果继续思考',
      livePhase: { kind: progress.reviewPending ? 'review' : 'thinking' },
      status: 'running',
      updatedAt: now(),
    });
    output.start(await startTurn());
    const characterCountBeforeTurn = output.characters;
    let turn: ProviderTurn;
    try {
      const systemPrompt = capabilities.systemPrompt(roundCapabilityView);
      const providerTurnInput = {
        serviceTier: frozenServiceTier,
        modelAdapter,
        ...(deepseekThinking ? { deepseekThinking: true } : {}),
        maxOutputTokens: providerMaxOutputTokens,
        messages,
        model: input.model,
        reasoningEffort: input.reasoningEffort,
        systemPrompt,
        tools: roundCapabilityView.providerTools,
      };
      await compactActiveContext({
        estimateTokens: candidateMessages => estimateAgentProviderTurnTokens({
          ...providerTurnInput,
          messages: [...candidateMessages],
        }),
        requestTokenLimit: getProviderRequestLimit(),
      });
      assertProviderTurnFitsObservedContext(
        providerTurnInput,
        round === 0 ? '当前 Agent 请求' : `Agent 第 ${round + 1} 轮工具续接请求`,
      );
      await publishContextUsage(providerTurnInput, 'before-request');
      const multimodalMessages = await hydrate(providerTurnInput.messages);
      signal.throwIfAborted();
      turn = await streamAgentProviderTurn(runtimeConnection, { ...providerTurnInput, messages: multimodalMessages }, (delta) => {
        if (!bufferTurn) output.append(delta);
      }, signal, {
        maxAssistantContentCharacters,
      }, {
        bufferOutput: bufferTurn,
        onRetry: reportRetry,
      });
      observeUsage(providerTurnInput, turn.usage);
    } catch (error) {
      const recovery = progress.resumeInterruptedRead(error, signal.aborted, output.characters > characterCountBeforeTurn);
      if (recovery) {
        const partial = output.close();
        const notice = '\n\n[本段模型响应因连接中断而未完成，运行时正在续接；本段未执行任何新工具。]';
        const interruptedContent = partial.content + notice;
        output.finish(await finishCommentary({
          id: partial.id, expectedRevision: partial.expectedRevision,
          content: interruptedContent, now: now(),
        }));
        messages.push(deepseekThinking ? deepSeekAssistantHistory(interruptedContent)
          : { role: 'assistant', content: interruptedContent }, { role: 'user', content:
          '[OmniFlow runtime recovery] 上一轮模型输出连接中断，未完成的工具参数已丢弃且没有执行。已有成功工具结果仍有效。请继续原任务，不重复此前成功操作，不把中断片段当作已验证事实；当前权限不变。' });
        return {
          ready: waitForAgentRetry(recovery, signal, { maximum: 2, onRetry: reportRetry }),
          accept: () => 'retry',
        };
      }
      if (
        round !== 0
        || output.characters !== characterCountBeforeTurn
        || !modelAdapter.toolCalling
        || !isToolProtocolUnsupported(error)
      ) {
        throw error;
      }
      const fallbackInput = {
        serviceTier: frozenServiceTier,
        modelAdapter,
        ...(deepseekThinking ? { deepseekThinking: true } : {}),
        maxOutputTokens: providerMaxOutputTokens,
        messages: [...capabilities.fallbackContextMessages, ...plainMessages],
        model: input.model,
        profileId: input.profileId,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: buildAgentFallbackSystemPrompt(input.appContext, capabilities.perception, modelAdapter),
      };
      assertProviderTurnFitsObservedContext(
        { ...fallbackInput, tools: [] },
        '当前 Agent 兼容模式请求',
      );
      const fallbackRequest = { ...fallbackInput, tools: [] };
      await publishContextUsage(fallbackRequest, 'before-request');
      const fallbackMessages = await hydrate(fallbackRequest.messages);
      signal.throwIfAborted();
      const fallbackResponse = await streamAgentProviderTurn(runtimeConnection, { ...fallbackRequest, messages: fallbackMessages }, (delta) => {
        output.append(delta);
      }, signal, {
        maxAssistantContentCharacters,
      });
      observeUsage(fallbackRequest, fallbackResponse.usage);
      return {
        ready: publishContextUsage({ ...fallbackRequest, messages: [...fallbackRequest.messages,
          { role: 'assistant', content: fallbackResponse.content }] }, 'after-response'),
        accept: () => 'finish',
      };
    }

    consumeToolResults();
    const toolCalls = recordAssistantTurn(turn, round, progress, modelAdapter, resolveComputerTextAuditSource, messages);
    const ready = publishContextUsage({
      messages, systemPrompt: capabilities.systemPrompt(roundCapabilityView), tools: roundCapabilityView.providerTools,
    }, 'after-response', toolCalls.length > 0);
    return {
      ready,
      accept() {
        signal.throwIfAborted();
        const checkCompletion = progress.shouldCheck(toolCalls.length);
        if (bufferTurn) {
          // A candidate stays in model context until the review turn.
          if (checkCompletion) output.countHiddenCandidate(turn.content);
          else output.append(turn.content);
        }
        progress.finishReview();
        if (checkCompletion) return 'review';
        return toolCalls.length ? { toolCalls, roundCapabilityView } : 'finish';
      },
    };
  };
}
