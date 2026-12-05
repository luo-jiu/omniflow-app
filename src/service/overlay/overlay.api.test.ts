import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UploadProviderCheckAttempt } from '@/shared/upload-confirm-overlay';
import type { PickerActionAttempt } from '@/shared/browser-library-picker';
import { openBrowserLibraryPicker, openOverlay, openOverlaySession, openUploadConfirmOverlaySession } from './overlay.api';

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

  it('routes concurrent main and auxiliary picker reads to the opening sessions and ignores late callbacks', async () => {
    const listeners = new Set<(attempt: PickerActionAttempt) => void>();
    const handles = [vi.fn().mockResolvedValue({ type: 'ack' }), vi.fn().mockResolvedValue({ type: 'ack' })];
    const ends: Array<(result: { type: 'cancel' }) => void> = [];
    const open = vi.fn(() => new Promise(resolve => ends.push(resolve)));
    const openWorkspaceLibraryPicker = vi.fn(() => new Promise(resolve => ends.push(resolve)));
    const reply = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('window', { electronOverlay: {
      open, openWorkspaceLibraryPicker, replyLibraryPickerAction: reply,
      onLibraryPickerAction: (cb: (attempt: PickerActionAttempt) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
    } });
    const child = { windowId: 'child-demo', libraryId: 3 };
    const props = { libraryId: 3, mode: 'capture' as const };
    const main = openBrowserLibraryPicker(undefined, props, handles[0]);
    const auxiliary = openBrowserLibraryPicker(child, props, handles[1]);
    const mainId = (open.mock.calls[0] as unknown as [string, unknown, string])[2];
    const childId = (openWorkspaceLibraryPicker.mock.calls[0] as unknown as [unknown, string])[1];
    const dispatch = (requestId: string) => listeners.forEach(cb => cb({ requestId, attemptId: 'attempt', action: { type: 'retry-providers' } }));
    dispatch(childId);
    await Promise.resolve();
    expect(handles[0]).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(child, { requestId: childId, attemptId: 'attempt', result: { type: 'ack' } });
    dispatch(mainId);
    await Promise.resolve();
    expect(reply).toHaveBeenCalledWith(undefined, { requestId: mainId, attemptId: 'attempt', result: { type: 'ack' } });
    ends[1]({ type: 'cancel' }); await auxiliary.result;
    dispatch(childId);
    expect(handles[1]).toHaveBeenCalledOnce();
    ends[0]({ type: 'cancel' }); await main.result;
    expect(listeners.size).toBe(0);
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
