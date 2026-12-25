import { describe, expect, it, vi } from 'vitest';
import { resolveTextSaveFeedback, saveTextWithRevision, TextFileConflictError } from './text-viewer-save';
import { createTextContentRevision } from './text-viewer-session';
import { IpcRequestError } from '@/service/request/ipcRequest';

describe('text editor conditional save', () => {
  const detail = { id: 9, libraryId: 3, type: 'file' as const, name: 'file', parentId: 1, storageKey: 'old' };
  const saved = { ...detail, storageKey: 'new', storageBucket: 'bucket', storageProvider: 'store', mimeType: 'text/plain', fileSize: 6 };

  it.each(['detail', 'link', 'read'])('stops before the next request when the owner changes during %s', async stage => {
    let current = true;
    const deps = {
      detail: vi.fn(async () => { current = stage !== 'detail'; return detail; }),
      link: vi.fn(async () => { current = stage !== 'link'; return 'url'; }),
      read: vi.fn(async () => { current = false; return 'old'; }),
      update: vi.fn(),
    };
    await expect(saveTextWithRevision({
      libraryId: 3, nodeId: 9, baseRevision: await createTextContentRevision('old'), content: 'edited',
      assertCurrent: () => { if (!current) throw new Error('owner changed'); },
    }, deps)).rejects.toThrow('owner changed');
    expect(deps.link).toHaveBeenCalledTimes(stage === 'detail' ? 0 : 1);
    expect(deps.read).toHaveBeenCalledTimes(stage === 'read' ? 1 : 0);
    expect(deps.update).not.toHaveBeenCalled();
  });

  it('preserves the explicit empty condition for a known empty legacy file', async () => {
    const deps = {
      detail: async () => ({ ...detail, storageKey: undefined, fileSize: 0 }),
      link: vi.fn(), read: vi.fn(), update: vi.fn().mockResolvedValue(saved),
    };
    await saveTextWithRevision({ libraryId: 3, nodeId: 9, content: 'edited',
      baseRevision: await createTextContentRevision(''), assertCurrent: vi.fn() }, deps);
    expect(deps.link).not.toHaveBeenCalled();
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ expectedStorageKey: '', verifyTextSave: true }));
  });

  it.each(['detail', 'link'])('does not start the file read after cancellation during %s', async stage => {
    const controller = new AbortController();
    const deps = {
      detail: vi.fn(async () => {
        if (stage === 'detail') controller.abort();
        return detail;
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
      detail: vi.fn(async () => detail),
      link: vi.fn(async () => 'test-url'), read: vi.fn(async () => 'old content'),
      update: vi.fn(async () => {
        controller.abort();
        return saved;
      }),
    };
    const input = { nodeId: 9, libraryId: 3, content: 'edited', baseRevision: await createTextContentRevision('old content'),
      validationSignal: controller.signal, assertCurrent: vi.fn() };
    await expect(saveTextWithRevision(input, deps)).resolves.toMatchObject({ savedNode: { storageKey: 'new' } });
    expect(deps.read).toHaveBeenCalledWith('test-url', controller.signal);
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ expectedStorageKey: 'old', verifyTextSave: true }));
    await expect(saveTextWithRevision(input, deps)).rejects.toMatchObject({ name: 'AbortError' });
    expect(deps.detail).toHaveBeenCalledOnce();
  });

  it('blocks an outdated buffer before writing and guards against changes after validation', async () => {
    const deps = { detail: vi.fn(async () => ({ ...detail, storageKey: 'new' })),
      link: vi.fn(async () => 'test-url'), read: vi.fn(async () => 'new content'), update: vi.fn() };
    const input = { nodeId: 9, libraryId: 3, content: 'edited', baseRevision: await createTextContentRevision('old content'), assertCurrent: vi.fn() };
    await expect(saveTextWithRevision(input, deps)).rejects.toBeInstanceOf(TextFileConflictError);
    expect(deps.update).not.toHaveBeenCalled();
    input.baseRevision = await createTextContentRevision('new content');
    deps.update.mockRejectedValueOnce(new IpcRequestError('conflict', 409));
    await expect(saveTextWithRevision(input, deps)).rejects.toBeInstanceOf(TextFileConflictError);
    expect(deps.update).toHaveBeenCalledWith(expect.objectContaining({ expectedStorageKey: 'new' }));
    const unconfirmed = new IpcRequestError('unconfirmed', 500);
    deps.update.mockRejectedValueOnce(unconfirmed);
    await expect(saveTextWithRevision(input, deps)).rejects.toBe(unconfirmed);
    deps.update.mockResolvedValueOnce({ ...saved, storageKey: 'newer' });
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
