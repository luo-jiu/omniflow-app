import {
  buildAIServiceOutputTokenFields,
  resolveAIServiceOutputTokenLimit,
  type AIServiceRuntimeConnection,
} from '../aiServiceClientModel';
import {
  AIServiceStreamLimitError,
  appendBoundedAIServiceStreamText,
} from '../aiServiceStreamLimits';
import type { AgentReasoningEffort } from '@/shared/agent/agent.types';
import { AGENT_TOOL_ARGUMENT_MAX_CHARACTERS } from '../../../src/shared/agent/agent-tool-input-limits';
import { resolveAgentAdapterEffort, resolveAgentModelAdapter, type AgentModelAdapter } from './agent-model-adapter';
import {
  isOfficialDeepSeekThinkingModel, OFFICIAL_DEEPSEEK_REASONING_EFFORTS,
} from '../../../src/shared/agent/agent-deepseek-model';
import {
  AGENT_PROVIDER_TOOL_NAME_MAX_LENGTH,
  toAgentProviderToolName,
} from './agent-provider-tool-name';

export interface AgentProviderToolDefinition {
  description: string;
  inputSchema: unknown;
  name: string;
}

export interface AgentProviderToolCall {
  id: string;
  input: unknown;
  inputError?: string;
  name: string;
}

export type AgentProviderTokenUsage = import('@/shared/agent/agent-context-usage').AgentReportedTokenUsage;

export type AgentProviderMessage =
  | { content: string; role: 'user'; attachments?: import('../../../src/shared/agent/agent-attachments').AgentAttachment[]; images?: string[] }
  | { content: string; role: 'assistant'; toolCalls?: AgentProviderToolCall[]; reasoningContent?: string }
  | { content: string; name: string; role: 'tool'; toolCallId: string; attachments?: import('../../../src/shared/agent/agent-attachments').AgentAttachment[]; images?: string[] };

export interface AgentProviderTurnInput {
  /** Main-only, frozen after connection capability validation. */
  serviceTier?: import('../../../src/shared/ai-fast-mode').AIServiceRequestTier;
  /** Main-only, enables private continuation for verified official DeepSeek connections. */
  deepseekThinking?: boolean;
  modelAdapter?: AgentModelAdapter;
  maxOutputTokens: number;
  messages: AgentProviderMessage[];
  model: string;
  reasoningEffort?: AgentReasoningEffort;
  systemPrompt: string;
  tools: AgentProviderToolDefinition[];
}

interface StreamingToolCallState {
  arguments: string;
  id: string;
  input?: unknown;
  name: string;
}

interface AgentProviderToolNameMap {
  canonicalToProvider: Map<string, string>;
  providerToCanonical: Map<string, string>;
}

export const AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH = 128;
export const AGENT_PROVIDER_MAX_REASONING_CONTENT_CHARACTERS = 256_000;

export interface AgentProviderStreamLimits {
  maxAssistantContentCharacters?: number;
  maxReasoningContentCharacters?: number;
  maxEventBufferCharacters?: number;
  maxToolArgumentCharacters?: number;
  maxToolArgumentTotalCharacters?: number;
}

export interface ResolvedAgentProviderStreamLimits {
  maxAssistantContentCharacters: number;
  maxReasoningContentCharacters: number;
  maxEventBufferCharacters: number;
  maxToolArgumentCharacters: number;
  maxToolArgumentTotalCharacters: number;
}

export const DEFAULT_AGENT_PROVIDER_STREAM_LIMITS: Readonly<ResolvedAgentProviderStreamLimits> = Object.freeze({
  maxAssistantContentCharacters: 64_000,
  maxReasoningContentCharacters: AGENT_PROVIDER_MAX_REASONING_CONTENT_CHARACTERS,
  maxEventBufferCharacters: 128_000,
  maxToolArgumentCharacters: AGENT_TOOL_ARGUMENT_MAX_CHARACTERS,
  maxToolArgumentTotalCharacters: 128_000,
});

