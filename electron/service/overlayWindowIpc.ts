import type { WindowIpcBindings } from './workspaceWindowServices';
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent, type WebContents, type WebFrameMain } from 'electron';
import { randomUUID } from 'node:crypto';
import {
  DISPATCH_UPLOAD_PROVIDER_CHECK,
  REPLY_UPLOAD_PROVIDER_CHECK,
  REQUEST_UPLOAD_PROVIDER_CHECK,
  UPLOAD_PROVIDER_CHECK_FAILED,
  isUploadProviderCheckFailureReason,
  type UploadProviderCheckAttempt,
  type UploadProviderCheckReply,
  type UploadProviderCheckRequest,
  type UploadProviderCheckResult,
} from '../../src/shared/upload-confirm-overlay';
import { DISPATCH_PICKER_ACTION, REQUEST_PICKER_ACTION, REPLY_PICKER_ACTION, type BrowserLibraryPickerProps,
  type BrowserLibraryPickerResult, type PickerActionRequest, type PickerActionResponse } from '../../src/shared/browser-library-picker';
import { BrowserLibraryPickerActions } from './browserLibraryPickerActions';
import { isMediaHubAction, SEND_MEDIA_HUB_ACTION, RECEIVE_MEDIA_HUB_ACTION, type MediaHubActionRequest, type MediaHubOverlayProps } from '../../src/shared/media-hub-overlay';
import { workspaceLibraryId } from './workspaceLibraryRoute';
import type { OverlayWindowController } from './overlayWindowController';
import type {
  OverlayCancelPayload,
  OverlayDismissFromRendererPayload,
  OverlayOpenPayload,
  OverlayResolvePayload,
  OverlaySpec,
  OverlayUpdatePayload,
} from './overlayWindowTypes';

const OVERLAY_REQUEST_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const OVERLAY_REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UPLOAD_PROVIDER_CHECK_TIMEOUT_MS = 20_000;
const UPLOAD_PROVIDER_ALIAS_LIMIT = 256;
const UPLOAD_PROVIDER_ERROR_LIMIT = 1_000;

type UploadProviderCheck = UploadProviderCheckAttempt & {
  resolve: (result: UploadProviderCheckResult) => void;
  timeout: ReturnType<typeof setTimeout>;
};

type Pending = {
  requestId: string;
  type: string;
  props: unknown;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  senderContents: WebContents;
  senderFrame: WebFrameMain;
  frameProcessId: number;
  frameRoutingId: number;
  senderDestroyedListener: () => void;
  senderNavigationListener: (...args: unknown[]) => void;
  senderGoneListener: () => void;
  hostWindow?: BrowserWindow;
  timeoutTimer: ReturnType<typeof setTimeout>;
  uploadProviderCheck?: UploadProviderCheck;
  picker?: BrowserLibraryPickerActions;
};

/** Main-only access to the existing request owner, never renderer IPC. */
export interface OverlayWindowMainAccess {
  dismissCurrent(frozenToken: object): boolean;
  read(): {
    epoch: number;
    promotion: number;
    queueLength: number;
    current?: {
      token: object;
      requestId: string;
      type: string;
      senderContents: WebContents;
      senderFrame: WebFrameMain;
      frameProcessId: number;
      frameRoutingId: number;
      hostWindow?: BrowserWindow;
    };
    host?: {
      window: BrowserWindow;
      mediaSourceId: string;
      contents: WebContents;
      frame: WebFrameMain;
      frameProcessId: number;
      frameRoutingId: number;
      ready: boolean;
    };
  };
}

function mainFrameNavigation(args: unknown[]): boolean {
  const details = args[0] as { isMainFrame?: boolean } | undefined;
  return details?.isMainFrame === true || args[3] === true;
}

