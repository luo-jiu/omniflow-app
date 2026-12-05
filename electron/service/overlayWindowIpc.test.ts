import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OverlayWindowController } from './overlayWindowController';
import type { BrowserWindow } from 'electron';
import { DISPATCH_PICKER_ACTION, REPLY_PICKER_ACTION, REQUEST_PICKER_ACTION, type BrowserLibraryPickerProps } from '../../src/shared/browser-library-picker';
import {
  DISPATCH_UPLOAD_PROVIDER_CHECK,
  REPLY_UPLOAD_PROVIDER_CHECK,
  REQUEST_UPLOAD_PROVIDER_CHECK,
} from '../../src/shared/upload-confirm-overlay';

const ipc = vi.hoisted(() => ({
  handlers: new Map<string, (event: any, payload: any) => any>(),
  listeners: new Map<string, (event: any, payload: any) => void>(),
  showOpenDialog: vi.fn(),
}));
vi.mock('electron', () => ({
  dialog: { showOpenDialog: ipc.showOpenDialog },
  ipcMain: {
    handle: (channel: string, callback: any) => ipc.handlers.set(channel, callback),
    on: (channel: string, callback: any) => ipc.listeners.set(channel, callback),
  },
}));

import { registerOverlayWindowIpcHandlers, type OverlayWindowMainAccess } from './overlayWindowIpc';

const REQUEST_A = '00000000-0000-4000-8000-000000000001';
const REQUEST_B = '00000000-0000-4000-8000-000000000002';
const REQUEST_C = '00000000-0000-4000-8000-000000000003';

let nextSenderId = 0;
function createSender() {
  const id = ++nextSenderId;
  return Object.assign(new EventEmitter(), {
    id,
    mainFrame: { url: 'file:///app/index.html#/libraries/3', processId: id + 100, routingId: id + 200, send: vi.fn() },
    isDestroyed: () => false,
  });
}

function createWindow() {
  return Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: createSender(),
    getMediaSourceId: () => 'window:100:0', getParentWindow: () => null }) as unknown as BrowserWindow;
}

function eventFor(sender: ReturnType<typeof createSender>) {
  return { sender, senderFrame: sender.mainFrame };
}

function createController() {
  return {
    ensureReady: vi.fn().mockResolvedValue(undefined),
    markReady: vi.fn(),
    getWindow: vi.fn().mockReturnValue(createWindow()),
    showSpec: vi.fn(),
    updateSpec: vi.fn(),
    dismissSpec: vi.fn(),
    setClickThrough: vi.fn(),
    hideIdle: vi.fn(),
    restoreActive: vi.fn(),
    syncBoundsFromMain: vi.fn(),
    destroy: vi.fn(),
  } satisfies OverlayWindowController;
}

