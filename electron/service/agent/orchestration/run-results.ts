import { getAgentAttachmentStore } from '../agent-attachment-runtime';
import type { AgentChatRequest, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentProviderMessage, AgentProviderToolCall } from '../agent-provider-model';
import { estimateAgentProviderTurnTokens, estimateAgentTextTokens } from '../agent-context-projection';
import {
  MINIMUM_AGENT_PROVIDER_TOOL_RESULT_TOKENS,
  projectAgentToolResultForProvider,
  type AgentProviderToolResultProjectionOptions,
} from '../agent-tool-result-projection';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { AGENT_SKILL_ACTIVATE_TOOL_NAME, BUILT_IN_SKILL_ACTIVATION_TOKENS } from '../skills/agent-skill.types';
import { AGENT_READ_DEFAULT_OUTPUT_TOKENS } from '../agent-text-reader';
import { AGENT_SHELL_RUN_TOOL_NAME } from '../../../../src/shared/agent/shell/agent-shell.types';
import { AGENT_COMPUTER_PROVIDER_RESULT_TOKENS } from '../computer/agent-computer-provider-projection';
import type { RunCapabilities } from './run-capabilities';
import type { RunContext } from './run-context';
import type { RunProgress } from './run-progress';

export const DEFAULT_PROVIDER_TOOL_RESULT_TOKENS = 1_024;
const SHELL_PROVIDER_TOOL_RESULT_TOKENS = 40_000;

interface AgentProviderToolResultPolicy {
  maxTokens: number;
  projectionOptions?: AgentProviderToolResultProjectionOptions;
}

function resolveAgentProviderToolResultPolicy(
  canonicalToolName: string,
): AgentProviderToolResultPolicy {
  if (canonicalToolName === 'computer.observe' || canonicalToolName === 'computer.windows') {
    return { maxTokens: AGENT_COMPUTER_PROVIDER_RESULT_TOKENS,
      projectionOptions: { mode: canonicalToolName === 'computer.observe' ? 'computer-observe' : 'computer-windows' } };
  }
  if (canonicalToolName === 'library.batch') {
    return { maxTokens: DEFAULT_PROVIDER_TOOL_RESULT_TOKENS, projectionOptions: { mode: 'library-batch' } };
  }
  if (canonicalToolName === AGENT_SHELL_RUN_TOOL_NAME) {
    return {
      maxTokens: SHELL_PROVIDER_TOOL_RESULT_TOKENS,
      projectionOptions: { mode: 'shell' },
    };
  }
  if (canonicalToolName === AGENT_SKILL_ACTIVATE_TOOL_NAME) {
    return { maxTokens: BUILT_IN_SKILL_ACTIVATION_TOKENS };
  }
  if ([
    'file.read', 'file.grep', 'file.list', 'file.search', 'file.resolve', 'file.stat',
    'attachment.read', 'attachment.query', 'library.document.read', 'library.document.query',
    'recycle.list', 'tag.list', 'operation.verify',
  ].includes(canonicalToolName)) return { maxTokens: AGENT_READ_DEFAULT_OUTPUT_TOKENS };
  return { maxTokens: DEFAULT_PROVIDER_TOOL_RESULT_TOKENS };
}

type Projection = ReturnType<typeof projectAgentToolResultForProvider>;

export function projectActivation(call: AgentProviderToolCall, result: AgentToolResult): Projection {
  const policy = resolveAgentProviderToolResultPolicy(call.name);
  const projection = projectAgentToolResultForProvider(result, policy.maxTokens, policy.projectionOptions);
  if (projection.truncated) {
    throw new Error(
      `Agent Skill 完整说明无法放入当前模型上下文；当前 Skill 未激活`,
    );
  }
  return projection;
}

function trustedImageId(
  capabilitySnapshot: AgentRunCapabilitySnapshot,
  call: AgentProviderToolCall,
  result: AgentToolResult,
) {
  const imageTool = capabilitySnapshot.toolSnapshot.get(call.name);
  const isBuiltInImageTool = !imageTool?.pluginSource && (
    (call.name === 'computer.observe' && imageTool?.registrationId === 'builtin:computer.observe@1')
    || (call.name === 'library.document.view' && imageTool?.registrationId === 'builtin:library.document.view@1')
  );
  return (call.name === 'attachment.view' || isBuiltInImageTool) && result.ok
    ? (result.data as { imageId?: string } | undefined)?.imageId : undefined;
}

export interface ResultSource {
  capabilitySnapshot: AgentRunCapabilitySnapshot;
  ownerScope: AgentChatRequest['ownerScope'];
  libraryId: number;
  sessionId: string;
  hasMetadataReader: boolean;
}