export function registerOverlayWindowIpcHandlers(controller: OverlayWindowController, ipc: WindowIpcBindings = ipcMain, getWorkspace?: () => BrowserWindow | null) {
  let currentRequest: Pending | null = null;
  const queue: Pending[] = [];
  let epoch = 0;
  let promotion = 0;
  let host: NonNullable<ReturnType<OverlayWindowMainAccess['read']>['host']> & { cleanup(): void } | undefined;

  function finishUploadProviderCheck(pending: Pending, result: UploadProviderCheckResult) {
    const check = pending.uploadProviderCheck;
    if (!check) return;
    pending.uploadProviderCheck = undefined;
    clearTimeout(check.timeout);
    check.resolve(result);
  }

  function cleanupPending(pending: Pending) {
    clearTimeout(pending.timeoutTimer);
    pending.picker?.dispose();
    finishUploadProviderCheck(pending, { available: false, message: UPLOAD_PROVIDER_CHECK_FAILED });
    pending.senderContents.removeListener('destroyed', pending.senderDestroyedListener);
    pending.senderContents.removeListener('did-start-navigation', pending.senderNavigationListener);
    pending.senderContents.removeListener('render-process-gone', pending.senderGoneListener);
  }

  function cancelAll(reason: string) {
    const pending = [...(currentRequest ? [currentRequest] : []), ...queue];
    queue.length = 0;
    const current = currentRequest;
    currentRequest = null;
    epoch++;
    if (current) controller.dismissSpec({ requestId: current.requestId });
    for (const request of pending) rejectAndDrop(request, new Error(reason));
    if (current) {
      controller.setClickThrough(true);
      controller.hideIdle();
    }
  }

  // Observe only controller-owned windows. Reading a capability never installs listeners.
  function observeHost() {
    const window = controller.getWindow();
    if (!window || window.isDestroyed() || host?.window === window) return;
    if (host && currentRequest?.hostWindow === host.window) cancelAll('overlay host replaced');
    host?.cleanup();
    epoch++;
    const contents = window.webContents;
    const parentContents = window.getParentWindow()?.webContents;
    const parentNavigation = (...args: unknown[]) => {
      if (host?.window === window && mainFrameNavigation(args)) cancelAll('overlay parent navigated');
    };
    const parentGone = () => {
      if (host?.window === window) cancelAll('overlay parent unavailable');
    };
    const navigation = (...args: unknown[]) => {
      if (!mainFrameNavigation(args) || host?.window !== window) return;
      const wasReady = host.ready;
      host.ready = false;
      epoch++;
      // Initial loading may still be satisfying showSpec's ensureReady. Later
      // navigation must not leave requests waiting on an obsolete host frame.
      if (wasReady) cancelAll('overlay host navigated');
    };
    const gone = () => {
      if (host?.window !== window) return;
      host.ready = false;
      cancelAll('overlay host unavailable');
    };
    const closed = () => {
      gone();
      if (host?.window === window) host.cleanup();
    };
    host = { window, mediaSourceId: window.getMediaSourceId(), contents, frame: contents.mainFrame,
      frameProcessId: contents.mainFrame.processId, frameRoutingId: contents.mainFrame.routingId, ready: false,
      cleanup: () => {
        contents.removeListener('did-start-navigation', navigation);
        contents.removeListener('render-process-gone', gone);
        contents.removeListener('destroyed', gone);
        window.removeListener('closed', closed);
        parentContents?.removeListener('did-start-navigation', parentNavigation);
        parentContents?.removeListener('render-process-gone', parentGone);
        parentContents?.removeListener('destroyed', parentGone);
      } };
    contents.on('did-start-navigation', navigation);
    contents.on('render-process-gone', gone);
    contents.on('destroyed', gone);
    window.on('closed', closed);
    parentContents?.on('did-start-navigation', parentNavigation);
    parentContents?.on('render-process-gone', parentGone);
    parentContents?.on('destroyed', parentGone);
  }

  function isOwner(pending: Pending, event: { sender: WebContents; senderFrame: WebFrameMain | null }): boolean {
    try {
      return !event.sender.isDestroyed() && pending.senderContents === event.sender
        && pending.senderFrame === event.senderFrame && event.senderFrame === event.sender.mainFrame
        && pending.frameProcessId === event.senderFrame.processId && pending.frameRoutingId === event.senderFrame.routingId;
    } catch { return false; }
  }

  function isHost(event: { sender: WebContents; senderFrame: WebFrameMain | null }, ready = true): boolean {
    try {
      const window = controller.getWindow();
      return !!host && (!ready || host.ready) && host.window === window && !window.isDestroyed()
        && !event.sender.isDestroyed() && event.sender === window.webContents && host.contents === event.sender
        && event.senderFrame === event.sender.mainFrame && (!ready || host.frame === event.senderFrame)
        && (!ready || host.frameProcessId === event.senderFrame.processId && host.frameRoutingId === event.senderFrame.routingId);
    } catch { return false; }
  }

  function promote(next: Pending) {
    epoch++;
    promotion++;
    currentRequest = next;
    controller.setClickThrough(false);
    const spec: OverlaySpec = {
      requestId: next.requestId,
      type: next.type,
      props: next.props,
    };
    controller.showSpec(spec);
    observeHost();
    next.hostWindow = controller.getWindow() ?? undefined;
  }

  function advanceQueueOrIdle() {
    const next = queue.shift();
    if (next) {
      promote(next);
    } else {
      currentRequest = null;
      epoch++;
      controller.setClickThrough(true);
      controller.hideIdle();
    }
  }

  function rejectAndDrop(pending: Pending, reason: Error) {
    cleanupPending(pending);
    pending.reject(reason);
  }

  function handleSenderUnavailable(pending: Pending, reason: string) {
    if (currentRequest === pending) {
      epoch++;
      controller.dismissSpec({ requestId: pending.requestId });
      rejectAndDrop(pending, new Error(reason));
      advanceQueueOrIdle();
      return;
    }
    const index = queue.indexOf(pending);
    if (index >= 0) {
      epoch++;
      queue.splice(index, 1);
      rejectAndDrop(pending, new Error(reason));
    }
  }

  function handleTimeout(pending: Pending) {
    handleSenderUnavailable(pending, 'overlay request timed out');
  }

  function findPending(requestId: string): Pending | null {
    if (currentRequest?.requestId === requestId) {
      return currentRequest;
    }
    return queue.find((pending) => pending.requestId === requestId) ?? null;
  }

  function cancelPending(pending: Pending): boolean {
    const isCurrent = currentRequest === pending;
    const queuedIndex = queue.indexOf(pending);
    if (!isCurrent && queuedIndex < 0) return false;
    epoch++;
    if (isCurrent) controller.dismissSpec({ requestId: pending.requestId });
    else queue.splice(queuedIndex, 1);
    cleanupPending(pending);
    pending.resolve({ type: 'cancel' });
    if (isCurrent) advanceQueueOrIdle();
    return true;
  }

  function ownsPickerLibrary(sender: WebContents, frame: WebFrameMain | null, props: unknown) {
    const libraryId = (props as BrowserLibraryPickerProps | undefined)?.libraryId;
    return !!frame && !frame.detached && sender === getWorkspace?.()?.webContents && typeof libraryId === 'number'
      && workspaceLibraryId(frame.url) === libraryId;
  }

  async function open(event: IpcMainInvokeEvent, payload: OverlayOpenPayload) {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || event.sender.isDestroyed()) {
      throw new Error('invalid overlay sender frame');
    }
    const picker = payload?.type === 'browser-library-picker';
    if (picker && !ownsPickerLibrary(event.sender, event.senderFrame, payload.props)) return { type: 'cancel' };
    const requestedId = String(payload?.requestId || '').trim();
    if (requestedId && !OVERLAY_REQUEST_ID_PATTERN.test(requestedId)) {
      throw new Error('invalid overlay request id');
    }
    const requestId = requestedId || randomUUID();
    if (findPending(requestId)) {
      throw new Error('overlay request id already exists');
    }
    return new Promise((resolve, reject) => {
      const pending: Pending = {
        requestId,
        type: payload?.type,
        props: payload?.props,
        resolve,
        reject,
        picker: picker ? new BrowserLibraryPickerActions(payload.props as BrowserLibraryPickerProps, async defaultPath => {
          const parent = activePicker(requestId)?.hostWindow;
          if (!parent) throw new Error('inactive directory picker');
          const selection = await dialog.showOpenDialog(parent, {
            defaultPath, properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
          });
          return selection.canceled ? null : selection.filePaths[0] ?? null;
        }) : undefined,
        senderContents: event.sender,
        senderFrame: event.senderFrame!,
        frameProcessId: event.senderFrame!.processId,
        frameRoutingId: event.senderFrame!.routingId,
        senderDestroyedListener: () => handleSenderUnavailable(pending, 'overlay sender destroyed'),
        senderNavigationListener: (...args) => {
          if (mainFrameNavigation(args)) handleSenderUnavailable(pending, 'overlay sender navigated');
        },
        senderGoneListener: () => handleSenderUnavailable(pending, 'overlay sender unavailable'),
        timeoutTimer: setTimeout(() => handleTimeout(pending), OVERLAY_REQUEST_TIMEOUT_MS),
      };
      event.sender.once('destroyed', pending.senderDestroyedListener);
      event.sender.on('did-start-navigation', pending.senderNavigationListener);
      event.sender.on('render-process-gone', pending.senderGoneListener);

      if (currentRequest) {
        epoch++;
        queue.push(pending);
      } else {
        promote(pending);
      }
    });
  }

  function update(event: IpcMainInvokeEvent, payload: OverlayUpdatePayload) {
    const requestId = String(payload?.requestId || '').trim();
    if (!requestId) return false;
    const pending = findPending(requestId);
    if (!pending || !isOwner(pending, event)) return false;

    if (pending.picker && (!ownsPickerLibrary(event.sender, event.senderFrame, payload.props)
      || !pending.picker.update(payload.props as BrowserLibraryPickerProps))) return false;
    epoch++;
    pending.props = payload.props;
    if (currentRequest === pending) {
      controller.updateSpec({ requestId, props: payload.props });
    }
    return true;
  }

  function cancel(event: IpcMainInvokeEvent, payload: OverlayCancelPayload) {
    const requestId = typeof payload?.requestId === 'string' ? payload.requestId.trim() : '';
    if (!OVERLAY_REQUEST_ID_PATTERN.test(requestId)) return false;
    const pending = findPending(requestId);
    if (!pending || !isOwner(pending, event)) return false;

    return cancelPending(pending);
  }

  function activePicker(requestId: string) {
    const pending = currentRequest;
    if (!pending?.picker || pending.requestId !== requestId || !host || pending.hostWindow !== host.window
      || !isHost({ sender: host.contents, senderFrame: host.frame })
      || !isOwner(pending, { sender: pending.senderContents, senderFrame: pending.senderFrame })
      || !ownsPickerLibrary(pending.senderContents, pending.senderFrame, pending.props)) return;
    return pending;
  }

  ipc.handle(REQUEST_PICKER_ACTION, (event, payload: PickerActionRequest) => {
    const pending = activePicker(payload?.requestId);
    if (!pending?.picker || !isHost(event)) return { type: 'failed' };
    return pending.picker.request(pending.requestId, payload.action, attempt => pending.senderFrame.send(DISPATCH_PICKER_ACTION, attempt));
  });
  function replyPicker(event: IpcMainInvokeEvent, payload: PickerActionResponse) {
    const pending = activePicker(payload?.requestId);
    if (!pending?.picker || !isOwner(pending, event)) return false;
    return pending.picker.reply(payload);
  }
  ipc.handle(REPLY_PICKER_ACTION, replyPicker);
  ipc.handle(SEND_MEDIA_HUB_ACTION, (event, payload: MediaHubActionRequest) => {
    const pending = currentRequest;
    if (!pending || pending.type !== 'media-hub' || pending.requestId !== payload?.requestId
      || !isHost(event) || pending.hostWindow !== host?.window || !isMediaHubAction(payload.command)
      || !isOwner(pending, { sender: pending.senderContents, senderFrame: pending.senderFrame })) return false;
    const { entries } = pending.props as MediaHubOverlayProps;
    if (!entries.some(entry => entry.entryId === payload.command.entryId)) return false;
    pending.senderFrame.send(RECEIVE_MEDIA_HUB_ACTION, payload);
    return true;
  });
  ipc.handle('overlay:open', open);
  ipc.handle('overlay:update', update);
  ipc.handle('overlay:cancel', cancel);

  ipc.handle(REQUEST_UPLOAD_PROVIDER_CHECK, (event, payload: UploadProviderCheckRequest): UploadProviderCheckResult | Promise<UploadProviderCheckResult> => {
    const pending = currentRequest;
    const provider = payload?.storageProvider;
    if (!pending || pending.type !== 'upload-confirm' || pending.requestId !== payload?.requestId
      || !isHost(event) || pending.hostWindow !== host?.window
      || !isOwner(pending, { sender: pending.senderContents, senderFrame: pending.senderFrame })
      || pending.uploadProviderCheck
      || typeof provider !== 'string' || !provider || provider !== provider.trim() || provider.length > UPLOAD_PROVIDER_ALIAS_LIMIT) {
      return { available: false, message: UPLOAD_PROVIDER_CHECK_FAILED };
    }
    const providers = (pending.props as { providers?: Array<{ alias?: unknown }> } | null | undefined)?.providers;
    if (!Array.isArray(providers) || !providers.some(item => item?.alias === provider)) {
      return { available: false, message: '请重新选择存储桶' };
    }

    return new Promise(resolve => {
      const attempt: UploadProviderCheckAttempt = {
        requestId: pending.requestId,
        attemptId: randomUUID(),
        storageProvider: provider,
      };
      pending.uploadProviderCheck = {
        ...attempt,
        resolve,
        timeout: setTimeout(() => finishUploadProviderCheck(pending, {
          available: false,
          message: '检查存储桶超时，请重试',
        }), UPLOAD_PROVIDER_CHECK_TIMEOUT_MS),
      };
      try {
        pending.senderFrame.send(DISPATCH_UPLOAD_PROVIDER_CHECK, attempt);
      } catch {
        finishUploadProviderCheck(pending, { available: false, message: UPLOAD_PROVIDER_CHECK_FAILED });
      }
    });
  });

  ipc.handle(REPLY_UPLOAD_PROVIDER_CHECK, (event, payload: UploadProviderCheckReply) => {
    const pending = currentRequest;
    const check = pending?.uploadProviderCheck;
    const result = payload?.result;
    if (!pending || !check || !host || pending.requestId !== payload?.requestId || check.attemptId !== payload?.attemptId
      || !isOwner(pending, event) || pending.hostWindow !== host.window
      || !isHost({ sender: host.contents, senderFrame: host.frame }) || typeof result?.available !== 'boolean') return false;

    if (!result.available) {
      const message = typeof result.message === 'string' ? result.message.slice(0, UPLOAD_PROVIDER_ERROR_LIMIT).trim() : '';
      const reason = isUploadProviderCheckFailureReason(result.reason) ? result.reason : undefined;
      finishUploadProviderCheck(pending, { available: false, message: message || UPLOAD_PROVIDER_CHECK_FAILED, ...(reason && { reason }) });
      return true;
    }

    epoch++;
    finishUploadProviderCheck(pending, { available: true });
    cleanupPending(pending);
    controller.dismissSpec({ requestId: pending.requestId });
    pending.resolve({ type: 'confirm', storageProvider: check.storageProvider });
    advanceQueueOrIdle();
    return true;
  });

  ipc.on('overlay:host:resolve', (event, payload: OverlayResolvePayload) => {
    if (!currentRequest || currentRequest.requestId !== payload?.requestId || !isHost(event)
      || currentRequest.hostWindow !== host?.window) return;
    if (currentRequest.picker && (!activePicker(payload.requestId)
      || !currentRequest.picker.accepts(payload.result as BrowserLibraryPickerResult))) {
      cancelPending(currentRequest);
      return;
    }
    if (currentRequest.type === 'upload-confirm' && (payload.result as { type?: string } | null)?.type !== 'cancel') return;
    epoch++;
    const pending = currentRequest;
    cleanupPending(pending);
    pending.resolve(payload.result);
    advanceQueueOrIdle();
  });

  ipc.on('overlay:host:ready', (event) => {
    observeHost();
    if (!isHost(event, false)) return;
    host!.frame = event.senderFrame!;
    host!.frameProcessId = event.senderFrame!.processId;
    host!.frameRoutingId = event.senderFrame!.routingId;
    host!.ready = true;
    epoch++;
    controller.markReady(event.sender);
  });

  ipc.on('overlay:host:dismiss', (event, payload: OverlayDismissFromRendererPayload) => {
    if (!currentRequest || currentRequest.requestId !== payload?.requestId || !isHost(event)
      || currentRequest.hostWindow !== host?.window) return;
    epoch++;
    const pending = currentRequest;
    cleanupPending(pending);
    // Treat dismiss as a cancel result
    pending.resolve({ type: 'cancel', reason: payload.reason ?? 'dismiss' });
    advanceQueueOrIdle();
  });
  return Object.freeze({
    open, update, cancel, replyPicker,
    dismissCurrent: (frozenToken: object) => {
      const pending = currentRequest;
      if (!pending || pending !== frozenToken || !host || pending.hostWindow !== host.window
        || !isOwner(pending, { sender: pending.senderContents, senderFrame: pending.senderFrame })
        || !isHost({ sender: host.contents, senderFrame: host.frame })) return false;
      return cancelPending(pending);
    },
    read: () => ({ epoch, promotion, queueLength: queue.length,
    ...(currentRequest ? { current: { token: currentRequest, requestId: currentRequest.requestId, type: currentRequest.type,
      senderContents: currentRequest.senderContents, senderFrame: currentRequest.senderFrame,
      frameProcessId: currentRequest.frameProcessId, frameRoutingId: currentRequest.frameRoutingId,
      hostWindow: currentRequest.hostWindow } } : {}),
    ...(host ? { host: { window: host.window, mediaSourceId: host.mediaSourceId, contents: host.contents, frame: host.frame,
      frameProcessId: host.frameProcessId, frameRoutingId: host.frameRoutingId, ready: host.ready } } : {}),
  }) });
}
