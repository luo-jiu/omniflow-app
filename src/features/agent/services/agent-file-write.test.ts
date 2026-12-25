import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { AgentToolExecutionRequest } from '@/shared/agent/agent.types';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import * as sessions from '@/modules/upload-center/services/upload-session.api';
import { UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';
import { UploadSessionExpiredError, UploadSessionNotFoundError } from '@/modules/upload-center/services/upload-session.api';
import { executeAgentFileWrite } from './agent-file-write';
import { AGENT_FILE_PATCH_EOF_FIXTURES } from '@/shared/agent/agent-file-patch.fixtures';

const digest = (text: string) => createHash('sha256').update(text).digest('hex');
function request(revision?: string): AgentToolExecutionRequest {
  return { toolName: 'file.write', executionId: 'e', sessionId: 's', runId: 'r',
    ownerScope: { accountScope: 'user:7', backendScope: 'https://test.invalid/api' },
    appContext: { libraryId: 3, platform: 'darwin' },
    input: { libraryId: 3, path: '/docs/test.cpp', content: '// 中文\nint main() {}', ...(revision ? { revision } : {}) },
  } as AgentToolExecutionRequest;
}
const parent = { id: 8, libraryId: 3, type: 'dir', name: 'docs', path: '/docs', parentId: 2 };
const receipt = { id: 9, parentId: 8, libraryId: 3, type: 'file', name: 'test', ext: 'cpp', storageKey: 'fixture' };
function dependencies() {
  return {
    assertOwner: vi.fn(),
    beforeCommit: vi.fn(async () => undefined),
    prepareMutation: vi.fn(async () => undefined),
    selectProvider: vi.fn(async () => ({ id: 'reachable-provider', label: 'Online storage' })),
    resolvePath: vi.fn(async (_library: number, _path: string, type?: string) => type === 'file' ? { ...receipt, path: '/docs/test.cpp' } : parent) as any,
    detail: vi.fn(async () => ({ id: 9, parentId: 8, libraryId: 3, name: 'test', type: 'file', storageKey: 'old-binding', fileSize: 3 })) as any,
    readBytes: vi.fn(async () => new TextEncoder().encode('old')),
    stage: vi.fn(async () => ({ filePath: '/tmp/synthetic-stage.txt' })),
    cleanup: vi.fn(async () => true),
    upload: vi.fn(async () => receipt) as any,
    update: vi.fn(async () => ({ id: 9, parentId: 8, libraryId: 3 })) as any,
    onCommitted: vi.fn(),
  };
}
describe('direct library file writes', () => {
  it.each(AGENT_FILE_PATCH_EOF_FIXTURES.filter(fixture => !fixture.coreOnly).flatMap(fixture =>
    (['preserve', 'ensure', 'remove'] as const).map(finalNewline => ({ ...fixture, finalNewline }))))('applies shared bytes fixture $name / $finalNewline through conditional library save', async fixture => {
      const deps = dependencies();
      deps.readBytes.mockResolvedValueOnce(new TextEncoder().encode(fixture.before));
      const value = request(); value.toolName = 'file.patch';
      value.input = { libraryId: 3, path: '/docs/test.cpp', revision: digest(fixture.before), format: 'context-v1',
        patch: fixture.patch, finalNewline: fixture.finalNewline };
      const output = await executeAgentFileWrite(value, deps);
      const after = fixture.expected[fixture.finalNewline];
      if (after === null) {
        expect(output.result).toMatchObject({ ok: false, data: { code: fixture.expectedErrorCode || 'PATCH_FINAL_NEWLINE_CONFLICT', phase: 'finalize', writeCommitState: 'uncommitted' } });
        expect(deps.prepareMutation).not.toHaveBeenCalled(); expect(deps.update).not.toHaveBeenCalled();
      } else if (after === fixture.before) {
        expect(output.result).toMatchObject({ ok: true, data: { changed: false, outcome: 'unchanged', writeCommitState: 'uncommitted' } });
        expect(deps.prepareMutation).not.toHaveBeenCalled(); expect(deps.update).not.toHaveBeenCalled();
      } else {
        expect(output.result).toMatchObject({ ok: true, data: { changed: true, revision: digest(after), writeCommitState: 'committed' } });
        expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ content: after, expectedStorageKey: 'old-binding' }));
        expect(deps.prepareMutation).toHaveBeenCalledWith(expect.objectContaining({ beforeBytes: new TextEncoder().encode(fixture.before),
          afterBytes: new TextEncoder().encode(after) }));
      }
    });
  it.each(['file.write', 'file.patch'])('returns an explicit no-op for %s without entering any side effect', async toolName => {
    const deps = dependencies();
    const value = request(digest('old'));
    value.toolName = toolName;
    value.input = { libraryId: 3, path: '/docs/test.cpp', revision: digest('old'), ...(toolName === 'file.patch'
      ? { format: 'context-v1', patch: '@@\n-old\n+old\n' } : { content: 'old' }) };
    expect(await executeAgentFileWrite(value, deps)).toMatchObject({ committed: false, result: { ok: true, data: {
      changed: false, outcome: 'unchanged', beforeRevision: digest('old'), afterRevision: digest('old'),
      writeCommitState: 'uncommitted', mutationCommitState: 'uncommitted',
    } } });
    for (const effect of [deps.prepareMutation, deps.beforeCommit, deps.update, deps.stage, deps.upload, deps.onCommitted]) {
      expect(effect).not.toHaveBeenCalled();
    }
  });
  it('preflights malformed context before reading storage or preparing a journal', async () => {
    const deps = dependencies();
    const value = request();
    value.toolName = 'file.patch';
    value.input = { libraryId: 3, path: '/docs/test.cpp', revision: digest('old'), format: 'context-v1', patch: '@@ function\n-old\n+new\n' };
    expect((await executeAgentFileWrite(value, deps)).result).toMatchObject({ ok: false, data: { phase: 'parse', writeCommitState: 'uncommitted' } });
    expect(deps.readBytes).not.toHaveBeenCalled();
    expect(deps.resolvePath).not.toHaveBeenCalled();
    expect(deps.prepareMutation).not.toHaveBeenCalled();
  });
  it('does not prepare or save a valid early hunk when a later hunk cannot match', async () => {
    const deps = dependencies();
    const before = 'alpha\nbeta\ngamma\n';
    deps.readBytes.mockResolvedValueOnce(new TextEncoder().encode(before));
    const value = request(); value.toolName = 'file.patch';
    value.input = { libraryId: 3, path: '/docs/test.cpp', revision: digest(before), format: 'context-v1',
      patch: '@@\n-alpha\n+ALPHA\n@@\n-missing\n+other\n' };
    expect((await executeAgentFileWrite(value, deps)).result).toMatchObject({ ok: false, data: { phase: 'match', writeCommitState: 'uncommitted' } });
    expect(deps.prepareMutation).not.toHaveBeenCalled(); expect(deps.update).not.toHaveBeenCalled();
  });
  it('does not stage or upload when no storage provider is reachable', async () => {
    const deps = dependencies();
    deps.selectProvider.mockRejectedValueOnce(new Error('offline'));
    const output = await executeAgentFileWrite(request(), deps);
    expect(output.result).toMatchObject({ ok: false, data: { writeCommitState: 'uncommitted' } });
    expect(output.result.message).toContain('没有可用');
    expect(deps.stage).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
  });
  it('creates through the existing upload chain with exclusive name protection', async () => {
    const deps = dependencies();
    const output = await executeAgentFileWrite(request(), deps);
    expect(deps.stage).toHaveBeenCalledWith('test.cpp', '// 中文\nint main() {}');
    expect(deps.upload).toHaveBeenCalledWith('/tmp/synthetic-stage.txt', 8, 3, expect.objectContaining({
      conflictPolicy: 'error', storageProvider: 'reachable-provider', strictParent: true,
      expectedFileName: 'test.cpp', assertCurrent: expect.any(Function),
    }));
    expect(output).toMatchObject({ committed: true, result: { ok: true, data: { path: '/docs/test.cpp', writeCommitState: 'committed', revision: digest('// 中文\nint main() {}') } } });
    expect(deps.cleanup).toHaveBeenCalledOnce();
  });
  it.each([{ id: 0 }, { id: '8' }, { type: 'file' }, { libraryId: 4 }, { path: '/other' }])(
    'rejects an inconsistent resolved directory before preparing a mutation: %o', async change => {
      const deps = dependencies();
      deps.resolvePath.mockResolvedValueOnce({ ...parent, ...change });
      const output = await executeAgentFileWrite(request(), deps);
      expect(output.result).toMatchObject({ ok: false, data: { writeCommitState: 'uncommitted' } });
      for (const effect of [deps.selectProvider, deps.prepareMutation, deps.stage, deps.upload, deps.onCommitted]) {
        expect(effect).not.toHaveBeenCalled();
      }
    },
  );
  it.each([
    { parentId: 2 }, { parentId: undefined }, { libraryId: 4 }, { libraryId: undefined },
    { id: 0 }, { id: 8 }, { id: '9' }, { type: 'dir' }, { name: 'other' }, { ext: 'txt' },
  ])('never confirms an inconsistent creation receipt or rewrites its destination: %o', async change => {
    const deps = dependencies();
    const notify = vi.fn();
    const unsubscribe = subscribeLibraryFileContentChanged(notify);
    try {
      deps.upload.mockResolvedValueOnce({ ...receipt, ...change });
      const output = await executeAgentFileWrite(request(), deps);
      expect(output.result).toMatchObject({ ok: false, data: {
        writeCommitState: 'commit_unknown', mutationCommitState: 'commit_unknown', operationId: 'e',
      } });
      expect(output.result.data).not.toHaveProperty('destination');
      expect(deps.upload).toHaveBeenCalledOnce();
      expect(deps.update).not.toHaveBeenCalled();
      expect(deps.cleanup).toHaveBeenCalledOnce();
      expect(deps.onCommitted).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    } finally { unsubscribe(); }
  });
  it.each([
    ['.env', '.env', 'env'], ['notes', 'notes', undefined], ['deep.tar.gz', 'deep.tar', 'gz'], ['x.x.x', 'x.x', 'x'],
  ])('accepts the direct-upload name split for %s', async (fileName, name, ext) => {
    const deps = dependencies();
    const value = request();
    value.input = { libraryId: 3, path: '/docs/' + fileName, content: 'ok' };
    deps.upload.mockResolvedValueOnce({ ...receipt, name, ext });
    expect(await executeAgentFileWrite(value, deps)).toMatchObject({
      committed: true, result: { ok: true, data: { destination: { kind: 'library', nodeId: 9, parentId: 8 } } },
    });
  });
  it('checks the read revision and sends the private storage token to conditional update', async () => {
    const deps = dependencies();
    const result = await executeAgentFileWrite(request(digest('old')), deps);
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 9, expectedStorageKey: 'old-binding' }));
    expect(result.result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain('old-binding');
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.prepareMutation).toHaveBeenCalledWith(expect.objectContaining({ scope: 'library', nodeId: 9,
      beforeRevision: digest('old'), afterRevision: digest('// 中文\nint main() {}'),
      beforeBytes: new TextEncoder().encode('old'), afterBytes: new TextEncoder().encode('// 中文\nint main() {}') }));
  });
  it('does not overwrite a changed revision or bypass a backend conflict', async () => {
    const deps = dependencies();
    const stale = await executeAgentFileWrite(request(digest('stale')), deps);
    expect(stale.result.message).toContain('已变化');
    expect(deps.update).not.toHaveBeenCalled();
    deps.update.mockRejectedValueOnce(new IpcRequestError('conflict', 409));
    const raced = await executeAgentFileWrite(request(digest('old')), deps);
    expect(raced.result).toMatchObject({ ok: false, data: { writeCommitState: 'uncommitted' } });
    expect(deps.update).toHaveBeenCalledOnce();
  });
  it('retains unknown commit state on transport failure and success on receipt delivery failure', async () => {
    const deps = dependencies();
    deps.upload.mockRejectedValueOnce(new UploadCommitUnknownError('upload', 'operation', new Error('connection closed')));
    expect((await executeAgentFileWrite(request(), deps)).result).toMatchObject({ ok: false, data: { writeCommitState: 'commit_unknown' } });
    deps.onCommitted.mockRejectedValueOnce(new Error('lost receipt'));
    expect(await executeAgentFileWrite(request(), deps)).toMatchObject({ committed: true, result: { ok: true } });
  });
  it('rejects wrong library and cancellation before any write', async () => {
    const deps = dependencies();
    const value = request();
    value.appContext.libraryId = 4;
    expect((await executeAgentFileWrite(value, deps)).result.ok).toBe(false);
    expect(deps.stage).not.toHaveBeenCalled();
    const controller = new AbortController(); controller.abort();
    expect((await executeAgentFileWrite(request(), { ...deps, signal: controller.signal })).result.data)
      .toMatchObject({ writeCommitState: 'uncommitted' });
  });
  it('does not fall back to an unconditional write on an old backend', async () => {
    const deps = dependencies();
    deps.update.mockRejectedValueOnce(new IpcRequestError('not found', 404));
    expect((await executeAgentFileWrite(request(digest('old')), deps)).result)
      .toMatchObject({ ok: false, data: { writeCommitState: 'uncommitted' } });
    expect(deps.update).toHaveBeenCalledOnce();
    expect(deps.upload).not.toHaveBeenCalled();
  });
  it('cleans staging when cancelled before upload and preserves a commit after cancellation', async () => {
    const controller = new AbortController();
    const deps = dependencies();
    deps.stage.mockImplementationOnce(async () => { controller.abort(); return { filePath: '/tmp/test-stage' }; });
    expect((await executeAgentFileWrite(request(), { ...deps, signal: controller.signal })).result.data)
      .toMatchObject({ writeCommitState: 'uncommitted' });
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.cleanup).toHaveBeenCalledWith('/tmp/test-stage');
    const afterCommit = new AbortController();
    deps.upload.mockImplementationOnce(async () => { afterCommit.abort(); return receipt; });
    expect(await executeAgentFileWrite(request(), { ...deps, signal: afterCommit.signal }))
      .toMatchObject({ committed: true, result: { ok: true } });
  });
  it.each([new Error('MinIO offline'), new UploadSessionExpiredError(), new UploadSessionNotFoundError()])(
    'reports pre-commit upload failure as uncommitted: %s', async error => {
      const deps = dependencies();
      deps.upload.mockRejectedValueOnce(error);
      expect((await executeAgentFileWrite(request(), deps)).result.data).toMatchObject({ writeCommitState: 'uncommitted' });
      expect(deps.beforeCommit).not.toHaveBeenCalled();
    },
  );
  it('enters commit settlement before PUT and never writes if the phase acknowledgment fails', async () => {
    const deps = dependencies();
    deps.beforeCommit.mockRejectedValueOnce(new Error('run cancelled'));
    expect((await executeAgentFileWrite(request(digest('old')), deps)).result.data).toMatchObject({ writeCommitState: 'uncommitted' });
    expect(deps.update).not.toHaveBeenCalled();
    deps.update.mockRejectedValueOnce(new Error('lost PUT receipt'));
    expect((await executeAgentFileWrite(request(digest('old')), deps)).result.data).toMatchObject({ writeCommitState: 'commit_unknown' });
  });
  it('refuses mutations without a successful private snapshot transport', async () => {
    const deps = dependencies();
    const missing = await executeAgentFileWrite(request(digest('old')), { ...deps, prepareMutation: undefined });
    expect(missing.result).toMatchObject({ ok: false, data: { writeCommitState: 'uncommitted' } });
    deps.prepareMutation.mockRejectedValueOnce(new Error('snapshot quota'));
    expect((await executeAgentFileWrite(request(digest('old')), deps)).result.ok).toBe(false);
    expect(deps.update).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
  });
  it('applies the common patch engine before the existing conditional saved update', async () => {
    const before = '\uFEFFalpha\r\nbeta\nlast';
    const deps = dependencies();
    deps.readBytes.mockResolvedValueOnce(new TextEncoder().encode(before));
    const value = request();
    value.toolName = 'file.patch';
    value.input = { libraryId: 3, path: '/docs/test.cpp', expectedRevision: digest(before), patch: '@@ -2 +2 @@\n-beta\n+中文😀\n' };
    const outcome = await executeAgentFileWrite(value, deps);
    const after = '\uFEFFalpha\r\n中文😀\nlast';
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ content: after, expectedStorageKey: 'old-binding' }));
    expect(outcome).toMatchObject({ committed: true, result: { ok: true, data: { additions: 1, deletions: 1,
      hunks: 1, revision: digest(after), writeCommitState: 'committed' } } });
    expect(JSON.stringify(outcome)).not.toContain('alpha');
  });
  it('rejects stale patch versions, context mismatch and non-library scope before commit', async () => {
    const deps = dependencies();
    const value = request();
    value.toolName = 'file.patch';
    value.input = { libraryId: 3, path: '/docs/test.cpp', revision: digest('old'),
      patch: '@@ -1 +1 @@\n-mismatch\n+new\n' };
    expect((await executeAgentFileWrite(value, deps)).result).toMatchObject({ ok: false, data: { code: 'PATCH_CONTEXT_MISMATCH' } });
    value.input = { ...(value.input as object), revision: digest('stale') };
    expect((await executeAgentFileWrite(value, deps)).result).toMatchObject({ ok: false, data: { code: 'REVISION_CONFLICT' } });
    value.input = { ...(value.input as object), scope: 'host' };
    expect((await executeAgentFileWrite(value, deps)).result.ok).toBe(false);
    expect(deps.update).not.toHaveBeenCalled();
    expect(deps.prepareMutation).not.toHaveBeenCalled();
  });
});

