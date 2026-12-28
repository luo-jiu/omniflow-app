import type { TransferHit, TransferResult } from '@/shared/workspace-file-transfer';
import { containsTabRailPoint } from '@/shared/workspace-tab-window';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';

export interface WorkspaceGestureWindow {
  id: string;
  window: Window;
  visible?: boolean;
}

export interface WorkspaceTabGestureHost {
  /** Visible candidates in front-to-back order. The primary window has id "main". */
  windows(): readonly WorkspaceGestureWindow[];
  open(pointer: Point): WorkspaceGestureWindow | null;
  begin(): void;
  moveTab(tabId: string, targetId: string, beforeId: string | null): void;
  finish(cancel: boolean): void;
  peer?: WorkspacePeerGesture;
}
export interface WorkspacePeerGesture {
  preview(tabId: string, point: Point, carrier: string | null): Promise<TransferHit>;
  drop(tabId: string, point: Point, carrier: string | null): Promise<TransferResult>;
  clear(): void;
}

interface Point { x: number; y: number }

const DRAG_SLOP = 4;
const EDGE_ZONE = 32;
const MAX_SCROLL_STEP = 12;

function screenPoint(event: PointerEvent): Point {
  return { x: event.screenX, y: event.screenY };
}

function inWindow(win: Window, point: Point) {
  return point.x >= win.screenX && point.x < win.screenX + win.outerWidth
    && point.y >= win.screenY && point.y < win.screenY + win.outerHeight;
}

// The strip is ordered by actual, untransformed layout coordinates. A tab's
// horizontal drag feedback must never change where its neighbours are hit.
function insertionBefore(rail: HTMLElement, x: number, movingId: string): string | null {
  const children = rail.children;
  let low = 0;
  let high = children.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const child = children[mid] as HTMLElement;
    if (x < child.offsetLeft + child.offsetWidth / 2) high = mid;
    else low = mid + 1;
  }
  for (let i = low; i < children.length; i++) {
    const id = (children[i] as HTMLElement).dataset.workspaceTabId;
    if (id && movingId !== id) return id;
  }
  return null;
}

function nextTab(tab: HTMLElement) {
  let sibling = tab.nextElementSibling as HTMLElement | null;
  while (sibling && !sibling.dataset.workspaceTabId) sibling = sibling.nextElementSibling as HTMLElement | null;
  return sibling?.dataset.workspaceTabId ?? null;
}

function browserTabOrigin(rail: HTMLElement, selector: string) {
  const tab = rail.querySelector<HTMLElement>(selector);
  if (!tab) return null;
  // A hidden about:blank can still be zero-width on its first layout. Its single
  // tab will fit the native window, so exclude the transient top scrollbar now.
  const previous = rail.style.overflowX;
  try {
    rail.style.overflowX = 'hidden';
    return tab.getBoundingClientRect();
  } finally {
    rail.style.overflowX = previous;
  }
}

