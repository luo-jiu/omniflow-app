import crypto from 'node:crypto';
import type { AgentInteractionRequest, AgentToolActivitySnapshot, AgentToolProgress, AgentToolResult } from '@/shared/agent/agent.types';
import { normalizeAgentInteractionRequest } from '../agent-interaction-model';
import { sanitizeAgentSensitiveText } from '../agent-sensitive-data';
import type { AgentSessionStore } from '../agent-session-store';
import { emit, updateRunAndEmit } from './events';
import { createMessage, now, throwIfAborted } from './run-helpers';
import type { AgentInteractions } from './interactions';
import type { ToolInvocation } from './tool-invocation';

const MAX_AGENT_PROGRESS_MESSAGE_CHARACTERS = 2_000;

function normalizeToolProgress(progress: AgentToolProgress): AgentToolProgress {
  const message = sanitizeAgentSensitiveText(
    String(progress?.message || '').slice(0, MAX_AGENT_PROGRESS_MESSAGE_CHARACTERS),
  ).trim() || 'Agent Tool 正在执行';
  const percent = Number(progress?.percent);
  return {
    message,
    ...(Number.isFinite(percent)
      ? { percent: Math.max(0, Math.min(100, percent)) }
      : {}),
  };
}

// 单次工具的进度、交互和最终回执共用一份活动记录。进度写入按调用顺序串行结算。
export function createToolActivity(
  invocation: ToolInvocation,
  store: AgentSessionStore,
  privateComputerText: boolean,
  waitForInteraction: AgentInteractions['waitForInteraction'],
) {
  const { sender, sessionId, runId, toolRunId, input } = invocation;
  let activity: AgentToolActivitySnapshot | undefined;
  const completeActivity = async (result: AgentToolResult, cancelled = false): Promise<AgentToolActivitySnapshot> => {
    const expired = activity?.interaction?.status === 'expired';
    const status = cancelled && expired ? 'failed'
      : cancelled || activity?.interaction?.status === 'cancelled' ? 'cancelled' : undefined;
    const finalResult = cancelled && expired ? { message: '用户输入已超时', ok: false } : result;
    try {
      return await store.completeToolRun(toolRunId, finalResult, now(), status);
    } catch (error) {
      if (!activity?.interaction || result.ok) throw error;
      // A resolution may be committed while its async reply is still pending.
      // Recover only an unfinished receipt of this same terminal interaction.
      const session = await store.getSession(sessionId, input.ownerScope, Number(input.appContext.libraryId));
      const saved = session?.toolActivities.find(item => item.id === toolRunId && item.runId === runId
        && item.interaction?.interactionId === activity?.interaction?.interactionId);
      if (!saved || saved.result || !((saved.status === 'failed' && saved.interaction?.status === 'expired')
        || (saved.status === 'cancelled' && saved.interaction?.status === 'cancelled'))) throw error;
      return store.completeToolRun(toolRunId, saved.interaction.status === 'expired'
        ? { message: '用户输入已超时', ok: false } : result, now(), saved.status);
    }
  };
  let progressWrites = Promise.resolve();
  const persistAndEmitProgress = (rawProgress: AgentToolProgress) => {
    const progress = normalizeToolProgress(privateComputerText ? { message: '正在输入文字' } : rawProgress);
    progressWrites = progressWrites.then(async () => {
      const progressAt = now();
      try {
        activity = await store.updateToolRunProgress(toolRunId, progress, progressAt);
      } catch {
        if (activity) {
          activity = {
            ...activity,
            progress,
            progressUpdatedAt: progressAt,
          };
        }
      }
      try {
        emit(sender, {
          ...(activity ? { activity } : {}),
          callId: invocation.call.id,
          progress,
          runId,
          sessionId,
          type: 'tool-progress',
        });
      } catch {
        // Progress delivery is best-effort; the persisted ToolRun remains authoritative.
      }
    });
  };

  async function requestInteraction(rawRequest: AgentInteractionRequest, operationSignal: AbortSignal) {
    throwIfAborted(operationSignal);
    if (!activity) throw new Error('Agent Tool 尚未建立运行记录');
    const { call } = invocation;
    const request = normalizeAgentInteractionRequest(rawRequest);
    const interactionId = crypto.randomUUID();
    activity = await store.createToolInteraction(toolRunId, interactionId, request);
    try {
      throwIfAborted(operationSignal);
      await updateRunAndEmit(sender, store, sessionId, runId, {
        currentStep: `等待用户输入 ${call.name}`,
        livePhase: { kind: 'hidden' },
        status: 'awaiting_interaction',
        updatedAt: now(),
      });
      throwIfAborted(operationSignal);
    } catch (error) {
      activity = await store.resolveToolInteraction(
        interactionId,
        'cancelled',
        undefined,
        now(),
      ).catch(() => activity as AgentToolActivitySnapshot);
      throw error;
    }
    const response = waitForInteraction({
      activity,
      appContext: input.appContext,
      ownerScope: input.ownerScope,
      ownerWebContentsId: sender.id,
      onResolved: resolved => { activity = resolved; },
      sender,
      signal: operationSignal,
      store,
    });
    emit(sender, {
      activity,
      interactionId,
      runId,
      sessionId,
      type: 'tool-interaction-required',
    });
    return response;
  }

  async function cancel() {
    await progressWrites;
    activity = await completeActivity(
      { message: 'Agent Tool 已取消', ok: false },
      true,
    );
  }

  async function finish(result: AgentToolResult, safeCallInput: unknown) {
    const { call } = invocation;
    await progressWrites;
    activity = await completeActivity(result);
    result = activity.result || result;
    await store.appendMessage(createMessage(
      sessionId,
      runId,
      'tool',
      result.message || (result.ok ? `${call.name} 已完成` : `${call.name} 执行失败`),
      { callId: call.id, name: call.name },
    ));
    emit(sender, {
      activity,
      call: { id: call.id, input: safeCallInput, name: call.name },
      result,
      runId,
      sessionId,
      type: 'tool-completed',
    });
    return result;
  }

  function started(safeCallInput: unknown) {
    const { call } = invocation;
    emit(sender, { activity: activity!, call: { id: call.id, input: safeCallInput, name: call.name }, runId, sessionId, type: 'tool-started' });
  }

  return {
    get current() { return activity; },
    set current(next: AgentToolActivitySnapshot | undefined) { activity = next; },
    started, finish, cancel, requestInteraction, onProgress: persistAndEmitProgress,
  };
}

export type ToolActivity = ReturnType<typeof createToolActivity>;