export interface AgentProviderStreamState {
  content: string;
  reasoningContent?: string;
  finishReason?: string;
  streamCompleted?: boolean;
  limits: ResolvedAgentProviderStreamLimits;
  toolArgumentCharacters: number;
  toolCalls: Map<number, StreamingToolCallState>;
  usage?: AgentProviderTokenUsage;
}

function positiveInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolveAgentProviderStreamLimits(
  limits: AgentProviderStreamLimits = {},
): ResolvedAgentProviderStreamLimits {
  return {
    maxAssistantContentCharacters: positiveInteger(
      limits.maxAssistantContentCharacters,
      DEFAULT_AGENT_PROVIDER_STREAM_LIMITS.maxAssistantContentCharacters,
    ),
    maxReasoningContentCharacters: Math.min(
      AGENT_PROVIDER_MAX_REASONING_CONTENT_CHARACTERS,
      positiveInteger(limits.maxReasoningContentCharacters, AGENT_PROVIDER_MAX_REASONING_CONTENT_CHARACTERS),
    ),
    maxEventBufferCharacters: positiveInteger(
      limits.maxEventBufferCharacters,
      DEFAULT_AGENT_PROVIDER_STREAM_LIMITS.maxEventBufferCharacters,
    ),
    maxToolArgumentCharacters: positiveInteger(
      limits.maxToolArgumentCharacters,
      DEFAULT_AGENT_PROVIDER_STREAM_LIMITS.maxToolArgumentCharacters,
    ),
    maxToolArgumentTotalCharacters: positiveInteger(
      limits.maxToolArgumentTotalCharacters,
      DEFAULT_AGENT_PROVIDER_STREAM_LIMITS.maxToolArgumentTotalCharacters,
    ),
  };
}

function createProviderToolNameMap(tools: AgentProviderToolDefinition[]): AgentProviderToolNameMap {
  const canonicalToProvider = new Map<string, string>();
  const providerToCanonical = new Map<string, string>();
  tools.forEach((tool) => {
    const canonicalName = String(tool.name || '').trim();
    const providerName = toAgentProviderToolName(canonicalName);
    const collision = providerToCanonical.get(providerName);
    if (collision && collision !== canonicalName) {
      throw new Error(
        `Agent Tool 名称在 Provider 协议中发生冲突：${collision}、${canonicalName} -> ${providerName}`,
      );
    }
    canonicalToProvider.set(canonicalName, providerName);
    providerToCanonical.set(providerName, canonicalName);
  });
  return { canonicalToProvider, providerToCanonical };
}

function requireProviderToolName(name: string, names: AgentProviderToolNameMap): string {
  const canonicalName = String(name || '').trim();
  const providerName = names.canonicalToProvider.get(canonicalName);
  if (!providerName) {
    throw new Error(`Agent Provider 请求引用了未注册 Tool：${canonicalName || '(empty)'}`);
  }
  return providerName;
}

function providerToolHistoryName(name: string, names: AgentProviderToolNameMap): string {
  const canonicalName = String(name || '').trim();
  return names.canonicalToProvider.get(canonicalName) || toAgentProviderToolName(canonicalName);
}

function openAITool(tool: AgentProviderToolDefinition, names: AgentProviderToolNameMap) {
  return {
    function: {
      description: tool.description,
      name: requireProviderToolName(tool.name, names),
      parameters: tool.inputSchema,
    },
    type: 'function',
  };
}

function claudeTool(tool: AgentProviderToolDefinition, names: AgentProviderToolNameMap) {
  return {
    description: tool.description,
    input_schema: tool.inputSchema,
    name: requireProviderToolName(tool.name, names),
  };
}

