import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

export type FileTabDropTarget = { tabId: string; position: 'before' | 'after' };

type DragPreview = {
  tabId: string;
  width: number;
  target: FileTabDropTarget | null;
};

type LandingRect = Pick<DOMRect, 'left' | 'top' | 'width'>;

type DragGeometry = {
  viewport: DOMRect;
  scrollLimit: number;
  slotLeft: number;
  slotWidth: number;
  slotSpan: number;
  centers: { tabId: string; left: number; width: number; x: number }[];
};

type DragPoint = { x: number; y: number };

type DragSession = {
  tabId: string;
  order: string[];
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  left: number;
  top: number;
  width: number;
  height: number;
  clientX: number;
  clientY: number;
  scrollLeft: number;
  preview: DragPreview | null;
  renderedSlot: (LandingRect & { scrollLeft: number }) | null;
  geometry: DragGeometry | null;
  released: boolean;
  frame: number;
  landing: Animation | null;
  landingAttempt: number;
  detach: () => void;
};

const DRAG_THRESHOLD = 4;
const EDGE_SCROLL_ZONE = 32;
const EDGE_SCROLL_STEP = 12;
const SLIDE_DURATION = 180;
const LANDING_ADJUSTMENT_DURATION = 90;
const MAX_LANDING_ADJUSTMENTS = 2;
const SLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function translate(left: number, top = 0) {
  return `translate3d(${left}px, ${top}px, 0)`;
}

function getDragCenter(drag: DragSession): DragPoint {
  return {
    x: drag.clientX - drag.grabOffsetX + drag.width / 2,
    y: drag.clientY - drag.grabOffsetY + drag.height / 2,
  };
}

function isInTabStrip({ x, y }: DragPoint, { left, right, top, bottom }: DOMRect) {
  return x >= left && x <= right && y >= top && y <= bottom;
}

function sameTarget(left: FileTabDropTarget | null, right: FileTabDropTarget | null) {
  return left?.tabId === right?.tabId && left?.position === right?.position;
}

function resolveDropTarget(
  drag: DragSession, geometry: DragGeometry, center: DragPoint, scrollLeft: number,
): FileTabDropTarget | null {
  if (!isInTabStrip(center, geometry.viewport) || !geometry.centers.length) return null;
  const { centers, slotSpan } = geometry;
  const originalIndex = drag.order.indexOf(drag.tabId);
  const currentTarget = drag.preview?.target;
  const currentAnchor = centers.findIndex(item => item.tabId === currentTarget?.tabId);
  let index = currentAnchor < 0 ? originalIndex : currentAnchor + (currentTarget?.position === 'after' ? 1 : 0);
  const x = center.x - geometry.viewport.left + scrollLeft;

  // Compare centers in the current layout, with the empty slot inserted.
  // After swapping, the crossed neighbor moves to the other side of the slot.
  while (index < centers.length && x > centers[index].x + slotSpan) index += 1;
  while (index > 0 && x < centers[index - 1].x) index -= 1;
  if (index === originalIndex) return null;
  if (index === centers.length) return { tabId: centers[index - 1].tabId, position: 'after' };
  return { tabId: centers[index].tabId, position: 'before' };
}

function estimateSlot(
  drag: DragSession, target: FileTabDropTarget | null, scrollLeft: number, tabGap: number,
): LandingRect | null {
  const geometry = drag.geometry;
  if (!geometry) return null;
  const { centers, slotLeft, slotWidth, viewport } = geometry;
  const anchor = target
    ? centers.findIndex(item => item.tabId === target.tabId) + (target.position === 'after' ? 1 : 0)
    : drag.order.indexOf(drag.tabId);
  const next = centers[anchor];
  const last = centers[centers.length - 1];
  const left = next?.left ?? (last ? last.left + last.width + tabGap : slotLeft);
  return { left: viewport.left + left - scrollLeft, top: viewport.top, width: slotWidth };
}