export function beginWorkspaceTabGesture(
  down: PointerEvent,
  tabId: string,
  sourceId: string,
  host: WorkspaceTabGestureHost,
): () => void {
  const source = host.windows().find(item => item.id === sourceId);
  const tab = (down.target as Element | null)?.closest<HTMLElement>('[data-workspace-tab-id]');
  if (!source || !tab || tab.dataset.workspaceTabId !== tabId || down.button !== 0 || down.pointerType === 'touch') {
    return () => {};
  }
  const railKind = tab.closest<HTMLElement>('[data-workspace-tab-rail]')?.dataset.workspaceTabRail;
  if (railKind === undefined) return () => {};
  const railSelector = `[data-workspace-tab-rail="${CSS.escape(railKind)}"]`;
  const tabSelector = `[data-workspace-tab-id="${CSS.escape(tabId)}"]`;
  const sourceWindow = source.window;
  // The document root lives for the entire press, even when its tab or its
  // source rail moves into another document. Never capture on the tab itself.
  const capture = sourceWindow.document.documentElement;
  const pointerId = down.pointerId;
  const tabRect = tab.getBoundingClientRect();
  const grabX = down.clientX - tabRect.left;
  const grabY = down.clientY - tabRect.top;
  const originalPosition = { x: sourceWindow.screenX, y: sourceWindow.screenY };
  let anchor = screenPoint(down);
  let last = anchor;
  let threshold = Math.max(1, tabRect.height);
  let owner: WorkspaceGestureWindow = source;
  let carrier: WorkspaceGestureWindow | null = null;
  let departing: WorkspaceGestureWindow | null = null;
  let floatOffset: Point = { x: 0, y: 0 };
  let beforeId = nextTab(tab);
  let floating = false;
  let started = false;
  let ended = false;
  let frame = 0;
  let previewBusy = false;
  let previewQueued = false;
  let overPeer = false;
  let painted: HTMLElement | null = null;
  let paintedOwner: WorkspaceGestureWindow | null = null;
  const rails = new Map<Window, HTMLElement>();

  function getRail(entry: WorkspaceGestureWindow) {
    if (entry.window.closed) return null;
    const previous = rails.get(entry.window);
    if (previous?.isConnected) return previous;
    const rail = entry.window.document.querySelector<HTMLElement>(railSelector);
    if (rail) rails.set(entry.window, rail);
    return rail;
  }

  function clearFeedback() {
    if (painted) {
      painted.style.removeProperty('translate');
      painted.style.removeProperty('z-index');
      painted.style.removeProperty('pointer-events');
    }
    painted = null;
    paintedOwner = null;
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
  }

  function place(target: WorkspaceGestureWindow, before: string | null) {
    if (owner.id === target.id && before === beforeId) return;
    host.moveTab(tabId, target.id, before);
    owner = target;
    beforeId = before;
  }

  // Returns whether edge scrolling should continue with a stationary pointer.
  function alignTab(allowScroll: boolean) {
    const rail = getRail(owner);
    if (!rail) return false;
    const rect = rail.getBoundingClientRect();
    const x = last.x - owner.window.screenX - rect.left;
    if (x < 0 || x >= rect.width) return false;
    let scrolled = false;
    if (allowScroll && rail.scrollWidth > rail.clientWidth) {
      const rightInset = parseFloat(owner.window.getComputedStyle(rail).paddingRight) || 0;
      const pressure = x < EDGE_ZONE ? x - EDGE_ZONE : Math.max(0, x - (rect.width - rightInset - EDGE_ZONE));
      const step = Math.max(-1, Math.min(1, pressure / EDGE_ZONE)) * MAX_SCROLL_STEP;
      const old = rail.scrollLeft;
      if (step) rail.scrollLeft += step;
      scrolled = rail.scrollLeft !== old;
    }
    const contentX = x + rail.scrollLeft;
    place(owner, insertionBefore(rail, contentX, tabId));
    if (!painted?.isConnected || paintedOwner !== owner) {
      clearFeedback();
      painted = rail.querySelector<HTMLElement>(tabSelector);
      paintedOwner = owner;
    }
    if (painted) {
      const width = painted.offsetWidth;
      const left = Math.min(Math.max(0, x - Math.min(grabX, width)), Math.max(0, rect.width - width));
      painted.style.translate = `${left + rail.scrollLeft - painted.offsetLeft}px 0`;
      painted.style.zIndex = '3';
      painted.style.pointerEvents = 'none';
    }
    return scrolled;
  }

  function paint() {
    frame = 0;
    if (ended || floating) return;
    if (alignTab(true)) requestPaint();
  }

  function requestPaint() {
    if (!frame) frame = window.requestAnimationFrame(paint);
  }

  function railAt(target: WorkspaceGestureWindow, point: Point) {
    const win = target.window;
    if (target.visible === false || win.closed || target.id === carrier?.id || !inWindow(win, point)) return null;
    const rail = getRail(target);
    if (!rail) return null;
    const rect = rail.getBoundingClientRect();
    const x = point.x - win.screenX - rect.left;
    const y = point.y - win.screenY - rect.top;
    return containsTabRailPoint(x, y, rect.width, rect.height) ? { target, rail, x } : null;
  }

  function dockTarget(point: Point) {
    // Only a matching strip competes for the drag. Window bodies can cover it.
    for (const target of host.windows()) {
      if (target.id === departing?.id) continue;
      const hit = railAt(target, point);
      if (hit) return hit;
    }
    return null;
  }

  function moveCarrier(point: Point) {
    if (carrier) controlWorkspaceTabWindow(carrier.id, 'move', {
      x: point.x - floatOffset.x, y: point.y - floatOffset.y,
    });
  }

  function tearOff(point: Point, reuseSource: boolean) {
    const nextCarrier = reuseSource ? source : carrier ?? host.open(point);
    if (!nextCarrier) return false;
    clearFeedback();
    carrier = nextCarrier;
    departing = reuseSource ? null : owner;
    floatOffset = {
      x: reuseSource ? anchor.x - owner.window.screenX : 2 + grabX,
      y: anchor.y - owner.window.screenY,
    };
    place(carrier, null);
    if (railKind === 'browser' && !reuseSource) {
      // Browser tabs share the title bar with native controls. Measure the actual
      // destination once per tear-off, including its platform inset and tab curve.
      const targetRail = getRail(carrier);
      const origin = targetRail && browserTabOrigin(targetRail, tabSelector);
      if (origin) floatOffset = { x: origin.left + grabX, y: origin.top + grabY };
    }
    floating = true;
    moveCarrier(point);
    controlWorkspaceTabWindow(carrier.id, carrier.id === sourceId ? 'show' : 'show-passive');
    return true;
  }

  function dockLocally(point: Point, probe = point) {
    if (!floating || !carrier) return false;
    const hit = dockTarget(point);
    // A moving pointer need not pause for IPC, but a late response must never
    // attach to a different strip or pull a tab back after it has left.
    if (!hit || (probe !== point && dockTarget(probe)?.target.id !== hit.target.id)) return false;
    place(hit.target, insertionBefore(hit.rail, hit.x + hit.rail.scrollLeft, tabId));
    departing = null;
    floating = false;
    anchor = point;
    threshold = Math.max(1, hit.rail.querySelector('[data-workspace-tab-id]')?.getBoundingClientRect().height ?? tabRect.height);
    controlWorkspaceTabWindow(carrier.id, carrier.id === sourceId ? 'park' : 'hide');
    controlWorkspaceTabWindow(hit.target.id, 'raise');
    return true;
  }

  function previewPeer() {
    if (!host.peer || ended) return;
    if (previewBusy) { previewQueued = true; return; }
    previewBusy = true;
    const point = last;
    void host.peer.preview(tabId, point, floating ? carrier?.id ?? null : null).then(hit => {
      if (ended) return;
      if (hit === 'local' && dockLocally(last, point)) {
        previewQueued = false;
        overPeer = false;
        requestPaint();
        return;
      }
      if (point !== last) return;
      const wasOverPeer = overPeer;
      overPeer = hit === 'peer';
      if (wasOverPeer !== overPeer && floating && carrier) {
        controlWorkspaceTabWindow(carrier.id, overPeer ? (carrier.id === sourceId ? 'park' : 'hide')
          : (carrier.id === sourceId ? 'show' : 'show-passive'));
      }
    }).catch(() => {}).finally(() => {
      previewBusy = false;
      if (previewQueued) { previewQueued = false; previewPeer(); }
    });
  }

  function shouldDetach(point: Point) {
    if (!inWindow(owner.window, point)) return true;
    if (Math.abs(point.y - anchor.y) < threshold) return false;
    // The browser strip can be taller than its tabs. Crossing it from one
    // edge to the other after docking should not flash a second tear-off.
    return !carrier || !railAt(owner, point);
  }

  function update(point: Point) {
    if (ended || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    last = point;
    let reuseSource = false;
    if (!started) {
      if (Math.hypot(point.x - anchor.x, point.y - anchor.y) < DRAG_SLOP) return;
      started = true;
      capture.setPointerCapture(pointerId);
      host.begin();
      host.moveTab(tabId, sourceId, beforeId);
      // A detached single tab has no neighbours to reorder. Start moving the
      // existing window even on a horizontal drag towards another strip.
      reuseSource = sourceId !== 'main' && getRail(owner)?.querySelectorAll('[data-workspace-tab-id]').length === 1;
    }
    const detached = !floating && (reuseSource || shouldDetach(point)) && tearOff(point, reuseSource);
    // A newly empty file strip or a tall browser strip can still contain the
    // pointer on tear-off. Only allow a return once it has actually left.
    if (departing && !railAt(departing, point)) departing = null;
    if (floating && (host.peer || !dockLocally(point))) {
      if (!detached) moveCarrier(point);
      previewPeer();
      return;
    }
    requestPaint();
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    if (!event.buttons) { end(false); return; }
    update(screenPoint(event));
    if (started) event.preventDefault();
  }

  function release(event: PointerEvent) {
    if (event.pointerId !== pointerId || event.button !== 0) return;
    const point = screenPoint(event);
    if (point.x !== last.x || point.y !== last.y) update(point);
    if (started && !floating) alignTab(false);
    end(false);
  }

  function cancelPointer(event: PointerEvent) {
    if (event.pointerId === pointerId) end(true);
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      end(true);
    }
  }

  function blockClick(event: MouseEvent) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function end(cancel: boolean) {
    if (ended) return;
    ended = true;
    clearFeedback();
    sourceWindow.removeEventListener('pointermove', move, true);
    sourceWindow.removeEventListener('pointerup', release, true);
    sourceWindow.removeEventListener('pointercancel', cancelPointer, true);
    sourceWindow.removeEventListener('keydown', key, true);
    sourceWindow.removeEventListener('pagehide', cancelGesture);
    sourceWindow.removeEventListener('blur', cancelGesture);
    capture.removeEventListener('lostpointercapture', cancelPointer);
    if (capture.hasPointerCapture(pointerId)) capture.releasePointerCapture(pointerId);
    if (!started) return;
    const finish = (cancel: boolean, transferred: boolean) => {
      if (cancel && carrier?.id === sourceId && !sourceWindow.closed) {
        controlWorkspaceTabWindow(sourceId, 'move', originalPosition);
        controlWorkspaceTabWindow(sourceId, 'show');
      }
      host.finish(cancel);
      const destination = cancel ? source : owner;
      if (!transferred && destination && !destination.window.closed) {
        if (floating && !cancel) controlWorkspaceTabWindow(destination.id, 'drop', last);
        else controlWorkspaceTabWindow(destination.id, 'focus');
      }
    };
    if (!cancel && host.peer && (floating || overPeer)) {
      void host.peer.drop(tabId, last, floating ? carrier?.id ?? null : null).then(result => {
        if (result === 'local') dockLocally(last);
        finish(result === 'rejected', result === 'accepted');
      }, () => finish(true, false)).finally(() => host.peer?.clear());
    } else {
      host.peer?.clear();
      finish(cancel, false);
    }
    // Swallow the compatibility click which Chromium dispatches immediately
    // after a drag ends. A later independent click remains a regular click.
    sourceWindow.addEventListener('click', blockClick, { capture: true, once: true });
    window.setTimeout(() => sourceWindow.removeEventListener('click', blockClick, true), 0);
  }

  function cancelGesture() { end(true); }
  sourceWindow.addEventListener('pointermove', move, true);
  sourceWindow.addEventListener('pointerup', release, true);
  sourceWindow.addEventListener('pointercancel', cancelPointer, true);
  sourceWindow.addEventListener('keydown', key, true);
  sourceWindow.addEventListener('pagehide', cancelGesture);
  sourceWindow.addEventListener('blur', cancelGesture);
  capture.addEventListener('lostpointercapture', cancelPointer);
  return cancelGesture;
}
