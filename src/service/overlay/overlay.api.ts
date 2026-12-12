import type { BrowserLibraryPickerAction, BrowserLibraryPickerOwnerAction, BrowserLibraryPickerProps, BrowserLibraryPickerReply } from '@/shared/browser-library-picker';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import type { MediaHubAction, MediaHubOverlayProps } from '@/shared/media-hub-overlay';
import { UPLOAD_PROVIDER_CHECK_FAILED, type UploadProviderCheckResult } from '@/shared/upload-confirm-overlay';
import type { OverlayPropsMap, OverlayResultMap, OverlayType, UploadConfirmOverlayProps } from './types';

function assertDesktopSupport() {
  if (!window.electronOverlay) {
    throw new Error('当前环境不支持 overlay 弹框');
  }
}

export async function openOverlay<T extends OverlayType>(
  type: T,
  props: OverlayPropsMap[T],
): Promise<OverlayResultMap[T]> {
  assertDesktopSupport();
  return window.electronOverlay.open<OverlayResultMap[T]>(type, props);
}

export type OverlaySession<T extends OverlayType> = {
  result: Promise<OverlayResultMap[T]>;
  updateProps: (props: OverlayPropsMap[T]) => Promise<boolean>;
  cancel: () => Promise<boolean>;
};

export function openOverlaySession<T extends OverlayType>(
  type: T,
  props: OverlayPropsMap[T],
): OverlaySession<T> {
  assertDesktopSupport();
  const requestId = globalThis.crypto.randomUUID();
  return createOverlaySession(type, props, requestId);
}

function createOverlaySession<T extends OverlayType>(
  type: T,
  props: OverlayPropsMap[T],
  requestId: string,
): OverlaySession<T> {
  const bridge = window.electronOverlay;
  return {
    result: bridge.open<OverlayResultMap[T]>(type, props, requestId),
    updateProps: (nextProps) => bridge.update(requestId, nextProps),
    cancel: () => bridge.cancel(requestId),
  };
}

export function openMediaHubOverlay(props: MediaHubOverlayProps, receive: (command: MediaHubAction) => void) {
  const id = crypto.randomUUID();
  const unsubscribe = window.electronOverlay.onMediaHubAction(({ requestId, command }) => {
    if (requestId === id) receive(command);
  });
  try {
    const session = createOverlaySession('media-hub', props, id);
    return { ...session, result: session.result.finally(unsubscribe) };
  } catch (error) {
    unsubscribe();
    throw error;
  }
}

export function openUploadConfirmOverlaySession(
  props: UploadConfirmOverlayProps,
  validate: (storageProvider: string) => Promise<UploadProviderCheckResult>,
): OverlaySession<'upload-confirm'> {
  assertDesktopSupport();
  const bridge = window.electronOverlay;
  const requestId = globalThis.crypto.randomUUID();
  let active = true;
  const unsubscribe = bridge.onUploadProviderCheck((attempt) => {
    if (!active || attempt.requestId !== requestId) return;
    void (async () => {
      let result: UploadProviderCheckResult;
      try {
        result = await validate(attempt.storageProvider);
      } catch {
        result = { available: false, message: UPLOAD_PROVIDER_CHECK_FAILED };
      }
      if (active) await bridge.replyUploadProviderCheck({ requestId, attemptId: attempt.attemptId, result });
    })().catch(() => undefined);
  });
  const cleanup = () => {
    active = false;
    unsubscribe();
  };
  try {
    const session = createOverlaySession('upload-confirm', props, requestId);
    return { ...session, result: session.result.finally(cleanup) };
  } catch (error) {
    cleanup();
    throw error;
  }
}

export function checkOverlayUploadProvider(requestId: string, storageProvider: string): Promise<UploadProviderCheckResult> {
  return window.electronOverlayHost.checkUploadProvider({ requestId, storageProvider });
}

export function openWorkspaceDownloadsOverlay(
  host: BrowserWorkspaceHost,
  props: OverlayPropsMap['browser-downloads'],
): OverlaySession<'browser-downloads'> {
  const bridge = window.electronOverlay;
  const id = crypto.randomUUID();
  return {
    result: bridge.openWorkspaceDownloads(host, id, props),
    updateProps: next => bridge.updateWorkspaceDownloads(host, id, next),
    cancel: () => bridge.cancelWorkspaceDownloads(host, id),
  };
}

export function openBrowserBookmarkSavedOverlay(host: BrowserWorkspaceHost | undefined, props: OverlayPropsMap['browser-bookmark-saved']): OverlaySession<'browser-bookmark-saved'> {
  if (!host) return openOverlaySession('browser-bookmark-saved', props);
  const bridge = window.electronOverlay;
  const id = crypto.randomUUID();
  return {
    result: bridge.openWorkspaceBookmarkSaved(host, id, props),
    updateProps: next => bridge.updateWorkspaceBookmarkSaved(host, id, next),
    cancel: () => bridge.cancelWorkspaceBookmarkSaved(host, id),
  };
}

export function openBrowserSiteInfoOverlay(host: BrowserWorkspaceHost | undefined, props: OverlayPropsMap['browser-site-info']): OverlaySession<'browser-site-info'> {
  if (!host) return openOverlaySession('browser-site-info', props);
  const bridge = window.electronOverlay;
  const id = crypto.randomUUID();
  return {
    result: bridge.openWorkspaceSiteInfo(host, id, props),
    updateProps: next => bridge.updateWorkspaceSiteInfo(host, id, next),
    cancel: () => bridge.cancelWorkspaceSiteInfo(host, id),
  };
}


export function openBrowserLibraryPicker(
  host: BrowserWorkspaceHost | undefined,
  props: BrowserLibraryPickerProps,
  handle: (action: BrowserLibraryPickerOwnerAction) => Promise<BrowserLibraryPickerReply>,
): OverlaySession<'browser-library-picker'> {
  assertDesktopSupport();
  const bridge = window.electronOverlay;
  const requestId = crypto.randomUUID();
  let active = true;
  const unsubscribe = bridge.onLibraryPickerAction(({ requestId: ownerId, attemptId, action }) => {
    if (!active || ownerId !== requestId) return;
    void (async () => {
      let result: BrowserLibraryPickerReply;
      try { result = await handle(action); }
      catch { result = { type: 'failed' }; }
      if (active) await bridge.replyLibraryPickerAction(host, { requestId, attemptId, result });
    })().catch(() => undefined);
  });
  function cleanup() {
    active = false;
    unsubscribe();
  }
  try {
    const session: OverlaySession<'browser-library-picker'> = host ? {
      result: bridge.openWorkspaceLibraryPicker(host, requestId, props),
      updateProps: next => bridge.updateWorkspaceLibraryPicker(host, requestId, next),
      cancel: () => bridge.cancelWorkspaceLibraryPicker(host, requestId),
    } : createOverlaySession('browser-library-picker', props, requestId);
    return { ...session, result: session.result.finally(cleanup) };
  } catch (error) {
    cleanup();
    throw error;
  }
}

export function requestBrowserLibraryPicker(requestId: string, action: BrowserLibraryPickerAction): Promise<BrowserLibraryPickerReply> {
  return window.electronOverlayHost.requestLibraryPickerAction({ requestId, action });
}