export async function appendRunResult(
  { capabilitySnapshot, ownerScope, libraryId, sessionId, hasMetadataReader }: ResultSource,
  capabilities: Pick<RunCapabilities, 'view' | 'systemPrompt' | 'activationContext' | 'markSkillLoaded'>,
  context: Pick<RunContext, 'messages' | 'getProviderRequestLimit' | 'compactActiveContext' | 'appendToolResult' | 'publishContextUsage'>,
  progress: Pick<RunProgress, 'completedTool'>,
  call: AgentProviderToolCall,
  result: AgentToolResult,
  futureMinimumResultMessages: AgentProviderMessage[],
  expectedActivationProjection?: Projection,
) {
  const { messages, getProviderRequestLimit, compactActiveContext, appendToolResult } = context;
  const continuationCapabilityView = capabilities.view();
  const currentSystemPrompt = capabilities.systemPrompt(continuationCapabilityView);
  const imageId = trustedImageId(capabilitySnapshot, call, result);
  const visualAttachments = imageId ? await getAgentAttachmentStore().resolve(
    { ownerScope, libraryId }, [imageId], sessionId) : [];
  const emptyCurrentResultMessage: AgentProviderMessage = {
    ...(visualAttachments.length ? { attachments: visualAttachments } : {}),
    content: '',
    name: call.name,
    role: 'tool',
    toolCallId: call.id,
  };
  const resultPolicy = resolveAgentProviderToolResultPolicy(call.name);
  const contextResult = call.name === AGENT_SKILL_ACTIVATE_TOOL_NAME
    ? capabilities.activationContext(result)
    : result;
  let projectedResult = expectedActivationProjection
    || projectAgentToolResultForProvider(
      contextResult,
      resultPolicy.maxTokens,
      resultPolicy.projectionOptions,
    );
  if (call.name === AGENT_SKILL_ACTIVATE_TOOL_NAME && projectedResult.truncated) {
    throw new Error('Agent Skill 完整说明在 Provider 投影中被截断；已停止当前 Run');
  }
  if (call.name === 'file.grep' && result.ok && projectedResult.truncated) {
    throw new Error('上下文不足以完整交付正文搜索页，不能使用未交付页面的续搜游标');
  }
  if (['file.read', 'attachment.read', 'attachment.query', 'library.document.read', 'library.document.query'].includes(call.name) && result.ok && projectedResult.truncated) {
    throw new Error('当前上下文不足以完整交付正文页；不能使用未完整交付页面的续读位置');
  }
  const preferredCurrentResultMessage: AgentProviderMessage = {
    ...emptyCurrentResultMessage,
    content: projectedResult.content,
  };
  const preferredResultFit = await compactActiveContext({
    estimateTokens: candidateMessages => estimateAgentProviderTurnTokens({
      messages: [
        ...candidateMessages,
        preferredCurrentResultMessage,
        ...futureMinimumResultMessages,
      ],
      systemPrompt: currentSystemPrompt,
      tools: continuationCapabilityView.providerTools,
    }),
    preserveLatestToolResult: false,
    requestTokenLimit: getProviderRequestLimit(),
  });
  if (!preferredResultFit.fits) {
    const requestWithEmptyCurrentResultTokens = estimateAgentProviderTurnTokens({
      messages: [
        ...messages,
        emptyCurrentResultMessage,
        ...futureMinimumResultMessages,
      ],
      systemPrompt: currentSystemPrompt,
      tools: continuationCapabilityView.providerTools,
    });
    const resultTokenBudget = Math.min(
      resultPolicy.maxTokens,
      getProviderRequestLimit()
        - requestWithEmptyCurrentResultTokens
        + estimateAgentTextTokens(''),
    );
    if (resultTokenBudget < MINIMUM_AGENT_PROVIDER_TOOL_RESULT_TOKENS) {
      throw new Error(
        `Agent Tool 结果没有足够的模型上下文预算：至少需要 `
        + `${MINIMUM_AGENT_PROVIDER_TOOL_RESULT_TOKENS} token，当前仅剩 `
        + `${Math.max(0, resultTokenBudget)} token`,
      );
    }
    projectedResult = projectAgentToolResultForProvider(
      contextResult,
      resultTokenBudget,
      resultPolicy.projectionOptions,
    );
  }
  if (call.name === AGENT_SKILL_ACTIVATE_TOOL_NAME && projectedResult.truncated) {
    throw new Error('Agent Skill 完整说明在 Provider 投影中被截断；已停止当前 Run');
  }
  if (hasMetadataReader && result.ok && projectedResult.truncated
    && ['file.list', 'file.search', 'file.resolve', 'file.stat'].includes(call.name)) {
    if (call.name === 'file.resolve' || call.name === 'file.stat') {
      throw new Error('当前上下文不足以完整交付节点元数据，未把截断的路径作为可用结果');
    }
    const query = call.input as { cursor?: string; limit?: number };
    projectedResult = projectAgentToolResultForProvider({
      ok: false, message: '元数据页未完整交付；减小 limit 并重试原 cursor，不能跳到下一页',
      data: { retryCursor: query.cursor || null, retryLimit: Math.max(1, Math.floor((query.limit || 50) / 2)) },
    }, projectedResult.estimatedTokens);
  }
  if (['file.read', 'attachment.read', 'attachment.query', 'library.document.read', 'library.document.query'].includes(call.name) && result.ok && projectedResult.truncated) {
    throw new Error('当前上下文不足以完整交付正文页；不能使用未完整交付页面的续读位置');
  }
  appendToolResult({
    ...(visualAttachments.length ? { attachments: visualAttachments } : {}),
    allowCompaction: call.name !== AGENT_SKILL_ACTIVATE_TOOL_NAME,
    projectedResult,
    toolCallId: call.id,
    toolName: call.name,
  });
  if (call.name === AGENT_SKILL_ACTIVATE_TOOL_NAME) capabilities.markSkillLoaded(result);
  if (result.ok) progress.completedTool();
  const published = context.publishContextUsage({
    messages, systemPrompt: currentSystemPrompt, tools: continuationCapabilityView.providerTools,
  }, 'after-tool');
  return { published };
}
