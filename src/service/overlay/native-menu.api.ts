import type { NativeDirectoryMenuRequest, NativeMenuAnchor } from '@/shared/directory-menu';

// Native menus have no DOM node. Count overlapping requests per window so a
// replacement stays open even when the previous menu completes first.
type MenuListener = (open: boolean) => void;
const pending = new Map<string, number>();
const listeners = new Map<string, Set<MenuListener>>();

export function observeWorkspaceMenu(windowId: string, listener: MenuListener) {
  const group = listeners.get(windowId) ?? new Set<MenuListener>();
  group.add(listener);
  listeners.set(windowId, group);
  listener(pending.has(windowId));
  return () => {
    if (group.delete(listener) && !group.size) listeners.delete(windowId);
  };
}

function trackMenu<T>(result: Promise<T>, windowId = 'main') {
  const count = pending.get(windowId) ?? 0;
  pending.set(windowId, count + 1);
  if (!count) listeners.get(windowId)?.forEach(listener => listener(true));
  const close = () => {
    const remaining = pending.get(windowId)! - 1;
    if (remaining) pending.set(windowId, remaining);
    else {
      pending.delete(windowId);
      listeners.get(windowId)?.forEach(listener => listener(false));
    }
  };
  void result.then(close, close);
  return result;
}

export function openNativeMenu(request: Omit<NativeDirectoryMenuRequest, 'requestId'>) {
  const bridge = globalThis.window?.electronDirectoryMenu;
  if (!bridge) return null;
  const requestId = crypto.randomUUID();
  return {
    result: trackMenu(bridge.open({ ...request, requestId }), request.workspaceWindowId),
    cancel: () => bridge.cancel(requestId),
  };
}

export function openBrowserToolbarMenu(anchor: Omit<NativeMenuAnchor, 'requestId'>) {
  const bridge = globalThis.window?.electronEmbeddedBrowser?.toolbarMenu;
  if (!bridge) return null;
  const requestId = crypto.randomUUID();
  return {
    result: trackMenu(bridge.open({ ...anchor, requestId }), anchor.workspaceWindowId),
    cancel: () => bridge.cancel(requestId),
  };
}