describe('overlay session cancellation IPC', () => {
  let controller: ReturnType<typeof createController>;
  let sender: ReturnType<typeof createSender>;
  let access: OverlayWindowMainAccess;

  function hostEvent() {
    const sender = controller.getWindow()!.webContents;
    return { sender, senderFrame: sender.mainFrame };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    ipc.handlers.clear();
    ipc.listeners.clear();
    ipc.showOpenDialog.mockReset();
    controller = createController();
    sender = createSender();
    access = registerOverlayWindowIpcHandlers(controller, undefined, () => ({ webContents: sender }) as unknown as BrowserWindow);
    ipc.listeners.get('overlay:host:ready')!(hostEvent(), undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  function open(requestId: string, owner = sender): Promise<unknown> {
    return ipc.handlers.get('overlay:open')!(eventFor(owner), {
      requestId, type: 'delete-confirm', props: { nodeName: requestId },
    });
  }

  function cancel(requestId: unknown, owner = sender): boolean {
    return ipc.handlers.get('overlay:cancel')!(eventFor(owner), { requestId });
  }

  function resolve(requestId: string) {
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), { requestId, result: { type: 'confirm' } });
  }

  function openUpload(requestId = REQUEST_A) {
    return ipc.handlers.get('overlay:open')!(eventFor(sender), {
      requestId,
      type: 'upload-confirm',
      props: { providers: [{ alias: 'offline' }, { alias: 'online' }] },
    }) as Promise<unknown>;
  }

  const pickerProps: BrowserLibraryPickerProps = { libraryId: 3, mode: 'capture', storage: { state: 'ready', preferred: '', options: [] } };
  function openPicker(requestId = REQUEST_A, props = pickerProps) {
    return ipc.handlers.get('overlay:open')!(eventFor(sender), { requestId, type: 'browser-library-picker', props });
  }

  it('uses the current overlay window and remembered directory, then confirms the local target verified by its owner', async () => {
    const picker = openPicker(REQUEST_A, { ...pickerProps, mode: 'capture-save' });
    const read = ipc.handlers.get(REQUEST_PICKER_ACTION)!;
    const reply = ipc.handlers.get(REPLY_PICKER_ACTION)!;
    const getDefault = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'local-directory' } });
    const [, initial] = sender.mainFrame.send.mock.lastCall!;
    const stored = { type: 'local-directory', directoryPath: '/Users/Shared/Clips' };
    expect(reply(eventFor(sender), { ...initial, result: stored })).toBe(true);
    await expect(getDefault).resolves.toEqual(stored);

    let choose!: (selection: { canceled: boolean; filePaths: string[] }) => void;
    ipc.showOpenDialog.mockImplementationOnce(() => new Promise(resolve => { choose = resolve; }));
    const request = { requestId: REQUEST_A, action: { type: 'pick-local-directory', directoryPath: '/untrusted' } };
    expect(read(eventFor(sender), request)).toEqual({ type: 'failed' });
    const picked = read(hostEvent(), request);
    expect(read(hostEvent(), request)).toEqual({ type: 'failed' });
    expect(ipc.showOpenDialog).toHaveBeenCalledTimes(1);
    expect(ipc.showOpenDialog).toHaveBeenCalledWith(controller.getWindow(), expect.objectContaining({ defaultPath: stored.directoryPath }));
    vi.advanceTimersByTime(45_000);
    choose({ canceled: false, filePaths: ['/User/Selected'] });
    await vi.advanceTimersByTimeAsync(0);
    const [, attempt] = sender.mainFrame.send.mock.lastCall!;
    expect(attempt.action).toEqual({ type: 'pick-local-directory', directoryPath: '/User/Selected' });
    const confirmed = { type: 'local-directory', directoryPath: '/User/Selected' };
    expect(reply(eventFor(sender), { ...attempt, result: confirmed })).toBe(true);
    await expect(picked).resolves.toEqual(confirmed);
    ipc.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    const cancelledPick = read(hostEvent(), request);
    await vi.advanceTimersByTimeAsync(0);
    const [, cancelledAttempt] = sender.mainFrame.send.mock.lastCall!;
    expect(cancelledAttempt.action).toEqual({ type: 'pick-local-directory', directoryPath: null });
    expect(reply(eventFor(sender), { ...cancelledAttempt, result: confirmed })).toBe(true);
    await expect(cancelledPick).resolves.toEqual(confirmed);
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), { requestId: REQUEST_A, result: { type: 'local' } });
    await expect(picker).resolves.toEqual({ type: 'local' });

    const next = openPicker(REQUEST_B, { ...pickerProps, mode: 'capture-save' });
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), { requestId: REQUEST_B, result: { type: 'local', directoryPath: '/untrusted' } });
    await expect(next).resolves.toEqual({ type: 'cancel' });
  });

  it('discards a native directory picker result after its workspace reloads', async () => {
    const picker = openPicker(REQUEST_A, { ...pickerProps, mode: 'capture-save' });
    let choose!: (selection: { canceled: boolean; filePaths: string[] }) => void;
    ipc.showOpenDialog.mockImplementation(() => new Promise(resolve => { choose = resolve; }));
    const read = ipc.handlers.get(REQUEST_PICKER_ACTION)!;
    const pending = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'pick-local-directory' } });
    const closed = expect(picker).rejects.toThrow('navigated');
    sender.emit('did-start-navigation', { isMainFrame: true });
    await closed;
    await expect(pending).resolves.toEqual({ type: 'failed' });
    choose({ canceled: false, filePaths: ['/Late/Selection'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(sender.mainFrame.send).not.toHaveBeenCalled();

    const otherMode = openPicker(REQUEST_B);
    expect(read(hostEvent(), { requestId: REQUEST_B, action: { type: 'pick-local-directory' } })).toEqual({ type: 'failed' });
    expect(ipc.showOpenDialog).toHaveBeenCalledTimes(1);
    cancel(REQUEST_B);
    await otherMode;
  });

  it('lets the workspace validate a browsed capture-save directory and apply an offered bucket', async () => {
    const picker = openPicker(REQUEST_A, {
      ...pickerProps, mode: 'capture-save',
      storage: { state: 'ready', preferred: 'bucket', options: [{ value: 'bucket', label: 'bucket' }] },
    });
    const read = ipc.handlers.get(REQUEST_PICKER_ACTION)!;
    const reply = ipc.handlers.get(REPLY_PICKER_ACTION)!;
    const start = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'start-path', initialNodeId: 39 } });
    const [, attempt] = sender.mainFrame.send.mock.lastCall!;
    const node = { id: 39, libraryId: 3, type: 'dir' };
    const path = { type: 'start-path', nodes: [node] };
    expect(reply(eventFor(sender), { ...attempt, result: path })).toBe(true);
    await expect(start).resolves.toEqual(path);
    const check = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'verify-provider', alias: 'bucket' } });
    const [, verify] = sender.mainFrame.send.mock.lastCall!;
    expect(reply(eventFor(sender), { ...verify, result: { type: 'verified', available: true } })).toBe(true);
    await check;
    const target = { type: 'confirm', storageProvider: 'bucket', selection: { node } };
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), { requestId: REQUEST_A, result: target });
    await expect(picker).resolves.toEqual(target);
  });

  it('binds concurrent picker reads to the active request, exact overlay, owner frame and attempt', async () => {
    const picker = openPicker();
    const second = openPicker(REQUEST_B);
    const read = ipc.handlers.get(REQUEST_PICKER_ACTION)!;
    const reply = ipc.handlers.get(REPLY_PICKER_ACTION)!;
    const root = { requestId: REQUEST_A, action: { type: 'root' } };
    expect(read(eventFor(sender), root)).toEqual({ type: 'failed' });
    expect(read(hostEvent(), { ...root, requestId: REQUEST_B })).toEqual({ type: 'failed' });
    const first = read(hostEvent(), root);
    const [channel, attempt] = sender.mainFrame.send.mock.lastCall!;
    expect(channel).toBe(DISPATCH_PICKER_ACTION);
    const retry = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'retry-providers' } });
    const [, another] = sender.mainFrame.send.mock.lastCall!;
    const response = { ...another, result: { type: 'ack' } };
    expect(reply(eventFor(createSender()), response)).toBe(false);
    expect(reply({ sender, senderFrame: { ...sender.mainFrame } }, response)).toBe(false);
    expect(reply(eventFor(sender), { ...response, requestId: REQUEST_B })).toBe(false);
    expect(reply(eventFor(sender), response)).toBe(true);
    await expect(retry).resolves.toEqual({ type: 'ack' });
    expect(cancel(REQUEST_A)).toBe(true);
    await expect(first).resolves.toEqual({ type: 'failed' });
    expect(reply(eventFor(sender), { ...attempt, result: { type: 'root' } })).toBe(false);
    expect(cancel(REQUEST_B)).toBe(true);
    await Promise.all([picker, second]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('settles invalid picker confirmation as cancel and rejects other library, provider and expired reads', async () => {
    const event = eventFor(sender);
    const payload = { requestId: REQUEST_A, type: 'browser-library-picker', props: { ...pickerProps, libraryId: 9 } };
    await expect(ipc.handlers.get('overlay:open')!(event, payload)).resolves.toEqual({ type: 'cancel' });
    await expect(ipc.handlers.get('overlay:open')!(hostEvent(), { ...payload, props: pickerProps })).resolves.toEqual({ type: 'cancel' });
    const picker = openPicker();
    expect(ipc.handlers.get('overlay:update')!(event, payload)).toBe(false);
    const read = ipc.handlers.get(REQUEST_PICKER_ACTION)!;
    expect(read(hostEvent(), { requestId: REQUEST_A, action: { type: 'verify-provider', alias: 'absent' } })).toEqual({ type: 'failed' });
    const unfinished = read(hostEvent(), { requestId: REQUEST_A, action: { type: 'root' } });
    const [, attempt] = sender.mainFrame.send.mock.lastCall!;
    vi.advanceTimersByTime(20_000);
    await expect(unfinished).resolves.toEqual({ type: 'failed' });
    expect(ipc.handlers.get(REPLY_PICKER_ACTION)!(event, { ...attempt, result: { type: 'failed' } })).toBe(false);
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), { requestId: REQUEST_A, result: { type: 'confirm' } });
    await expect(picker).resolves.toEqual({ type: 'cancel' });
    expect(controller.setClickThrough).toHaveBeenLastCalledWith(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('only settles upload confirmation after the original owner validates the frozen selected provider', async () => {
    const result = openUpload();
    ipc.listeners.get('overlay:host:resolve')!(hostEvent(), {
      requestId: REQUEST_A, result: { type: 'confirm', storageProvider: 'online' },
    });
    expect(access.read().current?.requestId).toBe(REQUEST_A);

    const check = ipc.handlers.get(REQUEST_UPLOAD_PROVIDER_CHECK)!;
    const reply = ipc.handlers.get(REPLY_UPLOAD_PROVIDER_CHECK)!;
    // A sender outside the trusted overlay or an alias absent from the request cannot initiate a check.
    expect(check(eventFor(sender), { requestId: REQUEST_A, storageProvider: 'offline' })).toMatchObject({ available: false });
    expect(check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'other' })).toMatchObject({ available: false });
    expect(sender.mainFrame.send).not.toHaveBeenCalled();

    const unavailable = check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'offline' });
    const [channel, first] = sender.mainFrame.send.mock.lastCall!;
    expect(channel).toBe(DISPATCH_UPLOAD_PROVIDER_CHECK);
    expect(first).toMatchObject({ requestId: REQUEST_A, storageProvider: 'offline' });
    expect(check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'online' })).toMatchObject({ available: false });
    expect(reply(eventFor(createSender()), { ...first, result: { available: true } })).toBe(false);
    expect(reply(eventFor(sender), {
      ...first, result: { available: false, message: '存储桶连接失败', reason: 'unavailable' },
    })).toBe(true);
    await expect(unavailable).resolves.toEqual({ available: false, message: '存储桶连接失败', reason: 'unavailable' });
    expect(access.read().current?.requestId).toBe(REQUEST_A);
    expect(controller.dismissSpec).not.toHaveBeenCalled();

    const available = check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'online' });
    const [, second] = sender.mainFrame.send.mock.lastCall!;
    expect(second.attemptId).not.toBe(first.attemptId);
    expect(reply(eventFor(sender), { ...first, result: { available: true } })).toBe(false);
    expect(reply(eventFor(sender), { ...second, storageProvider: 'offline', result: { available: true } })).toBe(true);
    await expect(available).resolves.toEqual({ available: true });
    await expect(result).resolves.toEqual({ type: 'confirm', storageProvider: 'online' });
    expect(controller.dismissSpec).toHaveBeenCalledWith({ requestId: REQUEST_A });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels in-progress upload validation and prevents a delayed reply from settling the next request', async () => {
    const result = openUpload();
    const queued = openUpload(REQUEST_B);
    const check = ipc.handlers.get(REQUEST_UPLOAD_PROVIDER_CHECK)!;
    const reply = ipc.handlers.get(REPLY_UPLOAD_PROVIDER_CHECK)!;
    const checkResult = check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'offline' });
    const [, attempt] = sender.mainFrame.send.mock.lastCall!;
    expect(cancel(REQUEST_A)).toBe(true);
    await expect(result).resolves.toEqual({ type: 'cancel' });
    await expect(checkResult).resolves.toMatchObject({ available: false });
    expect(reply(eventFor(sender), { ...attempt, result: { available: true } })).toBe(false);
    expect(access.read().current?.requestId).toBe(REQUEST_B);
    expect(cancel(REQUEST_B)).toBe(true);
    await queued;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('allows another attempt when an upload provider validation expires', async () => {
    const result = openUpload();
    const check = ipc.handlers.get(REQUEST_UPLOAD_PROVIDER_CHECK)!;
    const reply = ipc.handlers.get(REPLY_UPLOAD_PROVIDER_CHECK)!;
    const first = check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'offline' });
    const [, attempt] = sender.mainFrame.send.mock.lastCall!;
    vi.advanceTimersByTime(20_000);
    await expect(first).resolves.toMatchObject({ available: false, message: expect.stringContaining('超时') });
    expect(reply(eventFor(sender), { ...attempt, result: { available: true } })).toBe(false);
    const second = check(hostEvent(), { requestId: REQUEST_A, storageProvider: 'online' });
    expect(cancel(REQUEST_A)).toBe(true);
    await expect(second).resolves.toMatchObject({ available: false });
    await result;
  });

  it('dismisses an active request, settles it as cancel and releases its timer and sender listener', async () => {
    const result = open(REQUEST_A);
    expect(sender.listenerCount('destroyed')).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    expect(cancel(REQUEST_A)).toBe(true);
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(controller.dismissSpec).toHaveBeenCalledWith({ requestId: REQUEST_A });
    expect(controller.setClickThrough).toHaveBeenLastCalledWith(true);
    expect(controller.hideIdle).toHaveBeenCalledTimes(1);
    expect(sender.listenerCount('destroyed')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    expect(cancel(REQUEST_A)).toBe(false);
    expect(ipc.handlers.get('overlay:update')!(eventFor(sender), { requestId: REQUEST_A, props: {} })).toBe(false);
    expect(controller.dismissSpec).toHaveBeenCalledTimes(1);
  });

  it('advances to the next request and ignores a canceled request’s late result', async () => {
    const first = open(REQUEST_A);
    const next = open(REQUEST_B);
    expect(cancel(REQUEST_A)).toBe(true);
    await expect(first).resolves.toEqual({ type: 'cancel' });
    expect(controller.showSpec.mock.calls.map(([value]) => value.requestId)).toEqual([REQUEST_A, REQUEST_B]);
    expect(controller.hideIdle).not.toHaveBeenCalled();

    resolve(REQUEST_A);
    expect(controller.hideIdle).not.toHaveBeenCalled();
    expect(cancel(REQUEST_B)).toBe(true);
    await expect(next).resolves.toEqual({ type: 'cancel' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dismisses only the frozen current token through the existing cancel lifecycle', async () => {
    const result = open(REQUEST_A);
    const token = access.read().current!.token;
    const epoch = access.read().epoch;
    expect(access.dismissCurrent({})).toBe(false);
    expect(access.read().epoch).toBe(epoch);
    expect(controller.dismissSpec).not.toHaveBeenCalled();
    expect(access.dismissCurrent(token)).toBe(true);
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(access.read().current).toBeUndefined();
    expect(controller.dismissSpec).toHaveBeenCalledOnce();
    expect(controller.dismissSpec).toHaveBeenCalledWith({ requestId: REQUEST_A });
    expect(controller.hideIdle).toHaveBeenCalledOnce();
    expect(sender.listenerCount('destroyed')).toBe(0);
    expect(sender.listenerCount('did-start-navigation')).toBe(0);
    expect(sender.listenerCount('render-process-gone')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(access.dismissCurrent(token)).toBe(false);
  });

  it('never lets an old token dismiss a promoted request or reused request id', async () => {
    const first = open(REQUEST_A);
    const token = access.read().current!.token;
    const queued = open(REQUEST_B);
    expect(access.dismissCurrent(token)).toBe(true);
    await first;
    expect(access.read().current?.requestId).toBe(REQUEST_B);
    expect(access.dismissCurrent(token)).toBe(false);
    cancel(REQUEST_B); await queued;
    const replacement = open(REQUEST_A);
    expect(access.dismissCurrent(token)).toBe(false);
    expect(access.read().current?.requestId).toBe(REQUEST_A);
    cancel(REQUEST_A); await replacement;
  });

  it.each(['owner-frame', 'host-frame', 'host-replacement'] as const)('refuses a frozen token after %s changes', async change => {
    const result = open(REQUEST_A);
    const token = access.read().current!.token;
    if (change === 'owner-frame') sender.mainFrame.routingId++;
    if (change === 'host-frame') controller.getWindow()!.webContents.mainFrame.routingId++;
    if (change === 'host-replacement') controller.getWindow.mockReturnValue(createWindow());
    expect(access.dismissCurrent(token)).toBe(false);
    expect(controller.dismissSpec).not.toHaveBeenCalled();
    // The owner still settles through the already-authorized renderer path.
    if (change === 'owner-frame') sender.mainFrame.routingId--;
    expect(cancel(REQUEST_A)).toBe(true);
    await expect(result).resolves.toEqual({ type: 'cancel' });
  });

  it('removes only the queued request without dismissing or replacing the active request', async () => {
    const current = open(REQUEST_A);
    const canceled = open(REQUEST_B);
    const later = open(REQUEST_C);
    expect(cancel(REQUEST_B)).toBe(true);
    await expect(canceled).resolves.toEqual({ type: 'cancel' });
    expect(controller.showSpec).toHaveBeenCalledTimes(1);
    expect(controller.dismissSpec).not.toHaveBeenCalled();
    expect(controller.hideIdle).not.toHaveBeenCalled();
    expect(controller.setClickThrough.mock.calls).toEqual([[false]]);
    expect(sender.listenerCount('destroyed')).toBe(2);
    expect(vi.getTimerCount()).toBe(2);

    resolve(REQUEST_A);
    await expect(current).resolves.toEqual({ type: 'confirm' });
    expect(controller.showSpec.mock.calls.map(([value]) => value.requestId)).toEqual([REQUEST_A, REQUEST_C]);
    expect(cancel(REQUEST_C)).toBe(true);
    await expect(later).resolves.toEqual({ type: 'cancel' });
  });

  it('rejects cancellation by another sender for both active and queued requests', async () => {
    const foreign = createSender();
    const first = open(REQUEST_A);
    const next = open(REQUEST_B);
    expect(cancel(REQUEST_A, foreign)).toBe(false);
    expect(cancel(REQUEST_B, foreign)).toBe(false);
    expect(controller.dismissSpec).not.toHaveBeenCalled();
    expect(controller.showSpec).toHaveBeenCalledTimes(1);
    expect(sender.listenerCount('destroyed')).toBe(2);

    cancel(REQUEST_B);
    cancel(REQUEST_A);
    await expect(first).resolves.toEqual({ type: 'cancel' });
    await expect(next).resolves.toEqual({ type: 'cancel' });
  });

  it('returns false for malformed, missing and already settled requests', async () => {
    for (const requestId of [undefined, null, 7, {}, '', 'invalid', REQUEST_C]) {
      expect(cancel(requestId)).toBe(false);
    }
    const result = open(REQUEST_A);
    resolve(REQUEST_A);
    await expect(result).resolves.toEqual({ type: 'confirm' });
    expect(cancel(REQUEST_A)).toBe(false);
    expect(controller.dismissSpec).not.toHaveBeenCalled();
  });

  it('does not cancel a different request after the original sender is destroyed', async () => {
    const first = open(REQUEST_A);
    const rejected = expect(first).rejects.toThrow('overlay sender destroyed');
    const anotherSender = createSender();
    const next = open(REQUEST_B, anotherSender);
    sender.emit('destroyed');
    await rejected;
    expect(cancel(REQUEST_A)).toBe(false);
    expect(cancel(REQUEST_B)).toBe(false);
    expect(controller.showSpec.mock.calls.map(([value]) => value.requestId)).toEqual([REQUEST_A, REQUEST_B]);

    expect(cancel(REQUEST_B, anotherSender)).toBe(true);
    await expect(next).resolves.toEqual({ type: 'cancel' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('exposes only the current request owner with monotonically invalidated epochs', async () => {
    const idle = access.read();
    const result = open(REQUEST_A);
    const current = access.read();
    expect(current.promotion).toBe(idle.promotion + 1);
    expect(current.epoch).toBe(idle.epoch + 1);
    expect(current.current).toMatchObject({ requestId: REQUEST_A, senderContents: sender, senderFrame: sender.mainFrame,
      frameProcessId: sender.mainFrame.processId, frameRoutingId: sender.mainFrame.routingId,
      hostWindow: controller.getWindow() });
    expect(ipc.handlers.get('overlay:update')!(eventFor(sender), { requestId: REQUEST_A, props: {} })).toBe(true);
    expect(access.read().epoch).toBeGreaterThan(current.epoch);
    expect(access.read().current!.token).toBe(current.current!.token);
    expect(access.read().promotion).toBe(current.promotion);
    cancel(REQUEST_A);
    await result;
    expect(access.read().current).toBeUndefined();
    const replacement = open(REQUEST_A);
    expect(access.read().current!.token).not.toBe(current.current!.token);
    cancel(REQUEST_A);
    await replacement;
  });

  it('rejects subframe open and owner update/cancel from a different frame generation', async () => {
    await expect(ipc.handlers.get('overlay:open')!({ sender, senderFrame: { ...sender.mainFrame } }, {
      requestId: REQUEST_A, type: 'delete-confirm',
    })).rejects.toThrow('invalid overlay sender frame');
    const result = open(REQUEST_A);
    const baseline = access.read().epoch;
    const foreignFrame = { sender, senderFrame: { ...sender.mainFrame } };
    expect(ipc.handlers.get('overlay:update')!(foreignFrame, { requestId: REQUEST_A, props: {} })).toBe(false);
    expect(ipc.handlers.get('overlay:cancel')!(foreignFrame, { requestId: REQUEST_A })).toBe(false);
    sender.mainFrame.routingId++;
    expect(cancel(REQUEST_A)).toBe(false);
    expect(access.read().epoch).toBe(baseline);
    resolve(REQUEST_A);
    await result;
  });

  it.each(['did-start-navigation', 'render-process-gone'] as const)('cancels all old owner pending requests on %s', async event => {
    const first = open(REQUEST_A);
    const next = open(REQUEST_B);
    const rejectedFirst = expect(first).rejects.toThrow(event === 'did-start-navigation' ? 'navigated' : 'unavailable');
    const rejectedNext = expect(next).rejects.toThrow(event === 'did-start-navigation' ? 'navigated' : 'unavailable');
    sender.emit(event, { isMainFrame: true });
    await rejectedFirst; await rejectedNext;
    expect(access.read().current).toBeUndefined();
    expect(access.read().queueLength).toBe(0);
    expect(sender.listenerCount('did-start-navigation')).toBe(0);
    expect(sender.listenerCount('render-process-gone')).toBe(0);
    expect(sender.listenerCount('destroyed')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a request on subframe navigation and ignores forged host replies and readiness', async () => {
    const result = open(REQUEST_A);
    const baseline = access.read().epoch;
    sender.emit('did-start-navigation', {}, 'about:blank', false, false);
    ipc.listeners.get('overlay:host:resolve')!(eventFor(sender), { requestId: REQUEST_A, result: { type: 'confirm' } });
    ipc.listeners.get('overlay:host:dismiss')!(eventFor(sender), { requestId: REQUEST_A });
    const host = hostEvent();
    ipc.listeners.get('overlay:host:resolve')!({ ...host, senderFrame: { ...host.senderFrame } }, {
      requestId: REQUEST_A, result: { type: 'confirm' },
    });
    controller.markReady.mockClear();
    ipc.listeners.get('overlay:host:ready')!(eventFor(sender), undefined);
    expect(controller.markReady).not.toHaveBeenCalled();
    expect(access.read().epoch).toBe(baseline);
    expect(access.read().current?.requestId).toBe(REQUEST_A);
    resolve(REQUEST_A);
    await expect(result).resolves.toEqual({ type: 'confirm' });
  });

  it.each(['did-start-navigation', 'render-process-gone', 'destroyed'] as const)('cancels active and queued work on host %s', async event => {
    const first = open(REQUEST_A);
    const next = open(REQUEST_B);
    const rejectedFirst = expect(first).rejects.toThrow(/overlay host/);
    const rejectedNext = expect(next).rejects.toThrow(/overlay host/);
    const before = access.read().epoch;
    controller.getWindow()!.webContents.emit(event, { isMainFrame: true });
    await rejectedFirst; await rejectedNext;
    expect(access.read().current).toBeUndefined();
    expect(access.read().host?.ready).toBe(false);
    expect(access.read().epoch).toBeGreaterThan(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels requests bound to a replaced host and removes old host lifecycle listeners', async () => {
    const old = controller.getWindow()!;
    const result = open(REQUEST_A);
    const rejected = expect(result).rejects.toThrow('overlay host replaced');
    controller.getWindow.mockReturnValue(createWindow());
    ipc.listeners.get('overlay:host:ready')!(hostEvent(), undefined);
    await rejected;
    expect(old.webContents.listenerCount('did-start-navigation')).toBe(0);
    expect(old.listenerCount('closed')).toBe(0);
    expect(access.read().host?.window).toBe(controller.getWindow());
    expect(access.read().current).toBeUndefined();
  });
});
