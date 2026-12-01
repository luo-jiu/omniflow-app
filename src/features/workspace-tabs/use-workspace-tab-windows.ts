import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { controlWorkspaceTabWindow, onWorkspaceTabWindowClosed, onWorkspaceTabWindowStack, openWorkspaceTabWindow, supportsWorkspaceTabWindows } from '@/service/workspace-tab-windows';
import { completedWorkspaceTabOrder, createWorkspaceTabLayout, moveWorkspaceTab, reconcileWorkspaceTabs, removeWorkspaceWindow, type WorkspaceTabLayout } from './layout';
import { beginWorkspaceTabGesture } from './workspace-tab-gesture';
import { prepareAuxiliaryDocument } from './auxiliary-document';
import { WorkspaceSurfaces } from './workspace-surfaces';

export function useWorkspaceTabWindows(
  ids: string[], initialActive: string | null, closeContents: (ids: string[]) => void,
  commitFileOrder: (contentIds: readonly string[]) => void,
) {
  const [surfaces] = useState(() => new WorkspaceSurfaces());
  const [layout, setLayout] = useState(() => createWorkspaceTabLayout(ids, initialActive));
  const current = useRef(layout);
  const primaryContentRef = useRef<HTMLDivElement>(null);
  const auxiliary = useRef(new Map<string, { id: string; window: Window; dispose: () => void }>());
  const layers = useRef([{ id: 'main', visible: true, fullscreen: false }]);
  const [focusedWindow, setFocusedWindow] = useState('main');
  const [windowIds, setWindowIds] = useState<string[]>([]);
  const snapshot = useRef<WorkspaceTabLayout | null>(null);
  const cancelInput = useRef<(() => void) | undefined>();
  const latest = useRef({ ids, closeContents, commitFileOrder });
  latest.current = { ids, closeContents, commitFileOrder };
  const change = useCallback((update: (value: WorkspaceTabLayout) => WorkspaceTabLayout) => {
    const next = update(current.current);
    current.current = next;
    setLayout(next);
  }, []);
  useLayoutEffect(() => {
    change(value => reconcileWorkspaceTabs(value, ids));
  }, [change, ids]);

  const focus = useCallback((id: string) => {
    setFocusedWindow(id);
  }, []);
  const forget = useCallback((id: string) => {
    const entry = auxiliary.current.get(id);
    if (!entry) return;
    entry.dispose();
    auxiliary.current.delete(id);
    layers.current = layers.current.filter(layer => layer.id !== id);
    setFocusedWindow(old => old === id ? 'main' : old);
    setWindowIds([...auxiliary.current.keys()]);
  }, []);
  const closeEmptyWindows = useCallback(() => {
    for (const id of auxiliary.current.keys()) {
      if (current.current.windows[id]?.tabs.length) continue;
      forget(id);
      controlWorkspaceTabWindow(id, 'close');
      change(value => removeWorkspaceWindow(value, id));
    }
  }, [change, forget]);
  useLayoutEffect(() => {
    if (!snapshot.current) closeEmptyWindows();
  }, [layout, closeEmptyWindows]);

  useLayoutEffect(() => {
    const primaryFocused = () => focus('main');
    window.addEventListener('focus', primaryFocused);
    const unwatchStack = onWorkspaceTabWindowStack(stack => {
      layers.current = stack;
      for (const layer of stack) {
        const win = auxiliary.current.get(layer.id)?.window;
        if (win && !win.closed) win.document.documentElement.dataset.windowFullscreen = String(layer.fullscreen);
      }
    });
    const remove = onWorkspaceTabWindowClosed((id, reason) => {
      if (!auxiliary.current.has(id)) return;
      cancelInput.current?.();
      const group = current.current.windows[id];
      const closed = group?.tabs.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]) ?? [];
      forget(id);
      change(value => {
        const remaining = removeWorkspaceWindow(value, id);
        return reason === 'invalidated' ? reconcileWorkspaceTabs(remaining, latest.current.ids) : remaining;
      });
      if (reason === 'closed' && closed.length) latest.current.closeContents(closed);
    });
    const windows = auxiliary.current;
    return () => {
      window.removeEventListener('focus', primaryFocused);
      unwatchStack();
      remove();
      cancelInput.current?.();
      for (const entry of windows.values()) {
        entry.dispose();
        controlWorkspaceTabWindow(entry.id, 'close');
      }
      windows.clear();
    };
  }, [change, focus, forget]);

  const commitOrder = useCallback((before: WorkspaceTabLayout, windowId: string, tabId: string) => {
    const ids = completedWorkspaceTabOrder(before, current.current, windowId, tabId);
    if (ids) latest.current.commitFileOrder(ids);
  }, []);
  const reorder = useCallback((id: string, windowId: string, beforeId: string | null) => {
    const original = current.current;
    change(value => moveWorkspaceTab(value, id, windowId, beforeId));
    commitOrder(original, windowId, id);
  }, [change, commitOrder]);

  const start = useCallback((event: PointerEvent, tabId: string, owner: string) => {
    cancelInput.current?.();
    cancelInput.current = beginWorkspaceTabGesture(event, tabId, owner, {
      windows: () => layers.current.flatMap(({ id, visible }) => {
        const win = id === 'main' ? window : auxiliary.current.get(id)?.window;
        return win && !win.closed ? [{ id, window: win, visible }] : [];
      }),
      open: pointer => {
        const id = crypto.randomUUID();
        const rect = primaryContentRef.current?.getBoundingClientRect();
        const win = openWorkspaceTabWindow(id, { pointer, contentSize: rect && { width: rect.width, height: rect.height } });
        if (!win) return null;
        const releaseStyles = prepareAuxiliaryDocument(win);
        const activated = () => focus(id);
        win.addEventListener('focus', activated);
        const entry = { id, window: win, dispose() {
          if (!win.closed) win.removeEventListener('focus', activated);
          releaseStyles();
        } };
        auxiliary.current.set(id, entry);
        if (!layers.current.some(layer => layer.id === id)) layers.current.push({ id, visible: false, fullscreen: false });
        setWindowIds([...auxiliary.current.keys()]);
        return entry;
      },
      begin: () => { snapshot.current = current.current; },
      moveTab: (id, target, before) => {
        flushSync(() => change(value => moveWorkspaceTab(value, id, target, before)));
      },
      finish: cancelled => {
        const original = snapshot.current;
        snapshot.current = null;
        cancelInput.current = undefined;
        if (original) {
          if (cancelled) change(() => reconcileWorkspaceTabs(original, latest.current.ids));
          else commitOrder(original, owner, tabId);
        }
        closeEmptyWindows();
      },
    });
  }, [change, closeEmptyWindows, commitOrder, focus]);
  return { layout, current, change, reorder, surfaces, windowIds, auxiliary, focusedWindow, focus, start, primaryContentRef, desktop: supportsWorkspaceTabWindows() };
}