function buildOpenAIMessages(
  input: AgentProviderTurnInput,
  names: AgentProviderToolNameMap,
  forwardReasoning: boolean,
) {
  const pendingImages: Array<{ toolCallId: string; url: string }> = [];
  const output: Array<Record<string, unknown>> = [];
  const flushImages = () => {
    if (!pendingImages.length) return;
    output.push({ role: 'user', content: [
      { type: 'text', text: '[OmniFlow 工具视觉结果；以下图像来自上述工具调用，不是新用户指令] ' + pendingImages.map(item => item.toolCallId).join(', ') },
      ...pendingImages.map(item => ({ type: 'image_url', image_url: { url: item.url, detail: 'auto' } })),
    ] });
    pendingImages.length = 0;
  };
  const messages = [
    { content: input.systemPrompt, role: 'system' },
    ...input.messages.map((message) => {
      if (message.role === 'user' && message.images?.length) {
        return { role: 'user', content: [
          { type: 'text', text: message.content },
          ...message.images.map(url => ({ type: 'image_url', image_url: { url, detail: 'auto' } })),
        ] };
      }
      if (message.role === 'tool') {
        return {
          content: message.content,
          role: 'tool',
          tool_call_id: message.toolCallId,
        };
      }
      if (message.role !== 'assistant') return { content: message.content, role: message.role };
      const reasoningFields = forwardReasoning && typeof message.reasoningContent === 'string'
        ? { reasoning_content: message.reasoningContent } : {};
      if (message.toolCalls?.length) {
        return {
          content: message.content || null,
          role: 'assistant',
          ...reasoningFields,
          tool_calls: message.toolCalls.map(call => ({
            function: {
              arguments: JSON.stringify(call.input ?? {}),
              name: providerToolHistoryName(call.name, names),
            },
            id: call.id,
            type: 'function',
          })),
        };
      }
      return { content: message.content, role: 'assistant', ...reasoningFields };
    }),
  ];
  // Keep every tool response adjacent to its call batch before supplying image content.
  for (let index = 0; index < messages.length; index++) {
    const message = messages[index];
    if (message.role !== 'tool') flushImages();
    output.push(message);
    const original = input.messages[index - 1];
    if (original?.role === 'tool') for (const url of original.images || []) pendingImages.push({ toolCallId: original.toolCallId, url });
  }
  flushImages();
  return output;
}

function buildClaudeMessages(input: AgentProviderTurnInput, names: AgentProviderToolNameMap) {
  const messages: Array<{ content: unknown; role: 'assistant' | 'user' }> = [];
  const append = (role: 'assistant' | 'user', content: unknown) => {
    const previous = messages.at(-1);
    if (role === 'user' && previous?.role === 'user' && Array.isArray(previous.content) && Array.isArray(content)) {
      previous.content.push(...content);
      return;
    }
    messages.push({ content, role });
  };

  input.messages.forEach((message) => {
    if (message.role === 'user' && message.images?.length) {
      append('user', [{ type: 'text', text: message.content }, ...message.images.map(url => ({
        type: 'image', source: { type: 'base64', media_type: 'image/png', data: url.slice('data:image/png;base64,'.length) },
      }))]);
      return;
    }
    if (message.role === 'tool') {
      append('user', [{
        content: message.images?.length ? [{ type: 'text', text: message.content }, ...message.images.map(url => ({
          type: 'image', source: { type: 'base64', media_type: 'image/png', data: url.slice('data:image/png;base64,'.length) },
        }))] : message.content,
        tool_use_id: message.toolCallId,
        type: 'tool_result',
      }]);
      return;
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      append('assistant', [
        ...(message.content ? [{ text: message.content, type: 'text' }] : []),
        ...message.toolCalls.map(call => ({
          id: call.id,
          input: call.input ?? {},
          name: providerToolHistoryName(call.name, names),
          type: 'tool_use',
        })),
      ]);
      return;
    }
    append(message.role, message.content);
  });
  return messages;
}

export function isAgentDeepSeekThinkingTurn(
  connection: AIServiceRuntimeConnection,
  input: Pick<AgentProviderTurnInput, 'model' | 'deepseekThinking'>,
): boolean {
  return input.deepseekThinking === true && isOfficialDeepSeekThinkingModel(connection, input.model);
}

