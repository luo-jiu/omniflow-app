import type { WebContents } from 'electron';
import type {
  AgentAppContext,
  AgentInteractionResponse,
  AgentInteractionSubmissionRequest,
  AgentInteractionSubmissionResult,
  AgentOwnerScope,
  AgentToolActivitySnapshot,
} from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import { normalizeAgentInteractionResponse } from '../agent-interaction-model';
import type { AgentSessionStore } from '../agent-session-store';
import { AGENT_INTERACTION_TIMEOUT_MS } from '../tools/interaction-request-tool';
import { emit, updateRunAndEmit } from './events';
import { abortError, now, sameOwnerScope, throwIfAborted } from './run-helpers';

interface PendingAgentInteraction {
  appContext: AgentAppContext;
  interaction: NonNullable<AgentToolActivitySnapshot['interaction']>;
  ownerScope: AgentOwnerScope;
  ownerWebContentsId: number;
  runId: string;
  sessionId: string;
  signal: AbortSignal;
  submit: (response: AgentInteractionResponse) => Promise<AgentToolActivitySnapshot>;
}

export function createAgentInteractions(timeoutMs?: number) {
  const interactionTimeoutMs = Math.max(1, timeoutMs || AGENT_INTERACTION_TIMEOUT_MS);
  const pendingInteractions = new Map<string, PendingAgentInteraction>();

  function waitForInteraction(input: {
    activity: AgentToolActivitySnapshot;
    appContext: AgentAppContext;
    ownerScope: AgentOwnerScope;
    ownerWebContentsId: number;
    onResolved: (activity: AgentToolActivitySnapshot) => void;
    sender: WebContents;
    signal: AbortSignal;
    store: AgentSessionStore;
  }): Promise<AgentInteractionResponse> {
    const interaction = input.activity.interaction;
    if (!interaction || interaction.status !== 'pending') {
      throw new Error('Agent Tool 未能创建有效的交互请求');
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const takeSettlement = () => {
        if (settled) return false;
        settled = true;
        cleanup();
        return true;
      };
      const emitResolved = (activity: AgentToolActivitySnapshot) => {
        emit(input.sender, {
          activity,
          interactionId: interaction.interactionId,
          runId: input.activity.runId,
          sessionId: input.activity.sessionId,
          type: 'tool-interaction-resolved',
        });
      };
      const settleWithoutResponse = (
        resolution: 'cancelled' | 'expired',
        error: Error,
      ) => {
        if (!takeSettlement()) return;
        void input.store.resolveToolInteraction(
          interaction.interactionId,
          resolution,
          undefined,
          now(),
        ).then((activity) => {
          input.onResolved(activity);
          if (resolution === 'expired' && !input.signal.aborted) {
            return updateRunAndEmit(
              input.sender,
              input.store,
              input.activity.sessionId,
              input.activity.runId,
              {
                currentStep: `继续执行 ${input.activity.call.name}`,
                livePhase: { kind: 'tool-call' },
                status: 'running',
                updatedAt: now(),
              },
            ).then(() => activity);
          }
          return activity;
        }).then((activity) => {
          emitResolved(activity);
        }).catch(() => undefined).finally(() => reject(error));
      };
      const handleAbort = () => settleWithoutResponse('cancelled', abortError());
      const timer = setTimeout(() => {
        settleWithoutResponse('expired', new Error('用户输入已超时'));
      }, interactionTimeoutMs);
      timer.unref?.();
      const cleanup = () => {
        clearTimeout(timer);
        input.signal.removeEventListener('abort', handleAbort);
        pendingInteractions.delete(interaction.interactionId);
      };
      pendingInteractions.set(interaction.interactionId, {
        appContext: input.appContext,
        interaction,
        ownerScope: input.ownerScope,
        ownerWebContentsId: input.ownerWebContentsId,
        runId: input.activity.runId,
        sessionId: input.activity.sessionId,
        signal: input.signal,
        submit: async (response) => {
          if (!takeSettlement()) throw new Error('Agent 交互请求已经处理');
          try {
            const activity = await input.store.resolveToolInteraction(
              interaction.interactionId,
              'submitted',
              response,
              now(),
            );
            input.onResolved(activity);
            throwIfAborted(input.signal);
            await updateRunAndEmit(
              input.sender,
              input.store,
              input.activity.sessionId,
              input.activity.runId,
              {
                currentStep: `继续执行 ${input.activity.call.name}`,
                livePhase: { kind: 'tool-call' },
                status: 'running',
                updatedAt: now(),
              },
            );
            throwIfAborted(input.signal);
            emitResolved(activity);
            resolve(response);
            return activity;
          } catch (error) {
            reject(error);
            throw error;
          }
        },
      });
      if (input.signal.aborted) handleAbort();
      else input.signal.addEventListener('abort', handleAbort, { once: true });
    });
  }

  async function submitInteraction(
    ownerWebContentsId: number,
    input: AgentInteractionSubmissionRequest,
  ): Promise<AgentInteractionSubmissionResult> {
    const interactionId = String(input?.interactionId || '').trim();
    const pending = pendingInteractions.get(interactionId);
    if (!pending) throw new Error('Agent 交互请求不存在或已经失效');
    const ownerScope = normalizeAgentOwnerScope(input.ownerScope);
    if (
      pending.ownerWebContentsId !== ownerWebContentsId
      || pending.runId !== String(input.runId || '')
      || pending.sessionId !== String(input.sessionId || '')
      || Number(pending.appContext.libraryId) !== Number(input.libraryId)
      || !sameOwnerScope(pending.ownerScope, ownerScope)
    ) {
      throw new Error('当前窗口无权提交该 Agent 交互回答');
    }
    if (pending.signal.aborted) throw abortError();
    const response = normalizeAgentInteractionResponse(pending.interaction.request, input.response);
    const activity = await pending.submit(response);
    return { accepted: true, activity };
  }

  return { waitForInteraction, submitInteraction, interactionTimeoutMs };
}

export type AgentInteractions = ReturnType<typeof createAgentInteractions>;