export function moveFileTab<T extends { id: string }>(
  items: T[], tabId: string, target: FileTabDropTarget | null,
): T[] {
  if (!target || target.tabId === tabId) return items;
  const from = items.findIndex(item => item.id === tabId);
  const anchor = items.findIndex(item => item.id === target.tabId);
  if (from === -1 || anchor === -1) return items;
  const to = anchor + (target.position === 'after' ? 1 : 0) - (from < anchor ? 1 : 0);
  if (from === to) return items;
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function useFileTabDrag({
  itemIds, wrapperRef, tabElements, tabGap, overflowInset, onDrop,
}: {
  itemIds: string[];
  wrapperRef: RefObject<HTMLDivElement>;
  tabElements: Map<string, HTMLDivElement>;
  tabGap: number;
  overflowInset: number;
  onDrop: (tabId: string, target: FileTabDropTarget) => void;
}) {
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const ignoreMouseClickRef = useRef(false);
  const sessionRef = useRef<DragSession | null>(null);
  const renderedPreview = useRef<DragPreview | null>(null);
  const onDropRef = useRef(onDrop);
  const slideAnimations = useRef(new Map<string, Animation>()).current;
  const previousPositions = useRef<Map<string, number> | null>(null);

  const end = useCallback((session: DragSession, commit: boolean) => {
    if (sessionRef.current !== session) return;
    sessionRef.current = null;
    session.detach();
    window.cancelAnimationFrame(session.frame);
    if (session.landing) {
      session.landing.onfinish = null;
      if (!commit) session.landing.cancel();
    }
    const target = session.preview?.target;
    if (commit && target) onDropRef.current(session.tabId, target);
    if (session.preview) setPreview(null);
  }, []);

  const land = useCallback(function animateLanding(drag: DragSession, destination: LandingRect, attempt: number) {
    const lift = liftRef.current;
    if (!lift || sessionRef.current !== drag) return;
    const from = attempt === 0
      ? { left: drag.left, top: drag.top, width: drag.width }
      : lift.getBoundingClientRect();
    const widthChanged = Math.abs(from.width - destination.width) > 0.5;
    const arrived = Math.abs(from.left - destination.left) < 0.5
      && Math.abs(from.top - destination.top) < 0.5 && !widthChanged;
    const previewReady = renderedPreview.current === drag.preview;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || (previewReady && (arrived || attempt > MAX_LANDING_ADJUSTMENTS))) {
      end(drag, true);
      return;
    }

    drag.landing?.cancel();
    const start = translate(from.left, from.top);
    lift.style.transform = start;
    lift.style.width = `${from.width}px`;
    const scale = widthChanged ? destination.width / from.width : 1;
    const finish = `${translate(destination.left, destination.top)} scaleX(${scale})`;
    const animation = lift.animate({ transform: [start, finish] }, {
      duration: arrived ? 0 : attempt === 0 ? SLIDE_DURATION : LANDING_ADJUSTMENT_DURATION,
      easing: SLIDE_EASING,
      fill: 'forwards',
    });
    // The first composited frame can advance from the input time instead of
    // waiting for a separate frame to resolve the pending animation start.
    animation.startTime = performance.now();
    drag.landing = animation;
    drag.landingAttempt = attempt;
    animation.onfinish = () => {
      if (drag.landing !== animation || renderedPreview.current !== drag.preview) return;
      const slot = tabElements.get(drag.tabId)?.getBoundingClientRect();
      if (slot) animateLanding(drag, slot, attempt + 1);
      else end(drag, false);
    };
  }, [end, tabElements]);

  useLayoutEffect(() => {
    onDropRef.current = onDrop;
    const drag = sessionRef.current;
    if (drag && (drag.order.length !== itemIds.length || drag.order.some((id, index) => itemIds[index] !== id))) {
      end(drag, false);
    }
  }, [end, itemIds, onDrop]);

  const measure = useCallback((drag: DragSession) => {
    const wrapper = wrapperRef.current;
    const slot = tabElements.get(drag.tabId);
    if (!wrapper || !slot) return;
    const slotLeft = slot.offsetLeft;
    const slotRect = slot.getBoundingClientRect();
    const slotWidth = slotRect.width;
    const slotSpan = slotWidth + tabGap;
    if (drag.preview && renderedPreview.current === drag.preview) {
      drag.scrollLeft = wrapper.scrollLeft;
      drag.renderedSlot = { left: slotRect.left, top: slotRect.top, width: slotWidth, scrollLeft: drag.scrollLeft };
    }
    // Work in the coordinates of the strip with the empty slot removed.
    // Moving the slot must not shift the hit thresholds under a still pointer.
    const centers = drag.order.flatMap(tabId => {
      const tab = tabElements.get(tabId);
      if (!tab || tabId === drag.tabId) return [];
      const left = tab.offsetLeft - (tab.offsetLeft > slotLeft ? slotSpan : 0);
      const width = tab.getBoundingClientRect().width;
      return [{ tabId, left, width, x: left + width / 2 }];
    });
    drag.geometry = {
      viewport: wrapper.getBoundingClientRect(),
      scrollLimit: Math.max(0, wrapper.scrollWidth - wrapper.clientWidth),
      slotLeft,
      slotWidth,
      slotSpan,
      centers,
    };
  }, [tabElements, tabGap, wrapperRef]);

  const publishPreview = useCallback((drag: DragSession) => {
    if (sessionRef.current !== drag || !drag.preview) return;
    const positions = new Map<string, number>();
    tabElements.forEach((element, tabId) => {
      if (tabId !== drag.tabId) positions.set(tabId, element.getBoundingClientRect().left);
    });
    previousPositions.current = positions;
    setPreview(drag.preview);
  }, [tabElements]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>, tabId: string) => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const previous = sessionRef.current;
    const order = previous?.released && previous.preview?.target
      ? moveFileTab(itemIds.map(id => ({ id })), previous.tabId, previous.preview.target).map(item => item.id)
      : itemIds;
    if (previous) end(previous, previous.released);
    ignoreMouseClickRef.current = false;
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pointerId = event.pointerId;
    const drag: DragSession = {
      tabId, order, startX: event.clientX, startY: event.clientY,
      grabOffsetX: event.clientX - rect.left, grabOffsetY: event.clientY - rect.top,
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      clientX: event.clientX, clientY: event.clientY, scrollLeft: wrapper.scrollLeft,
      preview: null, renderedSlot: null, geometry: null,
      released: false, frame: 0, landing: null, landingAttempt: 0,
      detach: () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', cancelPointer, true);
        window.removeEventListener('blur', cancel);
        window.removeEventListener('keydown', keyDown);
        wrapper.removeEventListener('lostpointercapture', captureLost);
        wrapper.removeEventListener('scroll', updateScroll);
        if (wrapper.hasPointerCapture(pointerId)) wrapper.releasePointerCapture(pointerId);
        resize.disconnect();
      },
    };
    const frame = () => {
      drag.frame = 0;
      if (sessionRef.current !== drag || !drag.preview || drag.released) return;
      const center = getDragCenter(drag);
      drag.left = center.x - drag.width / 2;
      drag.top = center.y - drag.height / 2;
      const lift = liftRef.current;
      if (lift) lift.style.transform = translate(drag.left, drag.top);
      const geometry = drag.geometry;
      let scrolled = false;
      if (geometry && geometry.scrollLimit > 0 && isInTabStrip(center, geometry.viewport)) {
        const { left, right } = geometry.viewport;
        const leftPressure = left + EDGE_SCROLL_ZONE - center.x;
        const rightPressure = center.x - (right - overflowInset - EDGE_SCROLL_ZONE);
        const pressure = leftPressure > 0 ? -leftPressure : Math.max(0, rightPressure);
        const step = EDGE_SCROLL_STEP * Math.max(-1, Math.min(1, pressure / EDGE_SCROLL_ZONE));
        const before = wrapper.scrollLeft;
        wrapper.scrollLeft = Math.max(0, Math.min(geometry.scrollLimit, before + step));
        scrolled = wrapper.scrollLeft !== before;
      }
      if (geometry) {
        drag.scrollLeft = wrapper.scrollLeft;
        const target = resolveDropTarget(drag, geometry, center, drag.scrollLeft);
        if (!sameTarget(target, drag.preview.target)) {
          drag.preview = { ...drag.preview, target };
          publishPreview(drag);
        }
      }
      if (scrolled) schedule();
    };
    const schedule = () => {
      if (drag.preview && !drag.released && !drag.frame) drag.frame = window.requestAnimationFrame(frame);
    };
    const updateScroll = () => {
      drag.scrollLeft = wrapper.scrollLeft;
      schedule();
    };
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      drag.clientX = moveEvent.clientX;
      drag.clientY = moveEvent.clientY;
      if (!drag.preview) {
        if (Math.hypot(drag.clientX - drag.startX, drag.clientY - drag.startY) < DRAG_THRESHOLD) return;
        ignoreMouseClickRef.current = true;
        // The wrapper stays mounted when the source tab is replaced by its slot.
        wrapper.setPointerCapture(pointerId);
        measure(drag);
        slideAnimations.get(tabId)?.cancel();
        slideAnimations.delete(tabId);
        drag.left = drag.clientX - drag.grabOffsetX;
        drag.top = drag.clientY - drag.grabOffsetY;
        drag.preview = { tabId, width: drag.width, target: null };
        setPreview(drag.preview);
      }
      moveEvent.preventDefault();
      schedule();
    };
    const release = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId || upEvent.button !== 0) return;
      if (!drag.preview) { end(drag, false); return; }
      drag.released = true;
      window.cancelAnimationFrame(drag.frame);
      drag.frame = 0;
      drag.clientX = upEvent.clientX;
      drag.clientY = upEvent.clientY;
      const target = drag.geometry
        ? resolveDropTarget(drag, drag.geometry, getDragCenter(drag), drag.scrollLeft)
        : drag.preview.target;
      const changed = !sameTarget(target, drag.preview.target);
      if (changed) drag.preview = { ...drag.preview, target };
      const renderedSlot = renderedPreview.current === drag.preview ? drag.renderedSlot : null;
      const slot = renderedSlot
        ? { ...renderedSlot, left: renderedSlot.left + renderedSlot.scrollLeft - drag.scrollLeft }
        : estimateSlot(drag, target, drag.scrollLeft, tabGap);

      // Start the animation from cached geometry before publishing React's last slot.
      if (slot) land(drag, slot, 0);
      drag.detach();
      if (changed && sessionRef.current === drag) {
        drag.frame = window.requestAnimationFrame(() => {
          drag.frame = window.requestAnimationFrame(() => {
            drag.frame = 0;
            publishPreview(drag);
          });
        });
      }
    };
    const cancel = () => end(drag, false);
    const cancelPointer = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) cancel();
    };
    const captureLost = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== pointerId) return;
      // A held pointer can lose capture and still deliver moves and up here.
      const target = document.elementFromPoint(lostEvent.clientX, lostEvent.clientY);
      if ((lostEvent.buttons & 1) && target && !(target instanceof HTMLIFrameElement)) return;
      cancel();
    };
    const keyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape' || !drag.preview) return;
      keyEvent.preventDefault();
      cancel();
    };
    const resize = new ResizeObserver(() => {
      if (!drag.preview) return;
      measure(drag);
      schedule();
    });
    sessionRef.current = drag;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', cancelPointer, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', keyDown);
    wrapper.addEventListener('lostpointercapture', captureLost);
    wrapper.addEventListener('scroll', updateScroll, { passive: true });
    resize.observe(wrapper);
  }, [end, itemIds, land, measure, overflowInset, publishPreview,
    slideAnimations, tabGap, wrapperRef]);

  useLayoutEffect(() => {
    renderedPreview.current = preview;
    const before = previousPositions.current;
    previousPositions.current = null;
    if (!before && !preview) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (before) {
      for (const tabId of before.keys()) {
        slideAnimations.get(tabId)?.cancel();
        slideAnimations.delete(tabId);
      }
      const moves = Array.from(before, ([tabId, left]) => {
        const node = tabElements.get(tabId);
        return { tabId, node, delta: node ? left - node.getBoundingClientRect().left : 0 };
      });
      for (const { tabId, node, delta } of moves) {
        if (!node || Math.abs(delta) < 0.5 || reducedMotion) continue;
        const animation = node.animate({ transform: [translate(delta), translate(0)] }, {
          duration: SLIDE_DURATION, easing: SLIDE_EASING,
        });
        slideAnimations.set(tabId, animation);
        animation.onfinish = () => {
          if (slideAnimations.get(tabId) === animation) slideAnimations.delete(tabId);
        };
      }
    }

    const drag = sessionRef.current;
    const lift = liftRef.current;
    if (!preview || drag?.preview !== preview || !lift) return;
    if (!drag.released) {
      lift.style.transform = translate(drag.left, drag.top);
      const wrapper = wrapperRef.current;
      const slot = tabElements.get(drag.tabId)?.getBoundingClientRect();
      if (wrapper && slot) {
        drag.scrollLeft = wrapper.scrollLeft;
        drag.renderedSlot = { left: slot.left, top: slot.top, width: slot.width, scrollLeft: drag.scrollLeft };
      }
      return;
    }
    // A pending preview may finish rendering after the animation has landed.
    // Keep the floating tab parked until its actual slot can take over.
    if (drag.landing && drag.landing.playState !== 'finished') return;
    const slot = tabElements.get(drag.tabId)?.getBoundingClientRect();
    if (slot) land(drag, slot, drag.landing ? drag.landingAttempt + 1 : 0);
    else end(drag, false);
  }, [end, land, preview, slideAnimations, tabElements, wrapperRef]);

  useEffect(() => () => {
    const drag = sessionRef.current;
    sessionRef.current = null;
    if (drag) {
      drag.detach();
      window.cancelAnimationFrame(drag.frame);
      drag.landing?.cancel();
    }
    slideAnimations.forEach(animation => animation.cancel());
    slideAnimations.clear();
  }, [slideAnimations]);

  return { preview, liftRef, onPointerDown, ignoreMouseClickRef };
}
