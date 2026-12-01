import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UploadProviderCheckAttempt } from '@/shared/upload-confirm-overlay';
import { openOverlay, openOverlaySession, openUploadConfirmOverlaySession } from './overlay.api';

describe('overlay api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the one-shot overlay API unchanged', async () => {
    const open = vi.fn().mockResolvedValue({ type: 'cancel' });
    vi.stubGlobal('window', {
      electronOverlay: { open, update: vi.fn() },
    });

    await expect(openOverlay('delete-confirm', {
      deleteCount: 1,
      isFolder: false,
      nodeName: 'demo.txt',
    })).resolves.toEqual({ type: 'cancel' });
    expect(open).toHaveBeenCalledWith('delete-confirm', {
      deleteCount: 1,
      isFolder: false,
      nodeName: 'demo.txt',
    });
  });

  it('uses one request id for a controlled overlay result and prop updates', async () => {
    const open = vi.fn().mockResolvedValue({ type: 'close' });
    const update = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('window', {
      electronOverlay: { open, update },
    });

    const initialProps = {
      fullName: 'demo',
      icon: {
        archiveMode: 0,
        builtInType: 'DEF',
        ext: '',
        fileName: 'demo',
        mimeType: '',
        nodeType: 'dir' as const,
        parentArchiveMode: 0,
        parentBuiltInType: 'DEF',
      },
      sections: [],
      title: '文件夹属性',
    };
    const session = openOverlaySession('node-properties', initialProps);
    const requestId = open.mock.calls[0]?.[2];

    expect(requestId).toMatch(/^[0-9a-f-]{36}$/i);
    await expect(session.updateProps({
      ...initialProps,
      sections: [{ title: '基本信息', items: [{ label: '大小', value: '1 KB' }] }],
    })).resolves.toBe(true);
    expect(update).toHaveBeenCalledWith(requestId, expect.objectContaining({
      sections: [{ title: '基本信息', items: [{ label: '大小', value: '1 KB' }] }],
    }));
    await expect(session.result).resolves.toEqual({ type: 'close' });
  });

  it('cancels the pending session using its original request id and returns the main result', async () => {
    let settle: (result: { type: 'cancel' }) => void = () => undefined;
    const open = vi.fn().mockImplementation(() => new Promise((resolve) => { settle = resolve; }));
    const cancel = vi.fn().mockImplementation(async () => {
      settle({ type: 'cancel' });
      return true;
    });
    vi.stubGlobal('window', { electronOverlay: { open, update: vi.fn(), cancel } });

    const session = openOverlaySession('delete-confirm', {
      deleteCount: 1, isFolder: false, nodeName: 'demo.txt',
    });
    const requestId = open.mock.calls[0]?.[2];
    await expect(session.cancel()).resolves.toBe(true);
    expect(cancel).toHaveBeenCalledWith(requestId);
    await expect(session.result).resolves.toEqual({ type: 'cancel' });

    cancel.mockResolvedValue(false);
    await expect(session.cancel()).resolves.toBe(false);
    expect(cancel).toHaveBeenLastCalledWith(requestId);
  });

  it('checks providers only for the owning upload session and discards work after cancellation', async () => {
    let settle!: (result: { type: 'cancel' }) => void;
    const open = vi.fn().mockImplementation(() => new Promise(resolve => { settle = resolve; }));
    let dispatch!: (attempt: UploadProviderCheckAttempt) => void;
    const unsubscribe = vi.fn();
    const onUploadProviderCheck = vi.fn().mockImplementation(listener => {
      dispatch = listener;
      return unsubscribe;
    });
    const reply = vi.fn().mockResolvedValue(true);
    const check = vi.fn().mockResolvedValueOnce({ available: false, message: '离线' });
    vi.stubGlobal('window', {
      electronOverlay: { open, onUploadProviderCheck, replyUploadProviderCheck: reply },
    });

    const session = openUploadConfirmOverlaySession({
      defaultProvider: 'offline',
      fileSummaries: [],
      providers: [],
      targetNode: { id: 1, key: 'dir', label: '素材', libraryId: 9, path: '/素材' },
    }, check);
    const requestId = open.mock.calls[0]?.[2];
    expect(onUploadProviderCheck.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
    dispatch({ requestId: 'other', attemptId: 'wrong', storageProvider: 'other' });
    dispatch({ requestId, attemptId: 'first', storageProvider: 'offline' });
    await Promise.resolve();
    expect(check.mock.calls).toEqual([['offline']]);
    expect(reply).toHaveBeenCalledWith({ requestId, attemptId: 'first', result: { available: false, message: '离线' } });

    let complete!: (result: { available: true }) => void;
    check.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    dispatch({ requestId, attemptId: 'second', storageProvider: 'online' });
    settle({ type: 'cancel' });
    await expect(session.result).resolves.toEqual({ type: 'cancel' });
    complete({ available: true });
    await Promise.resolve();
    expect(reply).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
