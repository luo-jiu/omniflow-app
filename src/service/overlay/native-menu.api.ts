import type { NativeDirectoryMenuRequest } from '@/shared/directory-menu';

export function openNativeMenu(request: Omit<NativeDirectoryMenuRequest, 'requestId'>) {
  const bridge = window.electronDirectoryMenu;
  if (!bridge) return null;
  const requestId = crypto.randomUUID();
  return {
    result: bridge.open({ ...request, requestId }),
    cancel: () => bridge.cancel(requestId),
  };
}
