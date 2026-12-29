import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_LIBRARY_BATCH_LIMITS } from '@/shared/agent/agent-library-batch';
import type { AgentToolExecutionRequest } from '@/shared/agent/agent.types';
import { executeAgentLibraryBatch } from './agent-library-batch';
import { executeAgentLibraryAction } from './agent-library-actions';
import { readAgentLibraryNode } from './agent-library.api';
import { executeAgentNodeConfigure } from './agent-node-configure';

vi.mock('./agent-library-actions', async importOriginal => ({
  ...await importOriginal<typeof import('./agent-library-actions')>(), executeAgentLibraryAction: vi.fn(),
}));
vi.mock('./agent-library.api', () => ({ readAgentLibraryNode: vi.fn() }));
vi.mock('./agent-node-configure', () => ({ executeAgentNodeConfigure: vi.fn() }));

const request = (actions: unknown[]): AgentToolExecutionRequest => ({
  executionId: 'batch-1', toolName: 'library.batch', input: { libraryId: 3, actions },
  appContext: { libraryId: 3, platform: 'darwin', selectedNodeIds: [] },
  ownerScope: { accountScope: 'user:7', backendScope: 'https://test.invalid/api' },
  runId: 'r', sessionId: 's',
});

describe('executeAgentLibraryBatch', () => {
  beforeEach(() => vi.resetAllMocks());

  it('requires the library stamped by main and enforces the same action limit before dispatch', async () => {
    const action = () => ({ operation: 'file.rename', nodeId: 11, name: 'new.txt' });
    const actions = Array.from({ length: AGENT_LIBRARY_BATCH_LIMITS.maxItems }, action);
    for (const input of [{ actions }, { actions, libraryId: 3, usage: 'content' }, { actions, libraryId: 4 }, { libraryId: 3, actions: [] }, { libraryId: 3, actions: [...actions, action()] }]) {
      expect((await executeAgentLibraryBatch({ ...request([]), input })).result.ok).toBe(false);
    }
    expect(executeAgentLibraryAction).not.toHaveBeenCalled();
    vi.mocked(executeAgentLibraryAction).mockResolvedValue({ committed: true, result: { ok: true } });
    const onCommitted = vi.fn();
    const outcome = await executeAgentLibraryBatch(request(actions), { onCommitted });
    expect(outcome.result.data).toMatchObject({ counts: { committed: actions.length } });
    expect(executeAgentLibraryAction).toHaveBeenCalledTimes(actions.length);
    expect(onCommitted).toHaveBeenCalledOnce();
  });

  it('uses the default metadata reader for tag updates and keeps a single batch receipt', async () => {
    const node = { id: 11, libraryId: 3, parentId: 10, name: 'a', type: 'file' as const, path: '/docs/a' };
    vi.mocked(readAgentLibraryNode).mockResolvedValue(node);
    const deps = {
      assertOwner: vi.fn(), reportProgress: vi.fn(async () => true), beforeCommit: vi.fn(async () => undefined), onCommitted: vi.fn(), notifyMutated: vi.fn(),
      updateNodeTags: vi.fn(async () => ({ nodeId: 11, libraryId: 3, parentId: 10, tagIds: [1], affectedParentIds: [10], dryRun: false })),
    };
    const outcome = await executeAgentLibraryBatch(request([
      { operation: 'tag.update', nodeId: 11, addTagIds: [1], removeTagIds: [2] },
    ]), deps);
    expect(readAgentLibraryNode).toHaveBeenCalledWith(3, 11);
    expect(deps.beforeCommit).toHaveBeenCalledOnce();
    expect(deps.updateNodeTags).toHaveBeenCalledWith(11, { libraryId: 3, addTagIds: [1], removeTagIds: [2] });
    expect(outcome).toMatchObject({ committed: true, result: { data: {
      operationId: 'batch-1', affectedParentIds: [10], results: [{ operation: 'tag.update', nodeId: 11, status: 'committed' }],
    } } });
    expect(deps.onCommitted).toHaveBeenCalledOnce();
    expect(deps.onCommitted).toHaveBeenCalledWith(outcome.result);
  });

  it('refuses invalid operations and ambiguous tag targets without skipping a later valid item', async () => {
    const readLibraryNode = vi.fn();
    vi.mocked(executeAgentLibraryAction).mockResolvedValueOnce({ committed: true, result: { ok: true } });
    const outcome = await executeAgentLibraryBatch(request([
      { operation: 'tag.update', path: '/docs/a', nodeId: 21, addTagIds: [1] },
      { operation: 'tag.update', path: '/docs/a', addTagIds: [1] },
      { operation: 'file.delete', nodeId: 11 },
      { operation: 'tag.update', nodeId: 11, usage: 'content', addTagIds: [8] },
      { operation: 'file.rename', nodeId: 11, name: 'new.txt', addTagIds: [8] },
      { operation: 'file.rename', nodeId: 11, name: 'new.txt' },
    ]), { assertOwner: vi.fn(), readLibraryNode });
    expect(readLibraryNode).not.toHaveBeenCalled();
    expect(readAgentLibraryNode).not.toHaveBeenCalled();
    expect(executeAgentLibraryAction).toHaveBeenCalledOnce();
    expect(outcome.result.data).toMatchObject({ counts: { uncommitted: 5, committed: 1 } });
  });

  it('never reports a retired-only plan as a successful batch', async () => {
    const action = { operation: 'tag.update', nodeId: 11, usage: 'content', addTagIds: [8] };
    const outcome = await executeAgentLibraryBatch(request([action]));
    expect(outcome.result).toMatchObject({ ok: false, data: {
      mutationCommitState: 'uncommitted', results: [{ status: 'uncommitted', message: expect.stringContaining('文件标签') }],
    } });
    expect(readAgentLibraryNode).not.toHaveBeenCalled();
    expect(executeAgentLibraryAction).not.toHaveBeenCalled();
  });

  it('checks the owner before the initial tag read and revalidates node identity before writing', async () => {
    const input = request([{ operation: 'tag.update', nodeId: 11, addTagIds: [1] }]);
    const deps = { assertOwner: vi.fn(), beforeCommit: vi.fn(), updateNodeTags: vi.fn() };
    deps.assertOwner.mockImplementationOnce(() => { throw new Error('owner changed'); });
    expect((await executeAgentLibraryBatch(input, deps)).result.data).toMatchObject({ counts: { uncommitted: 1 } });
    expect(readAgentLibraryNode).not.toHaveBeenCalled();
    const node = { id: 11, libraryId: 3, parentId: 10, name: 'a', type: 'file' as const, path: '/docs/a' };
    vi.mocked(readAgentLibraryNode).mockResolvedValueOnce(node).mockResolvedValueOnce({ ...node, parentId: 20 });
    expect((await executeAgentLibraryBatch(input, deps)).result.data).toMatchObject({ counts: { uncommitted: 1 } });
    expect(deps.beforeCommit).not.toHaveBeenCalled();
    expect(deps.updateNodeTags).not.toHaveBeenCalled();
  });

  it('keeps directory configuration receipts and perception in the same per-item batch model', async () => {
    const node = { id: 20, libraryId: 3, parentId: 10, type: 'dir' as const, name: 'comic', builtInType: 'COMIC' as const, archiveMode: 1 as const };
    vi.mocked(executeAgentNodeConfigure).mockResolvedValueOnce({ committed: true, result: { ok: true, data: { nodeId: 20,
      mutationCommitState: 'committed', affectedParentIds: [10, 20], node, requestedConfig: { builtInType: 'COMIC', archiveMode: 1 }, configVerification: 'verified' } },
      perception: { knownNodes: [node], selectedNodes: [], collectedAt: '' } })
      .mockResolvedValueOnce({ result: { ok: false, data: { mutationCommitState: 'commit_unknown' } } });
    const callback = vi.fn();
    const result = await executeAgentLibraryBatch(request([{ operation: 'node.configure', nodeId: 20, builtInType: 'COMIC' }, { operation: 'node.configure', nodeId: 21, builtInType: 'ASMR' }]), { onCommitted: callback });
    expect(result).toMatchObject({ committed: true, result: { data: { affectedParentIds: [10, 20], counts: { committed: 1, commit_unknown: 1 },
      results: [{ status: 'committed', currentConfig: { builtInType: 'COMIC', archiveMode: 1 }, configVerification: 'verified' }, { status: 'commit_unknown' }] } }, perception: { knownNodes: [node] } });
    expect(callback).toHaveBeenCalledTimes(1);
    expect(vi.mocked(executeAgentNodeConfigure).mock.calls[0][1]?.onCommitted).toBeUndefined();
  });
  it('keeps partial success and classifies conflict and commit_unknown independently', async () => {
    vi.mocked(executeAgentLibraryAction)
      .mockResolvedValueOnce({ result: { ok: true, message: '已复制', data: { mutationCommitState: 'committed', nodeId: 10 } } })
      .mockResolvedValueOnce({ result: { ok: false, message: '目标已存在，产生冲突', data: { mutationCommitState: 'uncommitted' } } })
      .mockResolvedValueOnce({ result: { ok: false, message: '网络中断', data: { mutationCommitState: 'commit_unknown' } } });
    const outcome = await executeAgentLibraryBatch(request([{ operation: 'file.copy', nodeId: 1 }, { operation: 'file.move', nodeId: 2 }, { operation: 'file.rename', nodeId: 3 }]));
    expect(outcome.result.data).toMatchObject({ counts: { committed: 1, conflict: 1, commit_unknown: 1 }, mutationCommitState: 'committed' });
  });

  it('cancels the current and all not-started items', async () => {
    const controller = new AbortController();
    vi.mocked(executeAgentLibraryAction).mockImplementationOnce(async () => { controller.abort(); throw Object.assign(new Error('cancel'), { name: 'AbortError' }); });
    const outcome = await executeAgentLibraryBatch(request([{ operation: 'file.copy', nodeId: 1 }, { operation: 'file.copy', nodeId: 2 }]), { signal: controller.signal });
    expect(outcome.result.data).toMatchObject({ counts: { cancelled: 2 } });
  });
});
