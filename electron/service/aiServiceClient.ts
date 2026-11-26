import { net } from 'electron'
import { aiServiceModelDiscoveryCache } from './aiServiceModelDiscoveryCache'
import { normalizeAIServiceReasoningEffort } from '../../src/shared/ai-model-catalog'
import { normalizeAIServiceFastMode, type AIServiceModelCapabilities, type AIServiceRequestTier } from '../../src/shared/ai-fast-mode'
import { getAIServiceFastTier } from './aiServiceFastMode'
import type {
  AIServiceChatCompletionInput,
  AIServiceCompletionInput,
} from '@/features/ai-services/ai-service.types'
import {
  getActiveAIServiceRuntimeProfile,
  getAIServiceRuntimeProfile,
} from './aiServiceStore'
import {
  buildAIServiceCompletionRequest,
  buildAIServiceStreamingChatRequest,
  buildAIServiceModelsRequest,
  resolveAIServiceOutputTokenLimit,
  extractAIServiceCompletionText,
  extractAIServiceErrorMessage,
  extractAIServiceModelIds,
  extractAIServiceStreamDelta,
  type AIServiceRequestSpec,
  type AIServiceRuntimeConnection,
} from './aiServiceClientModel'
import {
  AI_SERVICE_HTTP_BODY_LIMITS,
  appendBoundedAIServiceStreamText,
  readBoundedAIServiceResponseText,
  resolveAIServiceStreamLimits,
  type AIServiceStreamLimits,
  type ResolvedAIServiceStreamLimits,
} from './aiServiceStreamLimits'

const MODEL_DISCOVERY_PROVIDER_LABELS: Record<AIServiceRuntimeConnection['providerType'], string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  claude: 'Claude',
  local: 'Local',
}

async function requestJson(
  spec: AIServiceRequestSpec,
  fallbackError: string,
  signal?: AbortSignal,
  modelDiscoveryProvider?: AIServiceRuntimeConnection['providerType'],
) {
  const response = await net.fetch(spec.url, {
    body: spec.body,
    headers: spec.headers,
    method: spec.method,
    signal,
  })
  if (modelDiscoveryProvider && (response.status === 401 || response.status === 403)) {
    // An authentication error body can echo connection or credential details.
    await response.body?.cancel().catch(() => undefined)
    const provider = MODEL_DISCOVERY_PROVIDER_LABELS[modelDiscoveryProvider]
    throw new Error(`${provider} 鉴权失败（HTTP ${response.status}），请在 AI 服务配置中更新有效的 API Key`)
  }
  const text = await readBoundedAIServiceResponseText(
    response,
    response.ok ? AI_SERVICE_HTTP_BODY_LIMITS.jsonBytes : AI_SERVICE_HTTP_BODY_LIMITS.errorBytes,
    response.ok ? 'AI 服务响应' : 'AI 服务错误响应',
  )
  let body: unknown = text
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }
  if (!response.ok) {
    throw new Error(extractAIServiceErrorMessage(body, fallbackError))
  }
  return body
}

function normalizeTemperature(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return undefined
  return Math.max(0, Math.min(2, parsed))
}

const pendingModelLists = new Map<string, Promise<string[]>>()

export function getActiveAIServiceModelCapabilities(model: string): AIServiceModelCapabilities {
  if (typeof model !== 'string' || !model.trim() || model.length > 200) throw new Error('模型名称无效')
  const profile = getActiveAIServiceRuntimeProfile()
  const modelId = model.trim()
  return { profileId: profile.id, profileUpdatedAt: profile.configurationRevision, model: modelId,
    fastMode: getAIServiceFastTier(profile, modelId) !== undefined }
}

export async function listActiveAIServiceModels(options?: { forceRefresh?: boolean }): Promise<string[]> {
  const profile = getActiveAIServiceRuntimeProfile()
  const cached = aiServiceModelDiscoveryCache.read(profile)
  const sortedIds = (models: ReadonlyMap<string, unknown>) => (
    [...models.keys()].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
  )
  if (options?.forceRefresh !== true && cached && cached.expiresAt > Date.now()) {
    return sortedIds(cached.models)
  }
  const discovery = aiServiceModelDiscoveryCache.begin(profile)
  const previous = pendingModelLists.get(discovery.connectionKey)
  if (options?.forceRefresh !== true && previous) return previous
  const pending = (async () => {
    const body = await requestJson(
      buildAIServiceModelsRequest(profile), '获取模型列表失败', AbortSignal.timeout(10_000),
      profile.providerType,
    )
    const snapshot = aiServiceModelDiscoveryCache.publish(discovery, body)
    return snapshot ? sortedIds(snapshot.models) : extractAIServiceModelIds(body)
  })()
  pendingModelLists.set(discovery.connectionKey, pending)
  try {
    return await pending
  } finally {
    if (pendingModelLists.get(discovery.connectionKey) === pending) {
      pendingModelLists.delete(discovery.connectionKey)
    }
  }
}

