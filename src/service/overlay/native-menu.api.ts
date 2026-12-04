import type { NativeDirectoryMenuRequest, NativeMenuAnchor } from '@/shared/directory-menu';

export function openNativeMenu(request: Omit<NativeDirectoryMenuRequest, 'requestId'>) {
  const bridge = window.electronDirectoryMenu;
  if (!bridge) return null;
  const requestId = crypto.randomUUID();
  return {
    result: bridge.open({ ...request, requestId }),
    cancel: () => bridge.cancel(requestId),
  };
}

export function openBrowserToolbarMenu(anchor: Omit<NativeMenuAnchor, 'requestId'>) {
  const bridge = window.electronEmbeddedBrowser?.toolbarMenu;
  if (!bridge) return null;
  const requestId = crypto.randomUUID();
  return {
    result: bridge.open({ ...anchor, requestId }),
    cancel: () => bridge.cancel(requestId),
  };
}