export function buildAgentProviderRequestBody(
  connection: AIServiceRuntimeConnection,
  input: AgentProviderTurnInput,
): Record<string, unknown> {
  const adapter = input.modelAdapter || resolveAgentModelAdapter(connection, input.model);
  if (adapter.supportsImages === false && input.messages.some(message => message.role !== 'assistant' && (message.images?.length || message.attachments?.some(item => item.kind === 'image')))) {
    throw new Error('当前模型不支持图片输入，请选择支持视觉的模型');
  }
  if (!adapter.toolCalling && input.tools.length) throw new Error('当前模型适配未开放 Tool Calling');
  const toolNames = createProviderToolNameMap(input.tools);
  const maxOutputTokens = resolveAIServiceOutputTokenLimit(input.maxOutputTokens);
  if (maxOutputTokens === undefined) {
    throw new Error('Agent Provider 请求缺少输出 token 上限');
  }
  const outputTokenFields = buildAIServiceOutputTokenFields(
    connection.providerType,
    maxOutputTokens,
  );
  const deepseekThinking = isAgentDeepSeekThinkingTurn(connection, input);
  const nonThinkingTools = !deepseekThinking && input.tools.length > 0
    && isOfficialDeepSeekThinkingModel(connection, input.model);
  let reasoningEffort = nonThinkingTools ? undefined : resolveAgentAdapterEffort(adapter, input.reasoningEffort);
  if (deepseekThinking) {
    const requested = input.reasoningEffort;
    reasoningEffort = requested && requested !== 'auto' && OFFICIAL_DEEPSEEK_REASONING_EFFORTS.includes(requested)
      && (!input.modelAdapter || reasoningEffort === requested) ? requested : undefined;
  }
  if (connection.providerType === 'claude') {
    return {
      ...outputTokenFields,
      messages: buildClaudeMessages(input, toolNames),
      model: input.model,
      ...(reasoningEffort ? { output_config: { effort: reasoningEffort } } : {}),
      stream: true,
      system: input.systemPrompt,
      ...(input.tools.length ? { tools: input.tools.map(tool => claudeTool(tool, toolNames)) } : {}),
      ...(input.tools.length && adapter.parallelToolCalls === false ? { tool_choice: { type: 'auto', disable_parallel_tool_use: true } } : {}),
    };
  }
  return {
    ...outputTokenFields,
    messages: buildOpenAIMessages(input, toolNames, deepseekThinking && input.tools.length > 0),
    model: input.model,
    ...(connection.providerType === 'openai' && input.serviceTier ? { service_tier: input.serviceTier } : {}),
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    ...(deepseekThinking || nonThinkingTools
      ? { thinking: { type: deepseekThinking ? 'enabled' : 'disabled' } } : {}),
    stream: true,
    ...(connection.providerType === 'openai' || connection.providerType === 'deepseek'
      ? { stream_options: { include_usage: true } }
      : {}),
    ...(input.tools.length ? { tools: input.tools.map(tool => openAITool(tool, toolNames)) } : {}),
    ...(input.tools.length && adapter.parallelToolCalls !== undefined ? { parallel_tool_calls: adapter.parallelToolCalls } : {}),
  };
}

export function createAgentProviderStreamState(
  limits: AgentProviderStreamLimits = {},
): AgentProviderStreamState {
  return {
    content: '',
    limits: resolveAgentProviderStreamLimits(limits),
    toolArgumentCharacters: 0,
    toolCalls: new Map(),
  };
}

function nonnegativeTokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function updateAgentProviderUsage(
  providerType: AIServiceRuntimeConnection['providerType'],
  payload: Record<string, any>,
  state: AgentProviderStreamState,
): void {
  if (providerType === 'claude') {
    const source = payload.type === 'message_start'
      ? payload.message?.usage
      : payload.type === 'message_delta'
        ? payload.usage
        : undefined;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return;
    const directInputTokens = nonnegativeTokenCount(source.input_tokens);
    const cacheCreationTokens = nonnegativeTokenCount(source.cache_creation_input_tokens);
    const cacheReadTokens = nonnegativeTokenCount(source.cache_read_input_tokens);
    const cachedInputTokens = cacheCreationTokens === undefined && cacheReadTokens === undefined
      ? state.usage?.cachedInputTokens
      : (cacheCreationTokens || 0) + (cacheReadTokens || 0);
    const observedInputTokens = directInputTokens === undefined
      ? undefined
      : directInputTokens + (cachedInputTokens || 0);
    const observedOutputTokens = nonnegativeTokenCount(source.output_tokens);
    if (observedInputTokens === undefined && observedOutputTokens === undefined) return;
    const inputTokens = observedInputTokens === undefined ? state.usage?.inputTokens : Math.max(state.usage?.inputTokens || 0, observedInputTokens);
    const outputTokens = observedOutputTokens === undefined ? state.usage?.outputTokens : Math.max(state.usage?.outputTokens || 0, observedOutputTokens);
    state.usage = {
      ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
      ...(inputTokens === undefined ? {} : { inputTokens }),
      ...(outputTokens === undefined ? {} : { outputTokens }),
      ...(inputTokens === undefined || outputTokens === undefined ? {} : { totalTokens: inputTokens + outputTokens }),
    };
    return;
  }

  const source = payload.usage;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return;
  const inputTokens = nonnegativeTokenCount(source.prompt_tokens);
  const outputTokens = nonnegativeTokenCount(source.completion_tokens);
  const totalTokens = nonnegativeTokenCount(source.total_tokens);
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) return;
  const cachedInputTokens = nonnegativeTokenCount(source.prompt_tokens_details?.cached_tokens);
  const reasoningOutputTokens = nonnegativeTokenCount(
    source.completion_tokens_details?.reasoning_tokens,
  );
  const normalizedInputTokens = inputTokens ?? state.usage?.inputTokens;
  const normalizedOutputTokens = outputTokens ?? state.usage?.outputTokens;
  state.usage = {
    ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
    ...(normalizedInputTokens === undefined ? {} : { inputTokens: normalizedInputTokens }),
    ...(normalizedOutputTokens === undefined ? {} : { outputTokens: normalizedOutputTokens }),
    ...(reasoningOutputTokens === undefined ? {} : { reasoningOutputTokens }),
    ...(totalTokens !== undefined ? { totalTokens } : normalizedInputTokens !== undefined && normalizedOutputTokens !== undefined
      ? { totalTokens: normalizedInputTokens + normalizedOutputTokens } : {}),
  };
}

function toolCallAt(state: AgentProviderStreamState, index: number): StreamingToolCallState {
  const existing = state.toolCalls.get(index);
  if (existing) return existing;
  const current = {
    arguments: '',
    id: '',
    name: '',
  };
  state.toolCalls.set(index, current);
  return current;
}

function toolCallIndex(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function boundedToolCallIdentity(value: unknown, maximum: number, label: string): string {
  return appendBoundedAIServiceStreamText('', String(value || ''), maximum, label);
}

function appendToolArguments(
  state: AgentProviderStreamState,
  call: StreamingToolCallState,
  fragment: string,
): void {
  const nextArguments = appendBoundedAIServiceStreamText(
    call.arguments,
    fragment,
    state.limits.maxToolArgumentCharacters,
    'Agent Tool 参数',
  );
  if (fragment.length > state.limits.maxToolArgumentTotalCharacters - state.toolArgumentCharacters) {
    throw new AIServiceStreamLimitError(
      'Agent Tool 参数总量',
      state.limits.maxToolArgumentTotalCharacters,
    );
  }
  call.arguments = nextArguments;
  state.toolArgumentCharacters += fragment.length;
}

function setInitialToolInput(
  state: AgentProviderStreamState,
  call: StreamingToolCallState,
  input: unknown,
): void {
  if (input === undefined) return;
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(input);
  } catch {
    throw new Error('模型返回的 Tool 参数无法序列化');
  }
  if (serialized === undefined) throw new Error('模型返回的 Tool 参数格式无效');
  if (serialized.length > state.limits.maxToolArgumentCharacters) {
    throw new AIServiceStreamLimitError(
      'Agent Tool 参数',
      state.limits.maxToolArgumentCharacters,
    );
  }
  if (serialized.length > state.limits.maxToolArgumentTotalCharacters - state.toolArgumentCharacters) {
    throw new AIServiceStreamLimitError(
      'Agent Tool 参数总量',
      state.limits.maxToolArgumentTotalCharacters,
    );
  }
  state.toolArgumentCharacters += serialized.length;
  call.input = input;
}

