import type { AgentMessage, AgentRunLivePhase, AgentRunSnapshot, AgentToolActivitySnapshot } from '@/shared/agent/agent.types';
import { getTranslator, type MessageKey, type Translate } from '@/shared/i18n';

const labels = {
  thinking: 'agent.live.thinking',
  compaction: 'agent.live.compaction',
  'tool-preparation': 'agent.live.preparingTool',
  'tool-call': 'agent.live.callingTool',
  'tool-result': 'agent.live.processingToolResult',
  review: 'agent.live.reviewing',
} satisfies Record<Exclude<AgentRunLivePhase['kind'], 'hidden' | 'reconnecting'>, MessageKey>;

export function resolveAgentLivePhase(run: Pick<AgentRunSnapshot, 'livePhase' | 'currentStep'>): AgentRunLivePhase {
  if (run.livePhase) return run.livePhase;
  // Older snapshots carry only the original step text.
  const step = run.currentStep ?? '';
  if (step === '整理当前任务上下文' || step === '正在压缩上下文') return { kind: 'compaction' };
  if (step === '准备执行工具' || /^准备 /u.test(step)) return { kind: 'tool-preparation' };
  if (/^(?:执行|继续执行) /u.test(step)) return { kind: 'tool-call' };
  if (step === '准备工具续接') return { kind: 'tool-result' };
  if (step === '处理模型响应' || /^(?:等待确认|等待用户输入) /u.test(step)) return { kind: 'hidden' };
  if (step === '正在核对结果') return { kind: 'review' };
  const reconnect = /^正在重新连接 (\d+)\/(\d+)$/u.exec(step);
  if (reconnect) return { kind: 'reconnecting', attempt: Number(reconnect[1]), maximum: Number(reconnect[2]) };
  return { kind: 'thinking' };
}

export function selectAgentLiveStatus(
  runs: AgentRunSnapshot[], messages: AgentMessage[], activities: AgentToolActivitySnapshot[], t: Translate = getTranslator(),
) {
  const run = runs.filter(item => item.status === 'running' || item.status === 'preparing')
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  if (!run) return null;
  const tools = activities.filter(item => item.runId === run.id);
  if (tools.some(item => item.status === 'awaiting_approval' || item.status === 'awaiting_interaction')) return null;
  if (tools.some(item => item.status === 'preparing' || item.status === 'running')) return null;
  const phase = resolveAgentLivePhase(run);
  if (phase.kind === 'compaction') return { runId: run.id, kind: 'compaction' as const, label: t(labels.compaction) };
  if (messages.some(item => item.runId === run.id && item.role === 'assistant'
    && 'assistantItem' in item && item.assistantItem?.status === 'streaming' && item.content.trim())) return null;
  if (phase.kind === 'hidden') return null;
  const label = phase.kind === 'reconnecting'
    ? t('agent.live.reconnecting', { attempt: phase.attempt, maximum: phase.maximum })
    : t(labels[phase.kind]);
  return { runId: run.id, kind: 'working' as const, label };
}
