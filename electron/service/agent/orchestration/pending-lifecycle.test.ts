import { getEventListeners } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import type { AgentToolActivitySnapshot } from '@/shared/agent/agent.types';
import type { AgentSessionStore } from '../agent-session-store';
import { createAgentApprovals } from './approvals';
import { createAgentInteractions } from './interactions';
import { createAgentMediaArtifacts } from './media-artifacts';

const ownerScope = { accountScope: 'user:9', backendScope: 'https://example.invalid' };
const ids = { runId: 'run', sessionId: 'session' };
const context = {
  appContext: { platform: 'unknown' as const, selectedNodeIds: [], libraryId: 5 },
  ownerScope, ownerWebContentsId: 7,
};
const scope = { ...ids, libraryId: 5, ownerScope };

function barrier() {
  let open!: () => void;
  const ready = new Promise<void>(resolve => { open = resolve; });
  return { ready, open };
}

afterEach(() => vi.useRealTimers());

it('pauses the approval deadline during a single decision and resumes only the balance on failed commit', async () => {
  vi.useFakeTimers();
  const gate = barrier();
  const history: string[] = [];
  const store: Partial<AgentSessionStore> = {
    resolveToolApproval: async (_, resolution) => {
      history.push(resolution);
      await gate.ready;
      throw new Error('write failed');
    },
  };
  const prepareRendererExecution = vi.fn();
  const approvals = createAgentApprovals(100, { prepareRendererExecution }, () => undefined);
  const { signal } = new AbortController();
  const decision = { ...scope, approvalId: 'a', approved: true };
  const waiting = approvals.waitForApproval({
    ...context, signal, store: store as AgentSessionStore, sender: { id: 7 } as WebContents,
    approval: { ...ids, approvalId: 'a', call: { id: 'c', name: 'example', input: {} },
      preview: { title: 'review', description: 'target', risk: 'write' } },
    executor: 'renderer', executionInput: {}, onProgress: vi.fn(), onCancel: vi.fn(), timeoutMs: 500,
  });
  vi.advanceTimersByTime(25);
  await expect(approvals.resolveToolApproval(8, decision)).rejects.toThrow('无权');
  const first = approvals.resolveToolApproval(7, decision);
  await expect(approvals.resolveToolApproval(7, decision)).rejects.toThrow('正在处理');
  vi.advanceTimersByTime(200);
  expect(history).toEqual(['approved']);
  gate.open();
  await expect(first).rejects.toThrow('write failed');
  vi.advanceTimersByTime(74);
  expect(history).toEqual(['approved']);
  vi.advanceTimersByTime(1);
  await expect(waiting).rejects.toThrow('超时');
  await expect(approvals.resolveToolApproval(7, decision)).rejects.toThrow('失效');
  expect(history).toEqual(['approved', 'expired']);
  expect(prepareRendererExecution).not.toHaveBeenCalled();
  expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('claims an interaction before persistence and keeps identical IDs isolated across orchestrators', async () => {
  vi.useFakeTimers();
  const gate = barrier();
  const history: string[] = [];
  const activity: AgentToolActivitySnapshot = {
    ...ids, call: { id: 'c', input: {}, name: 'interaction.request' },
    id: 'tool', createdAt: 'now', ordinal: 1, revision: 1, status: 'awaiting_interaction', permissionBehavior: 'allow',
    interaction: { interactionId: 'i', status: 'pending',
      request: { kind: 'choice', prompt: 'pick', options: [{ id: 'opt', label: 'one' }] } },
  };
  const store: Partial<AgentSessionStore> = {
    resolveToolInteraction: async (_, resolution) => {
      history.push(resolution);
      await gate.ready;
      return activity;
    },
    updateRun: vi.fn(),
  };
  const answer = { ...scope, interactionId: 'i', response: { kind: 'choice' as const, selectedOptionIds: ['opt'] } };
  const sender = { id: 7, isDestroyed: () => false, send: vi.fn() } as Partial<WebContents>;
  const start = () => {
    const controller = new AbortController();
    const { waitForInteraction, submitInteraction } = createAgentInteractions(100);
    const waiting = waitForInteraction({
      ...context, activity, signal: controller.signal, sender: sender as WebContents, store: store as AgentSessionStore,
      onResolved: item => history.push(item.id),
    });
    return { controller, waiting, submitInteraction };
  };
  const first = start();
  const second = start();
  await expect(first.submitInteraction(7, { ...answer, libraryId: 6 })).rejects.toThrow('无权');
  const submitting = first.submitInteraction(7, answer);
  await expect(first.submitInteraction(7, answer)).rejects.toThrow('失效');
  first.controller.abort();
  second.controller.abort();
  expect(history).toEqual(['submitted', 'cancelled']);
  gate.open();
  const outcomes = await Promise.allSettled([submitting, first.waiting, second.waiting]);
  expect(outcomes).toEqual(Array(3).fill({ status: 'rejected', reason: expect.objectContaining({ name: 'AbortError' }) }));
  expect(history).toEqual(['submitted', 'cancelled', 'tool', 'tool']);
  expect(store.updateRun).not.toHaveBeenCalled();
  expect(sender.send).toHaveBeenCalledTimes(1);
  expect(sender.send).toHaveBeenCalledWith('agent:chat:event', expect.objectContaining({ type: 'tool-interaction-resolved' }));
  expect(vi.getTimerCount()).toBe(0);
});

it('drains failed saves per owner and run without waiting for unrelated saves', async () => {
  const gates = [barrier(), barrier()];
  const history: string[] = [];
  const media = createAgentMediaArtifacts({
    mediaArtifactStore: {
      release: vi.fn(),
      releaseOwner: async id => { history.push('owner-' + id); },
      releaseRun: async id => { history.push('run-' + id); },
      withOwnedFile: async (_, owner) => {
        history.push('start-' + owner.runId);
        await gates[owner.ownerWebContentsId - 1].ready;
        history.push('end-' + owner.runId);
        throw new Error('lease failed');
      },
    },
    mediaArtifactUploadManager: { upload: vi.fn() },
  }, {
    markRendererExecutionCommitted: vi.fn(),
    verifyRendererAccess: vi.fn(),
    claimRendererCapability: () => ({
      executionInput: { destination: 'local', outputFileName: 'file', snapshotHash: 'hash', preparedActionId: 'a' },
      signal: new AbortController().signal, beginCriticalSettlement: vi.fn(), onProgress: vi.fn(),
    }),
  }, () => undefined);
  const save = (id: number) => media.saveMediaArtifact({ id } as WebContents, {
    ...scope, runId: String(id), artifactId: 'file-' + id, defaultFileName: 'file', executionId: 'e-' + id,
    purpose: 'destination', snapshotHash: 'hash', preparedActionId: 'a',
  });
  const first = save(1);
  const other = save(2);
  await Promise.resolve();
  const owners = new Set<number>();
  media.collectSaveOwners(owners);
  expect(owners).toEqual(new Set([1, 2]));
  media.releaseOwner(1);
  const waiting = media.waitForRunSaves('1');
  expect(history).toEqual(['start-1', 'start-2']);
  gates[0].open();
  await expect(first).rejects.toThrow('lease failed');
  await waiting;
  await media.releaseRun('1');
  expect(history).toEqual(['start-1', 'start-2', 'end-1', 'owner-1', 'run-1']);
  expect(media.hasActiveSaves()).toBe(true);
  gates[1].open();
  await expect(other).rejects.toThrow('lease failed');
  expect(media.hasActiveSaves()).toBe(false);
});