export async function completeWithAIServiceProfile(
  input: AIServiceCompletionInput,
  runtimeConnection?: AIServiceRuntimeConnection,
  signal?: AbortSignal,
  resolveFrozenRequestTier?: (model: string, fastMode: unknown) => AIServiceRequestTier | undefined,
): Promise<string> {
  const normalized: AIServiceCompletionInput = {
    fastMode: normalizeAIServiceFastMode(input?.fastMode),
    model: String(input?.model || '').trim(),
    profileId: String(input?.profileId || '').trim(),
    reasoningEffort: normalizeAIServiceReasoningEffort(input?.reasoningEffort),
    systemPrompt: String(input?.systemPrompt || ''),
    temperature: normalizeTemperature(input?.temperature),
    userPrompt: String(input?.userPrompt || ''),
  }
  if (!normalized.model) throw new Error('请先选择模型')
  if (!normalized.profileId) throw new Error('请先启用 AI 服务配置')
  if (!normalized.userPrompt.trim()) throw new Error('请求内容不能为空')
  if (normalized.model.length > 200) throw new Error('模型名称过长')
  if (normalized.systemPrompt.length + normalized.userPrompt.length > 1_000_000) {
    throw new Error('请求内容过长')
  }

  const profile = runtimeConnection || getAIServiceRuntimeProfile(normalized.profileId)
  const body = await requestJson(
    buildAIServiceCompletionRequest(profile, normalized, resolveFrozenRequestTier
      ? { serviceTier: resolveFrozenRequestTier(normalized.model, normalized.fastMode) } : undefined),
    'AI 请求失败',
    signal,
  )
  const content = extractAIServiceCompletionText(profile.providerType, body)
  if (!content) throw new Error('模型未返回可用内容')
  return content
}

function normalizeChatInput(input: AIServiceChatCompletionInput): AIServiceChatCompletionInput {
  return {
    fastMode: normalizeAIServiceFastMode(input?.fastMode),
    maxOutputTokens: resolveAIServiceOutputTokenLimit(input?.maxOutputTokens),
    messages: Array.isArray(input?.messages)
      ? input.messages
        .filter(message => message?.role === 'user' || message?.role === 'assistant')
        .map(message => ({
          content: String(message.content || ''),
          role: message.role,
        }))
        .filter(message => message.content.trim().length > 0)
      : [],
    model: String(input?.model || '').trim(),
    profileId: String(input?.profileId || '').trim(),
    reasoningEffort: normalizeAIServiceReasoningEffort(input?.reasoningEffort),
    systemPrompt: String(input?.systemPrompt || ''),
    temperature: normalizeTemperature(input?.temperature),
  }
}

function validateChatInput(input: AIServiceChatCompletionInput): void {
  if (!input.model) throw new Error('请先选择模型')
  if (!input.profileId) throw new Error('请先启用 AI 服务配置')
  if (input.messages.length === 0) throw new Error('请求内容不能为空')
  if (input.model.length > 200) throw new Error('模型名称过长')
  const messageLength = input.messages.reduce((total, message) => total + message.content.length, 0)
  if (input.systemPrompt.length + messageLength > 1_000_000) {
    throw new Error('请求内容过长')
  }
}

function parseStreamData(
  providerType: AIServiceRuntimeConnection['providerType'],
  rawData: string,
  onDelta: (delta: string) => void,
  state: { content: string },
  limits: ResolvedAIServiceStreamLimits,
): void {
  const data = rawData.trim()
  if (!data || data === '[DONE]') return
  let body: unknown
  try {
    body = JSON.parse(data)
  } catch {
    return
  }
  const delta = extractAIServiceStreamDelta(providerType, body)
  if (!delta) return
  state.content = appendBoundedAIServiceStreamText(
    state.content,
    delta,
    limits.maxContentCharacters,
    'AI 流式响应内容',
  )
  onDelta(delta)
}

export async function streamAIServiceProfile(
  input: AIServiceChatCompletionInput,
  onDelta: (delta: string) => void,
  runtimeConnection?: AIServiceRuntimeConnection,
  signal?: AbortSignal,
  limits?: AIServiceStreamLimits,
): Promise<string> {
  const normalized = normalizeChatInput(input)
  validateChatInput(normalized)
  const profile = runtimeConnection || getAIServiceRuntimeProfile(normalized.profileId)
  const request = buildAIServiceStreamingChatRequest(profile, normalized)
  const response = await net.fetch(request.url, {
    body: request.body,
    headers: request.headers,
    method: request.method,
    signal,
  })
  if (!response.ok) {
    const text = await readBoundedAIServiceResponseText(
      response,
      AI_SERVICE_HTTP_BODY_LIMITS.errorBytes,
      'AI 服务错误响应',
    )
    let body: unknown = text
    if (text) {
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
    }
    throw new Error(extractAIServiceErrorMessage(body, 'AI 请求失败'))
  }
  if (!response.body) {
    throw new Error('AI 服务未返回流式响应')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const state = { content: '' }
  const resolvedLimits = resolveAIServiceStreamLimits(limits)
  let buffer = ''

  const consumeBuffer = (flush = false) => {
    const lines = buffer.split(/\r?\n/)
    if (!flush) {
      buffer = lines.pop() || ''
    } else {
      buffer = ''
    }
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      parseStreamData(profile.providerType, line.slice(5), onDelta, state, resolvedLimits)
    }
  }

  try {
    let streamDone = false
    while (!streamDone) {
      const { done, value } = await reader.read()
      if (done) {
        streamDone = true
        break
      }
      const fragment = decoder.decode(value, { stream: true })
      buffer = appendBoundedAIServiceStreamText(
        buffer,
        fragment,
        resolvedLimits.maxEventBufferCharacters,
        'AI 流式响应事件',
      )
      if (fragment.includes('\n')) consumeBuffer()
    }
    buffer = appendBoundedAIServiceStreamText(
      buffer,
      decoder.decode(),
      resolvedLimits.maxEventBufferCharacters,
      'AI 流式响应事件',
    )
    consumeBuffer(true)
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }

  if (!state.content.trim()) {
    throw new Error('模型未返回可用内容')
  }
  return state.content
}
