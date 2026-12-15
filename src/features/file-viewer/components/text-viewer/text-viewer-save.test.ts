import { describe, expect, it, vi } from 'vitest';
import { resolveTextSaveFeedback, saveTextWithRevision, TextFileConflictError } from './text-viewer-save';
import { createTextContentRevision } from './text-viewer-session';
import { IpcRequestError } from '@/service/request/ipcRequest';

describe('text editor conditional save', () => {
  it.each(['detail', 'link'])('does not start the file read after cancellation during %s', async stage => {
    const controller = new AbortController();
    const deps = {
      detail: vi.fn(async () => {
        if (stage === 'detail') controller.abort();
        return { id: 9, libraryId: 3, type: 'file' as const, storageKey: 'old', name: 'file', parentId: 1 };
      }),
      link: vi.fn(async () => { if (stage === 'link') controller.abort(); return 'test-url'; }),
      read: vi.fn(), update: vi.fn(),
    };
    const input = { nodeId: 9, libraryId: 3, content: 'edited', baseRevision: 'old',
      validationSignal: controller.signal, assertCurrent: vi.fn() };
    await expect(saveTextWithRevision(input, deps)).rejects.toMatchObject({ name: 'AbortError' });
    expect(deps.link).toHaveBeenCalledTimes(stage === 'link' ? 1 : 0);
    expect(deps.read).not.toHaveBeenCalled();
    expect(deps.update).not.toHaveBeenCalled();
  });

  it('finishes an already submitted conditional write after validation is cancelled', async () => {
    const controller = new AbortController();
    const deps = {
      detail: vi.fn(async () => ({ id: 9, libraryId: 3, type: 'file' as const, storageKey: 'old', name: 'file', parentId: 1 })),
      link: vi.fn(async () => 'test-url'), read: vi.fn(async () => 'old content'),
      update: vi.fn(async () => {
        controller.abort();
        return { id: 9, libraryId: 3, type: 'file' as const, storageKey: 'new', name: 'file', parentId: 1 };
      }),
    };
    const input = { nodeId: 9, libraryId: 3, content: 'edited', baseRevision: await createTextContentRevision('old content'),
      validationSignal: controller.signal, assertCurrent: vi.fn() };
    await expect(saveTextWithRevision(input, deps)).resolves.toMatchObject({ savedNode: { storageKey: 'new' } });
    expect(deps.read).toHaveBeenCalledWith('test-url', controller.signal);
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ expectedStorageKey: 'old' }));
    await expect(saveTextWithRevision(input, deps)).rejects.toMatchObject({ name: 'AbortError' });
    expect(deps.detail).toHaveBeenCalledOnce();
  });

  it('blocks an outdated buffer before writing and guards against changes after validation', async () => {
    const deps = { detail: vi.fn(async () => ({ id: 9, libraryId: 3, type: 'file', storageKey: 'new' })) as any,
      link: vi.fn(async () => 'test-url'), read: vi.fn(async () => 'new content'), update: vi.fn() };
    const input = { nodeId: 9, libraryId: 3, content: 'edited', baseRevision: await createTextContentRevision('old content'), assertCurrent: vi.fn() };
    await expect(saveTextWithRevision(input, deps)).rejects.toBeInstanceOf(TextFileConflictError);
    expect(deps.update).not.toHaveBeenCalled();
    input.baseRevision = await createTextContentRevision('new content');
    deps.update.mockRejectedValueOnce(new IpcRequestError('conflict', 409));
    await expect(saveTextWithRevision(input, deps)).rejects.toBeInstanceOf(TextFileConflictError);
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ expectedStorageKey: 'new' }));
    deps.update.mockResolvedValueOnce({ id: 9 });
    await expect(saveTextWithRevision(input, deps)).resolves.toMatchObject({ savedNode: { id: 9 } });
  });
});

describe('Text viewer save feedback', () => {
  it('does not claim follow-up edits were persisted when the draft flush failed', () => {
    expect(resolveTextSaveFeedback({
      draftCleanupFailed: false,
      editedDuringSave: true,
      followUpDraftPersisted: false,
    })).toEqual({
      level: 'warning',
      messageKey: 'viewer.text.followUpDraftFailed',
    });
  });

  it('reports draft cleanup failures without adding a contradictory success message', () => {
    expect(resolveTextSaveFeedback({
      draftCleanupFailed: true,
      editedDuringSave: false,
      followUpDraftPersisted: true,
    }).level).toBe('warning');
  });

  it('confirms persisted edits only after a successful follow-up flush', () => {
    expect(resolveTextSaveFeedback({
      draftCleanupFailed: false,
      editedDuringSave: true,
      followUpDraftPersisted: true,
    })).toEqual({
      level: 'success',
      messageKey: 'viewer.text.savedWithDraft',
    });
  });
});
