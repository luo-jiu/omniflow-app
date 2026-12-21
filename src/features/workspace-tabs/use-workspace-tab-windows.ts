import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { controlWorkspaceTabWindow, onWorkspaceTabWindowClosed, onWorkspaceTabWindowStack, openWorkspaceTabWindow, supportsWorkspaceTabWindows } from '@/service/workspace-tab-windows';
import { completedWorkspaceTabOrder, createWorkspaceTabLayout, moveWorkspaceTab, reconcileWorkspaceTabs, removeWorkspaceWindow, restoreDraggedWorkspaceTab, type WorkspaceTabLayout } from './layout';
import { beginWorkspaceTabGesture, type WorkspacePeerGesture } from './workspace-tab-gesture';
import { prepareAuxiliaryDocument } from './auxiliary-document';
import { WorkspaceSurfaces } from './workspace-surfaces';
import { localEditPending } from '../file-viewer/services/local-text-edits';

// Both file and browser rails must honor an overlapping window when finding
// the frontmost document under a drag.
const gestureWindows = new Map<string, Window>();

export function useWorkspaceTabWindows(
  ids: string[], initialActive: string | null, closeContents: (ids: string[]) => void,
  commitOrderForOwner: (contentIds: readonly string[]) => void,
  sharedContentRef?: React.RefObject<HTMLDivElement>,
) {
  const [surfaces] = useState(() => new WorkspaceSurfaces());
  const [layout, setLayout] = useState(() => createWorkspaceTabLayout(ids, initialActive));
  const current = useRef(layout);
  const ownContentRef = useRef<HTMLDivElement>(null);
  const primaryContentRef = sharedContentRef ?? ownContentRef;
  const auxiliary = useRef(new Map<string, { id: string; window: Window; dispose: () => void; syncStyles: () => void }>());
  const layers = useRef([{ id: 'main', visible: true, fullscreen: false }]);
  const [focusedWindow, setFocusedWindow] = useState('main');
  const [windowIds, setWindowIds] = useState<string[]>([]);
  const peer = useRef<WorkspacePeerGesture>();
  const snapshot = useRef<WorkspaceTabLayout | null>(null);
  const cancelInput = useRef<(() => void) | undefined>();
  const latest = useRef({ ids, closeContents, commitOrderForOwner });
  latest.current = { ids, closeContents, commitOrderForOwner };
  const change = useCallback((update: (value: WorkspaceTabLayout) => WorkspaceTabLayout) => {
    const next = update(current.current);
    if (next === current.current) return;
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
    gestureWindows.delete(id);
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
        // A cancelled save prompt must leave the orphaned editor reachable in the main window.
        return reason === 'invalidated' || closed.some(localEditPending)
          ? reconcileWorkspaceTabs(remaining, latest.current.ids) : remaining;
      });
      if (reason === 'closed' && closed.length) latest.current.closeContents(closed);
    });
    const stopClosing = window.electronWindow?.onClosePrimaryTabs?.(() => {
      cancelInput.current?.();
      const tabs = current.current.windows.main?.tabs ?? [];
      const closing = tabs.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]);
      if (closing.length) latest.current.closeContents(closing);
    });
    const windows = auxiliary.current;
    return () => {
      window.removeEventListener('focus', primaryFocused);
      stopClosing?.();
      unwatchStack();
      remove();
      cancelInput.current?.();
      for (const entry of windows.values()) {
        entry.dispose();
        gestureWindows.delete(entry.id);
        controlWorkspaceTabWindow(entry.id, 'close');
      }
      windows.clear();
    };
  }, [change, focus, forget]);

  const commitOrder = useCallback((before: WorkspaceTabLayout, windowId: string, tabId: string) => {
    const ids = completedWorkspaceTabOrder(before, current.current, windowId, tabId);
    if (ids) latest.current.commitOrderForOwner(ids);
  }, []);
  const reorder = useCallback((id: string, windowId: string, beforeId: string | null) => {
    const original = current.current;
    change(value => moveWorkspaceTab(value, id, windowId, beforeId));
    commitOrder(original, windowId, id);
  }, [change, commitOrder]);

  const start = useCallback((event: PointerEvent, tabId: string, owner: string) => {
    cancelInput.current?.();
    if (snapshot.current) return; // A dropped page is awaiting confirmation from its receiving workspace.
    const dragSelections = new Map<string, string | null>();
    cancelInput.current = beginWorkspaceTabGesture(event, tabId, owner, {
      peer: peer.current,
      windows: () => layers.current.flatMap(({ id, visible }) => {
        const win = id === 'main' ? window : gestureWindows.get(id);
        return win && !win.closed ? [{ id, window: win, visible }] : [];
      }),
      open: pointer => {
        const id = crypto.randomUUID();
        const rect = primaryContentRef.current?.getBoundingClientRect();
        const win = openWorkspaceTabWindow(id, { pointer, contentSize: rect && { width: rect.width, height: rect.height } });
        if (!win) return null;
        const styles = prepareAuxiliaryDocument(win);
        const activated = () => focus(id);
        win.addEventListener('focus', activated);
        const entry = { id, window: win, syncStyles: styles.syncStyles, dispose() {
          if (!win.closed) win.removeEventListener('focus', activated);
          styles.dispose();
        } };
        auxiliary.current.set(id, entry);
        gestureWindows.set(id, win);
        if (!layers.current.some(layer => layer.id === id)) layers.current.push({ id, visible: false, fullscreen: false });
        return entry;
      },
      begin: () => { snapshot.current = current.current; },
      moveTab: (id, target, before) => {
        const previous = current.current;
        // Commit the new portal and its tab together. The gesture measures it before
        // showing the window, before mutation observers can copy newly inserted CSS.
        const opening = previous.windows[target] ? undefined : auxiliary.current.get(target);
        flushSync(() => {
          if (opening) setWindowIds([...auxiliary.current.keys()]);
          change(value => moveWorkspaceTab(value, id, target, before));
        });
        opening?.syncStyles();
        for (const [windowId, state] of Object.entries(current.current.windows)) {
          if (state !== previous.windows[windowId]) dragSelections.set(windowId, state.activeId);
        }
      },
      finish: cancelled => {
        const original = snapshot.current;
        snapshot.current = null;
        cancelInput.current = undefined;
        if (original) {
          if (cancelled) change(value => restoreDraggedWorkspaceTab(
            reconcileWorkspaceTabs(value, latest.current.ids), original, tabId, dragSelections,
          ));
          else commitOrder(original, owner, tabId);
        }
        closeEmptyWindows();
      },
    });
  }, [change, closeEmptyWindows, commitOrder, focus, primaryContentRef]);
  return { peer, layout, current, change, reorder, surfaces, windowIds, auxiliary, focusedWindow, focus, start, primaryContentRef, desktop: supportsWorkspaceTabWindows() };
}
