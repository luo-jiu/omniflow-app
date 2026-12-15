import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { moveWorkspaceSurface } from '@/features/file-viewer/services/move-workspace-surface';
import { ViewerParking, ViewerParkingContext } from '@/features/file-viewer/session/viewer-parking';

// Flowing documents rewrap in split view. Measure from the first block so the tab
// inset itself never counts as part of the document.
function captureBlockReflow(viewport: HTMLElement) {
  const first = viewport.firstElementChild;
  if (!first || viewport.dataset.workspaceScroll !== 'blocks' || viewport.scrollTop <= 0) return;
  const styles = viewport.ownerDocument.defaultView?.getComputedStyle(viewport);
  const top = viewport.getBoundingClientRect().top + (parseFloat(styles?.scrollPaddingTop ?? '') || 0);
  const blocks = viewport.children;
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (blocks[mid].getBoundingClientRect().bottom <= top) low = mid + 1;
    else high = mid;
  }
  const block = blocks[low];
  if (!block) return;
  const offset = () => block.getBoundingClientRect().top - first.getBoundingClientRect().top;
  const before = offset();
  return () => block.parentElement === viewport && first === viewport.firstElementChild ? offset() - before : 0;
}

function scrollViewports(element: HTMLElement) {
  return element.querySelectorAll<HTMLElement>(
    '[data-workspace-scroll], [data-scroll-under-tabs]:not([data-scroll-under-tabs="viewer"])',
  );
}

interface MountedSurface {
  element: HTMLElement;
  document: Document;
  parking?: ViewerParking;
  cancelRestore?: () => void;
}

// The portal container and component identity survive changes of window or split side.
export class WorkspaceSurfaces {
  private slots = new Map<string, HTMLElement>();
  private surfaces = new Map<string, MountedSurface>();
  private readonly mountListeners = new Set<() => void>();
  private auxiliaryParking = new WeakMap<Document, HTMLElement>();
  private parking: HTMLElement | null = null;
  private parkedScroll = new WeakMap<HTMLElement, { top: number; left: number; reflow?: () => number }>();

  setParking = (node: HTMLDivElement | null) => {
    this.parking = node;
    if (node) for (const id of this.surfaces.keys()) this.place(id);
  };

  slot(id: string, node: HTMLElement) {
    this.slots.set(id, node);
    this.place(id);
    return () => {
      if (this.slots.get(id) === node) {
        this.slots.delete(id);
        this.place(id);
      }
    };
  }

  // The tab hint observes the existing portal lifetime, including viewers parked
  // in another window. It must never instantiate a viewer to check its status.
  isMounted(id: string) { return this.surfaces.has(id); }

  subscribeMounts = (listener: () => void) => {
    this.mountListeners.add(listener);
    return () => { this.mountListeners.delete(listener); };
  };

  mount(id: string, surface: HTMLElement, parking?: ViewerParking) {
    const entry: MountedSurface = { element: surface, document: surface.ownerDocument, parking };
    this.surfaces.set(id, entry);
    this.place(id);
    this.mountListeners.forEach(listener => listener());
    return () => {
      entry.cancelRestore?.();
      this.surfaces.delete(id);
      this.mountListeners.forEach(listener => listener());
      const previousParent = surface.parentElement;
      surface.remove();
      this.dropEmptyParking(previousParent);
    };
  }

  setHost(id: string, host: Window) {
    const entry = this.surfaces.get(id);
    if (!entry) return;
    entry.document = host.closed ? document : host.document;
    this.place(id);
  }

  private parkingFor(doc: Document) {
    if (doc === document) return this.parking;
    let node = this.auxiliaryParking.get(doc);
    if (!node) {
      node = doc.createElement('div');
      node.dataset.workspaceParking = '';
      node.hidden = true;
      node.style.display = 'none';
      doc.body.appendChild(node);
      this.auxiliaryParking.set(doc, node);
    }
    return node;
  }