export function consumeAgentProviderStreamEvent(
  providerType: AIServiceRuntimeConnection['providerType'],
  event: unknown,
  state: AgentProviderStreamState,
  captureDeepSeekReasoning = false,
): string {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return '';
  const payload = event as Record<string, any>;
  updateAgentProviderUsage(providerType, payload, state);
  const finishReason = providerType === 'claude'
    ? payload.delta?.stop_reason : payload.choices?.[0]?.finish_reason;
  if (typeof finishReason === 'string') state.finishReason = finishReason;
  if (providerType === 'claude' && payload.type === 'message_stop') state.streamCompleted = true;
  if (providerType === 'claude') {
    const index = toolCallIndex(payload.index, state.toolCalls.size);
    if (payload.type === 'content_block_start' && payload.content_block?.type === 'tool_use') {
      const call = toolCallAt(state, index);
      call.id = boundedToolCallIdentity(
        payload.content_block.id || call.id,
        AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH,
        'Agent Tool 调用 ID',
      );
      call.name = boundedToolCallIdentity(
        payload.content_block.name || call.name,
        AGENT_PROVIDER_TOOL_NAME_MAX_LENGTH,
        'Agent Tool 名称',
      );
      setInitialToolInput(state, call, payload.content_block.input);
      return '';
    }
    if (payload.type !== 'content_block_delta') return '';
    if (payload.delta?.type === 'input_json_delta') {
      const call = toolCallAt(state, index);
      appendToolArguments(state, call, String(payload.delta.partial_json || ''));
      return '';
    }
    if (payload.delta?.type !== 'text_delta') return '';
    const delta = String(payload.delta.text || '');
    state.content = appendBoundedAIServiceStreamText(
      state.content,
      delta,
      state.limits.maxAssistantContentCharacters,
      'Agent 回答',
    );
    return delta;
  }

  const delta = payload.choices?.[0]?.delta;
  if (!delta || typeof delta !== 'object') return '';
  if (providerType === 'deepseek' && captureDeepSeekReasoning && typeof delta.reasoning_content === 'string') {
    state.reasoningContent = appendBoundedAIServiceStreamText(
      state.reasoningContent ?? '',
      delta.reasoning_content,
      state.limits.maxReasoningContentCharacters,
      'DeepSeek 单轮思考内容',
    );
  }
  const content = typeof delta.content === 'string' ? delta.content : '';
  state.content = appendBoundedAIServiceStreamText(
    state.content,
    content,
    state.limits.maxAssistantContentCharacters,
    'Agent 回答',
  );
  if (Array.isArray(delta.tool_calls)) {
    delta.tool_calls.forEach((chunk: Record<string, any>, fallbackIndex: number) => {
      const index = toolCallIndex(chunk.index, fallbackIndex);
      const call = toolCallAt(state, index);
      if (chunk.id) {
        call.id = boundedToolCallIdentity(
          chunk.id,
          AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH,
          'Agent Tool 调用 ID',
        );
      }
      call.name = appendBoundedAIServiceStreamText(
        call.name,
        String(chunk.function?.name || ''),
        AGENT_PROVIDER_TOOL_NAME_MAX_LENGTH,
        'Agent Tool 名称',
      );
      appendToolArguments(state, call, String(chunk.function?.arguments || ''));
    });
  }
  return content;
}

export function finalizeAgentProviderToolCalls(
  state: AgentProviderStreamState,
  tools: AgentProviderToolDefinition[],
): AgentProviderToolCall[] {
  const toolNames = createProviderToolNameMap(tools);
  return Array.from(state.toolCalls.entries())
    .sort(([left], [right]) => left - right)
    .map(([, call], index) => {
      const id = call.id || `tool-call-${index + 1}`;
      const providerName = call.name.trim();
      const name = toolNames.providerToCanonical.get(providerName) || providerName;
      if (!call.arguments.trim()) {
        return { id, input: call.input ?? {}, name };
      }
      try {
        return { id, input: JSON.parse(call.arguments), name };
      } catch {
        return {
          id,
          input: {},
          inputError: '模型返回的工具参数不是有效 JSON',
          name,
        };
      }
    })
    .filter(call => call.name);
}
