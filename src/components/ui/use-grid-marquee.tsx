import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import styled from 'styled-components';

const SelectionBox = styled.div`
  position: absolute;
  pointer-events: none;
  z-index: 2;
  box-sizing: border-box;
  border: 1px solid var(--app-focus-border);
  background: color-mix(in srgb, var(--app-focus-border) 15%, transparent);
`;

type Point = { x: number; y: number };
type Preview = { left: number; top: number; width: number; height: number; keys: string[] };

export function useGridMarquee(scope: string | null, selected: readonly string[], commit: (keys: string[]) => void) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const cancel = useRef<() => void>();
  useLayoutEffect(() => () => cancel.current?.(), [scope]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const host = event.currentTarget;
    if (scope === null || !event.isPrimary || event.button !== 0 || event.pointerType === 'touch'
      || (event.target as Element).closest('[data-grid-select-key], button, input, a, [role=button]')) return;
    const bounds = host.getBoundingClientRect();
    if (event.clientX >= bounds.left + host.clientLeft + host.clientWidth
      || event.clientY >= bounds.top + host.clientTop + host.clientHeight) return;

    cancel.current?.();
    event.preventDefault();
    // A file grid can extend under tabs or breadcrumbs. Drag from the visible edge.
    const topInset = parseFloat(host.ownerDocument.defaultView?.getComputedStyle(host).scrollPaddingTop ?? '') || 0;
    const id = event.pointerId;
    const initialKeys = event.metaKey || event.ctrlKey || event.shiftKey ? selected : [];
    let pointer: Point = { x: event.clientX, y: event.clientY };
    function localPoint(p: Point) {
      const rect = host.getBoundingClientRect();
      return {
        x: host.scrollLeft + Math.max(0, Math.min(host.clientWidth, p.x - rect.left - host.clientLeft)),
        y: host.scrollTop + Math.max(topInset, Math.min(host.clientHeight, p.y - rect.top - host.clientTop)),
      };
    }
    const origin = localPoint(pointer);
    let dragging = false;
    let frame = 0;
    function measure(): Preview {
      const end = localPoint(pointer);
      const left = Math.min(origin.x, end.x), top = Math.min(origin.y, end.y);
      const width = Math.abs(origin.x - end.x), height = Math.abs(origin.y - end.y);
      const keys = new Set(initialKeys);
      const hostRect = host.getBoundingClientRect();
      const x = hostRect.left + host.clientLeft - host.scrollLeft + left;
      const y = hostRect.top + host.clientTop - host.scrollTop + top;
      dragging ||= Math.max(width, height) >= 3;
      if (dragging) {
        for (const item of host.querySelectorAll<HTMLElement>('[data-grid-select-key]:not([aria-disabled=true])')) {
          const b = item.getBoundingClientRect();
          if (b.right > x && b.left < x + width && b.bottom > y && b.top < y + height) keys.add(item.dataset.gridSelectKey!);
        }
      }
      return { left, top, width, height, keys: [...keys] };
    }
    function update() {
      frame = 0;
      const next = measure();
      if (!dragging) return;
      setPreview(next);
      const rect = host.getBoundingClientRect();
      const edge = Math.min(24, (host.clientHeight - topInset) / 4);
      const delta = pointer.y < rect.top + topInset + edge ? -10 : pointer.y > rect.bottom - edge ? 10 : 0;
      if (delta && (delta < 0 ? host.scrollTop > 0 : host.scrollTop < host.scrollHeight - host.clientHeight - 1)) {
        host.scrollTop += delta;
        schedule();
      }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    function move(e: PointerEvent) {
      if (e.pointerId !== id) return;
      pointer = { x: e.clientX, y: e.clientY };
      schedule();
    }
    function stop() {
      cancel.current = undefined;
      cancelAnimationFrame(frame);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', end);
      host.removeEventListener('pointercancel', abort);
      host.removeEventListener('lostpointercapture', abort);
      host.removeEventListener('scroll', schedule);
      window.removeEventListener('blur', stop);
      window.removeEventListener('keydown', escape, true);
      if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
      setPreview(null);
    }
    function end(e: PointerEvent) {
      if (e.pointerId !== id) return;
      pointer = { x: e.clientX, y: e.clientY };
      const { keys } = measure();
      stop();
      commit(keys);
    }
    function abort(e: PointerEvent) { if (e.pointerId === id) stop(); }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
    host.setPointerCapture(id);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerup', end);
    host.addEventListener('pointercancel', abort);
    host.addEventListener('lostpointercapture', abort);
    host.addEventListener('scroll', schedule);
    window.addEventListener('blur', stop);
    window.addEventListener('keydown', escape, true);
    cancel.current = stop;
  }
  return {
    onPointerDown,
    visibleKeys: preview?.keys ?? selected,
    box: preview && <SelectionBox aria-hidden="true" data-grid-marquee="" style={{
      left: preview.left, top: preview.top, width: preview.width, height: preview.height,
    }} />,
  };
}
