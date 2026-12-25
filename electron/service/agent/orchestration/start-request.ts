import type { AgentChatRequest, AgentSessionSnapshot } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import { normalizeAIServiceFastMode } from '../../../../src/shared/ai-fast-mode';
import { buildAgentResumeInstruction } from '../agent-run-continuation';
import { normalizeAgentSessionPermissionMode } from '../../../../src/shared/agent/agent-session-management';
import { normalizeAIServiceReasoningEffort } from '../../../../src/shared/ai-model-catalog';
import { containsAgentSensitiveData } from '../agent-sensitive-data';
import { normalizeContext, normalizePerception } from './perception';

const MAX_AGENT_MODEL_CHARACTERS = 200;
const MAX_AGENT_PROFILE_ID_CHARACTERS = 200;
export const MAX_AGENT_SESSION_ID_CHARACTERS = 200;

export function normalizeStartRequest(input: AgentChatRequest) {
  const userPrompt = String(input?.userPrompt || '').trim();
  const resumeRunId = String(input?.resumeRunId || '').trim();
  if (input?.resumeRunId !== undefined && (typeof input.resumeRunId !== 'string' || !resumeRunId || resumeRunId.length > 200)) {
    throw new Error('要继续的任务标识无效');
  }
  if (resumeRunId && (!input.sessionId || userPrompt || input.attachmentIds?.length)) {
    throw new Error('继续任务不能同时提交新的消息或附件');
  }
  const profileId = String(input?.profileId || '').trim();
  const model = String(input?.model || '').trim();
  const requestedReasoningEffort = normalizeAIServiceReasoningEffort(input?.reasoningEffort);
  const requestedFastMode = normalizeAIServiceFastMode(input?.fastMode);
  if (!userPrompt && !input.attachmentIds?.length && !resumeRunId) throw new Error('请求内容不能为空');
  if (userPrompt.length > 100_000) throw new Error('请求内容过长');
  if (containsAgentSensitiveData(userPrompt)) {
    throw new Error('请求中包含 API Key、密码、Cookie、令牌、私钥或其他凭据，请改用对应配置页面管理');
  }
  if (!profileId) throw new Error('请先启用 AI 服务配置');
  if (profileId.length > MAX_AGENT_PROFILE_ID_CHARACTERS) {
    throw new Error('AI 服务配置 ID 过长');
  }
  if (!model) throw new Error('请先选择模型');
  if (model.length > MAX_AGENT_MODEL_CHARACTERS) throw new Error('模型名称过长');

  const ownerScope = normalizeAgentOwnerScope(input.ownerScope);
  const context = normalizeContext(input.appContext);
  const libraryId = Number(context.libraryId);
  if (!Number.isFinite(libraryId) || libraryId <= 0) {
    throw new Error('当前 Agent 缺少有效的资料库上下文');
  }
  const perception = normalizePerception(input.perception);
  return {
    userPrompt, resumeRunId, profileId, model, requestedReasoningEffort, requestedFastMode,
    ownerScope, context, libraryId, perception,
  };
}

export function resumeRequest(session: AgentSessionSnapshot | null, resumeRunId: string) {
  const previous = session?.runs.at(-1);
  if (!session || previous?.id !== resumeRunId || previous.status !== 'cancelled') {
    throw new Error('只能继续当前会话最后一次主动停止的任务');
  }
  const userPrompt = previous.userPrompt;
  if (userPrompt.length > 100_000 || containsAgentSensitiveData(userPrompt)) {
    throw new Error('原任务内容不符合当前请求限制，请重新提交不含凭据的请求');
  }
  const attachments = session.messages.find(message => message.role === 'user' && message.runId === previous.id)?.attachments || [];
  const continuationInstruction = buildAgentResumeInstruction(session, resumeRunId);
  return { userPrompt, attachments, continuationInstruction };
}

export function selectSessionPolicy(session: AgentSessionSnapshot | null, input: AgentChatRequest) {
  const selectedGroupId = session ? session.groupId || null : input.groupId || null;
  if (selectedGroupId !== null && (typeof selectedGroupId !== 'string' || selectedGroupId.length > 200)) throw new Error('会话组标识无效');
  if (session && input.groupId !== undefined && input.groupId !== selectedGroupId) throw new Error('请先在会话管理中移动分组');
  const permissionMode = normalizeAgentSessionPermissionMode(session?.permissionMode || input.permissionMode || 'ask');
  return { selectedGroupId, permissionMode };
}