describe('agent creation through direct upload', () => {
  it.each(['success', 'missing parent', 'old server', 'phase refused', 'owner changed', 'stage renamed',
    'cancel during commit', 'switch during commit'])(
    'preserves the approved destination, commit boundary and cleanup on %s', async scenario => {
      const deps = dependencies();
      const controller = new AbortController();
      const expiresAt = new Date(Date.now() + 60_000).toISOString();
      const size = new TextEncoder().encode('// 中文\nint main() {}').length;
      const put = vi.fn(async () => ({ etag: 'fixture', sourceVersion: 'v1', sourceSize: size }));
      const init = vi.spyOn(sessions, 'initUploadSession').mockResolvedValue({
        uploadId: 'upload', mode: 'single', partSize: size, totalParts: 1, expiresAt, storageKey: receipt.storageKey,
      });
      vi.spyOn(sessions, 'signUploadParts').mockResolvedValue({
        parts: [{ partNumber: 1, url: 'https://storage.invalid/fixture', expiresAt }], expiresAt,
      });
      const node = { ...receipt, fileSize: size, parentId: scenario === 'old server' ? 2 : 8 };
      const switchOwner = () => deps.assertOwner.mockImplementation(() => { throw new Error('owner changed'); });
      const complete = vi.spyOn(sessions, 'completeUploadSession').mockImplementation(async () => {
        if (scenario === 'cancel during commit') controller.abort();
        if (scenario === 'switch during commit') switchOwner();
        return node;
      });
      const query = vi.spyOn(sessions, 'reconcileUploadCompletion').mockResolvedValue({ state: 'committed', node });
      const abort = vi.spyOn(sessions, 'abortUploadSession').mockResolvedValue(undefined);
      vi.stubGlobal('window', { electronAPI: {
        getTempImportFileInfo: async (filePath: string) => {
          if (scenario === 'owner changed') switchOwner();
          return { filePath, size, name: scenario === 'stage renamed' ? 'other.cpp' : 'test.cpp' };
        },
        uploadPresignedPut: put, uploadAbort: vi.fn(), onUploadProgress: () => vi.fn(),
      } });
      try {
        if (scenario === 'missing parent') init.mockRejectedValueOnce(new UploadSessionNotFoundError());
        if (scenario === 'phase refused') deps.beforeCommit.mockRejectedValueOnce(new Error('stopped'));
        const output = await executeAgentFileWrite(request(), { ...deps, signal: controller.signal, upload: undefined });
        const committed = scenario === 'success' || scenario === 'cancel during commit';
        const unknown = scenario === 'old server' || scenario === 'switch during commit';
        expect(output.result).toMatchObject({ ok: committed, data: {
          writeCommitState: committed ? 'committed' : unknown ? 'commit_unknown' : 'uncommitted',
        } });
        const started = !['owner changed', 'stage renamed'].includes(scenario);
        expect(init).toHaveBeenCalledTimes(started ? 1 : 0);
        if (started) expect(init.mock.calls[0][0]).toMatchObject({
          strictParent: true, libraryId: 3, parentId: 8, fileName: 'test.cpp', storageProvider: 'reachable-provider',
        });
        expect(put).toHaveBeenCalledTimes(started && scenario !== 'missing parent' ? 1 : 0);
        expect(complete).toHaveBeenCalledTimes(committed || unknown ? 1 : 0);
        expect(query).toHaveBeenCalledTimes(scenario === 'old server' ? 1 : 0);
        if (scenario === 'old server') expect(query.mock.calls[0][0]).toBe(complete.mock.calls[0][0].clientOperationId);
        expect(abort).toHaveBeenCalledTimes(scenario === 'phase refused' ? 1 : 0);
        expect(deps.onCommitted).toHaveBeenCalledTimes(committed ? 1 : 0);
        expect(deps.cleanup).toHaveBeenCalledOnce();
        if (committed) {
          const order = [deps.prepareMutation, deps.stage, init, put, deps.beforeCommit, complete, deps.onCommitted, deps.cleanup]
            .map(spy => spy.mock.invocationCallOrder[0]);
          expect(order).toEqual([...order].sort((a, b) => a - b));
        }
      } finally {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
      }
    },
  );
});