  private dropEmptyParking(node: HTMLElement | null) {
    if (node && node.childElementCount === 0 && this.auxiliaryParking.get(node.ownerDocument) === node) {
      this.auxiliaryParking.delete(node.ownerDocument);
      node.remove();
    }
  }

  private restoreScroll(entry: MountedSurface) {
    const doc = entry.element.ownerDocument;
    const view = doc === document ? null : doc.defaultView;
    // A newly opened Electron window can still be 0 × 0. Measuring blocks now
    // would use a temporary line width and Chromium would clamp scrollTop to 0.
    if (view && (view.innerWidth === 0 || view.innerHeight === 0)) {
      const onResize = () => {
        entry.cancelRestore?.();
        this.restoreScroll(entry);
      };
      view.addEventListener('resize', onResize);
      entry.cancelRestore = () => {
        view.removeEventListener('resize', onResize);
        entry.cancelRestore = undefined;
      };
      return;
    }
    for (const viewport of scrollViewports(entry.element)) {
      const position = this.parkedScroll.get(viewport);
      if (!position) continue;
      this.parkedScroll.delete(viewport);
      viewport.scrollTop = position.top + (position.reflow?.() ?? 0);
      viewport.scrollLeft = position.left;
    }
  }

  private place(id: string) {
    const entry = this.surfaces.get(id);
    if (!entry) return;
    const owner = entry.document.defaultView;
    const doc = owner && !owner.closed ? entry.document : document;
    const slot = this.slots.get(id);
    const parent = slot?.ownerDocument === doc ? slot : this.parkingFor(doc);
    const previousParent = entry.element.parentElement;
    if (!parent || previousParent === parent) return;
    entry.cancelRestore?.();

    // Moving into display:none can clear Chromium's scroll offsets even with moveBefore.
    // Keep only the same live reading surfaces. A replacement gets its own viewer snapshot.
    if (parent !== slot && previousParent) {
      if (previousParent.dataset.workspaceContentSlot !== undefined) entry.parking?.setParked(true);
      for (const viewport of scrollViewports(entry.element)) {
        const { scrollTop: top, scrollLeft: left } = viewport;
        if (top || left) this.parkedScroll.set(viewport, { top, left, reflow: captureBlockReflow(viewport) });
      }
    }
    moveWorkspaceSurface(parent, entry.element);
    if (parent === slot) {
      entry.parking?.setParked(false);
      if (previousParent) this.restoreScroll(entry);
    }
    this.dropEmptyParking(previousParent);
  }
}

export function WorkspaceSlot({ id, surfaces, onInteract }: { id: string; surfaces: WorkspaceSurfaces; onInteract?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const interaction = useRef(onInteract);
  interaction.current = onInteract;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const release = surfaces.slot(id, node);
    const focus = () => interaction.current?.();
    node.addEventListener('pointerdown', focus, true);
    node.addEventListener('focusin', focus);
    return () => {
      node.removeEventListener('pointerdown', focus, true);
      node.removeEventListener('focusin', focus);
      release();
    };
  }, [id, surfaces]);
  return <div ref={ref} data-workspace-content-slot={id} style={{ display: 'flex', flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }} />;
}

export function WorkspaceSurface({ id, host, surfaces, children }: { id: string; host: Window; surfaces: WorkspaceSurfaces; children: ReactNode }) {
  const [surface] = useState(() => {
    const node = (host.closed ? document : host.document).createElement('div');
    node.dataset.viewerInteractionRoot = '';
    node.style.cssText = 'position:relative;display:flex;flex:1;min-width:0;min-height:0;overflow:hidden';
    return node;
  });
  const [parking] = useState(() => new ViewerParking());
  useLayoutEffect(() => surfaces.mount(id, surface, parking), [id, surface, surfaces, parking]);
  useLayoutEffect(() => surfaces.setHost(id, host), [id, host, surfaces]);
  return createPortal(<ViewerParkingContext.Provider value={parking}>{children}</ViewerParkingContext.Provider>, surface);
}
