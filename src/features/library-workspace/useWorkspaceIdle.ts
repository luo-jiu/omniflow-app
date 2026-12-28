import { useLayoutEffect, useState } from 'react';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { observeWorkspaceMenu } from '@/service/overlay/native-menu.api';

const idleDelay = 5_000;
const activityEvents = [
  'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'wheel', 'keydown',
  'dragstart', 'dragover', 'dragend', 'drop', 'focusin', 'focusout', 'toggle', 'contextmenu',
] as const;

function hasInteraction(doc: Document) {
  // Mouse clicks can leave the play button focused indefinitely.
  if (doc.activeElement?.matches(':focus-visible, input:not([type="range"]), textarea, select, [contenteditable="true"]')) return true;
  if (doc.querySelector(':popover-open, .primary-content-toolbar [aria-expanded="true"], [data-file-tab-lift]')) return true;
  // Parked tabs and closed popovers can still contain menus.
  const overlays = doc.querySelectorAll('[role="menu"], [role="dialog"], [role="alertdialog"], dialog[open], .semi-modal-wrap');
  return Array.from(overlays).some(node => node.getClientRects().length && doc.defaultView?.getComputedStyle(node).visibility !== 'hidden');
}

export function useWorkspaceIdle(host: HTMLElement | null, enabled: boolean): boolean {
  const { workspaceWindowId = 'main' } = useLibraryWorkspaceControls();
  const [idle, setIdle] = useState(false);
  useLayoutEffect(() => {
    setIdle(false);
    const doc = host?.ownerDocument;
    const win = doc?.defaultView;
    if (!enabled || !doc || !win) return;

    const pointers = new Set<number>();
    let drag: Event | undefined;
    let nativeMenu = false;
    let deadline: number;
    let timer: number | undefined;
    const check = () => {
      const remaining = deadline - win.performance.now();
      if (remaining > 0) timer = win.setTimeout(check, Math.ceil(remaining));
      else if (nativeMenu || pointers.size || (drag && !drag.defaultPrevented) || hasInteraction(doc)) {
        timer = win.setTimeout(check, idleDelay);
      } else {
        timer = undefined;
        setIdle(true);
      }
    };
    // A burst of pointer moves only pushes the deadline out. Keep a single timer.
    const wake = () => {
      deadline = win.performance.now() + idleDelay;
      if (timer !== undefined) return;
      setIdle(false);
      timer = win.setTimeout(check, idleDelay);
    };
    const release = () => {
      pointers.clear();
      drag = undefined;
      wake();
    };
    const activity = (event: Event) => {
      const pointer = event as PointerEvent;
      if (event.type === 'pointerdown') pointers.add(pointer.pointerId);
      if (event.type === 'pointerup' || event.type === 'pointercancel'
        || (event.type === 'pointermove' && pointer.buttons === 0)) pointers.delete(pointer.pointerId);
      if (event.type === 'dragstart') drag = event;
      if (event.type === 'dragend' || event.type === 'drop') return release();
      wake();
    };
    const unsubscribe = observeWorkspaceMenu(workspaceWindowId, open => {
      nativeMenu = open;
      // The native popup can consume the right-button release.
      if (open) release();
      else wake();
    });
    const options = { capture: true, passive: true };
    for (const name of activityEvents) win.addEventListener(name, activity, options);
    win.addEventListener('blur', release);
    win.addEventListener('focus', wake);
    doc.addEventListener('visibilitychange', release);
    return () => {
      unsubscribe();
      win.clearTimeout(timer);
      for (const name of activityEvents) win.removeEventListener(name, activity, options);
      win.removeEventListener('blur', release);
      win.removeEventListener('focus', wake);
      doc.removeEventListener('visibilitychange', release);
    };
  }, [host, enabled, workspaceWindowId]);
  return enabled && !!host && idle;
}
