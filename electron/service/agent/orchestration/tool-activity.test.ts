import type { WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { AgentChatStreamEvent, AgentToolActivitySnapshot, AgentToolProgress } from '@/shared/agent/agent.types';
import type { AgentSessionStore } from '../agent-session-store';
import { createToolActivity } from './tool-activity';
import { createToolDispatch } from './tool-dispatch';
import type { ToolInvocation, ToolSelection } from './tool-invocation';

function fixture() {
  const order: string[] = [];
  const invocation: ToolInvocation = {
    sender: {
      isDestroyed: () => false,
      send: (_channel: string, event: AgentChatStreamEvent) => {
        if (event.type === 'tool-approval-resolved') queueMicrotask(() => order.push('next-turn'));
        order.push(event.type === 'tool-progress' ? `progress:${event.progress.percent}` : event.type);
      },
    } as unknown as WebContents,
    sessionId: 'session', runId: 'run', toolRunId: 'tool',
    signal: new AbortController().signal,
    call: { id: 'call', name: 'fixture', input: {} },
    input: {
      ownerScope: { backendScope: 'fixture', accountScope: 'user' },
      appContext: { platform: 'unknown', libraryId: 42, selectedNodeIds: [] },
      model: 'fixture', profileId: 'fixture', userPrompt: 'fixture',
    },
  };
  const current: AgentToolActivitySnapshot = {
    call: invocation.call, createdAt: '2026-01-01T00:00:00Z', id: 'tool', sessionId: 'session', runId: 'run',
    ordinal: 1, revision: 1, status: 'running', permissionBehavior: 'allow',
  };
  const store = {
    updateToolRunProgress: vi.fn(), getSession: vi.fn(), completeToolRun: vi.fn(),
    appendMessage: vi.fn(async () => { order.push('append'); }),
  };
  const activity = createToolActivity(invocation, store as unknown as AgentSessionStore, false, vi.fn());
  activity.current = current;
  return { activity, store, order, current, invocation };
}

describe('tool activity settlement', () => {
  it('hands an approved main tool to the broker in the same turn as approval resolution', async () => {
    const { activity, store, order, current, invocation } = fixture();
    const dispatch = createToolDispatch({
      prepareRendererExecution: vi.fn(),
      executeMain: async () => { order.push('broker'); return { ok: true }; },
    }, async () => ({ approved: true, approvalId: 'approval', activity: current }), undefined);
    store.completeToolRun.mockResolvedValue({ ...current, status: 'completed', result: { ok: true } });
    await dispatch(invocation, { tool: { name: 'fixture', executor: 'main' } } as ToolSelection,
      { appContext: invocation.input.appContext, signal: invocation.signal, onProgress: activity.onProgress },
      {
        approvalId: 'approval', safeCallInput: {},
        decision: { behavior: 'ask', risk: 'write', preview: { title: 'review', risk: 'write', description: 'fixture' } },
      },
      store as unknown as AgentSessionStore, activity, vi.fn(), undefined, vi.fn());
    expect(order).toEqual(['tool-approval-required', 'tool-approval-resolved', 'broker', 'next-turn', 'append', 'tool-completed']);
  });

  it('drains delayed and failed progress before appending the authoritative receipt', async () => {
    const { activity, store, order, current } = fixture();
    let resume!: () => void;
    const gate = new Promise<void>(resolve => { resume = resolve; });
    store.updateToolRunProgress.mockImplementation(async (_id: string, progress: AgentToolProgress) => {
      order.push(`save:${progress.percent}`);
      if (progress.percent === 100) throw new Error('progress store unavailable');
      await gate;
      return { ...current, progress };
    });
    const receipt = { ok: false, message: 'stored result' };
    store.completeToolRun.mockImplementation(async () => {
      order.push('complete');
      return { ...current, status: 'failed', result: receipt };
    });
    activity.onProgress({ message: 'first', percent: -1 });
    activity.onProgress({ message: 'second', percent: 110 });
    const settled = activity.finish({ ok: true, message: 'initial result' }, {});
    await Promise.resolve();
    expect(order).toEqual(['save:0']);
    resume();
    await expect(settled).resolves.toEqual(receipt);
    expect(order).toEqual(['save:0', 'progress:0', 'save:100', 'progress:100', 'complete', 'append', 'tool-completed']);
    expect(store.appendMessage).toHaveBeenCalledWith(expect.objectContaining({ content: receipt.message }));
  });

  it.each(['same', 'different', 'finished'] as const)('reconciles only the unfinished expired interaction (%s)', async mode => {
    const { activity, store, current, order } = fixture();
    const interaction = {
      interactionId: 'interaction', status: 'pending' as const,
      request: { kind: 'form' as const, fields: [{ id: 'answer', type: 'text' as const, label: 'Answer' }], prompt: 'Question' },
    };
    activity.current = { ...current, interaction, status: 'awaiting_interaction' };
    const saved = {
      ...current, status: 'failed',
      interaction: { ...interaction, status: 'expired', interactionId: mode === 'different' ? 'other' : 'interaction' },
      ...(mode === 'finished' ? { result: { ok: false } } : {}),
    };
    const conflict = new Error('interaction resolved concurrently');
    store.completeToolRun.mockRejectedValueOnce(conflict).mockResolvedValueOnce(saved);
    store.getSession.mockResolvedValue({ toolActivities: [saved] });
    if (mode === 'same') {
      await activity.cancel();
      expect(store.completeToolRun).toHaveBeenCalledTimes(2);
      expect(store.completeToolRun).toHaveBeenLastCalledWith(
        'tool', { ok: false, message: '用户输入已超时' }, expect.any(String), 'failed',
      );
    } else {
      await expect(activity.cancel()).rejects.toBe(conflict);
      expect(store.completeToolRun).toHaveBeenCalledTimes(1);
    }
    expect(order).toEqual([]);
  });
});
