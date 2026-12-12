import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArchiveViewMode } from '../session/archive-card-session';
import { useArchiveViewMode, type ArchiveZoomOptions } from './useArchiveViewMode';

afterEach(() => { vi.unstubAllGlobals(); });

describe('archive view mode', () => {
  it('carries the visible card and its relative scroll offset into the other layout', () => {
    let renderedMode: ArchiveViewMode = 'grid';
    const card = {
      getBoundingClientRect() {
        const { offset, height } = {
          grid: { offset: 400, height: 200 },
          compact: { offset: 180, height: 120 },
          list: { offset: 144, height: 72 },
        }[renderedMode];
        const top = 10 + offset - viewport.scrollTop;
        return { top, bottom: top + height, height };
      },
    };
    const viewport = {
      scrollTop: 450,
      clientTop: 0,
      getBoundingClientRect: () => ({ top: 10 }),
      querySelectorAll: () => [card],
      contains: (item: object) => item === card,
    };
    const viewportRef = { current: viewport as unknown as HTMLElement };
    let layout: ReturnType<typeof useArchiveViewMode>;

    function Archive() {
      layout = useArchiveViewMode(viewportRef);
      renderedMode = layout.viewMode;
      return null;
    }

    let renderer: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Archive />); });
    try {
      act(() => layout.changeViewMode('compact'));
      expect(layout!.viewModeRef.current).toBe('compact');
      expect(viewport.scrollTop).toBe(210);

      act(() => layout.changeViewMode('list'));
      expect(layout!.viewModeRef.current).toBe('list');
      expect(viewport.scrollTop).toBe(162);

      act(() => layout.changeViewMode('grid'));
      expect(viewport.scrollTop).toBe(450);

      act(() => layout.restoreViewMode('compact'));
      expect(layout!.viewModeRef.current).toBe('compact');
      expect(viewport.scrollTop).toBe(450);
    } finally {
      act(() => renderer.unmount());
    }
  });

  it('bounds zoom independently by mode and archive identity, surviving remounts and ignoring retired shortcuts', () => {
    type Listener = Parameters<Window['electronAPI']['onViewerZoomShortcut']>[0];
    let listener: Listener | undefined;
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => { saved.set(key, value); },
    });
    vi.stubGlobal('window', { electronAPI: { onViewerZoomShortcut: (next: Listener) => {
      listener = next;
      return () => { listener = undefined; };
    } } });
    const original: ArchiveZoomOptions = {
      active: true, accountScope: 'user:7', libraryId: 42, folderNodeId: 77, viewerKind: 'comic_archive',
    };
    const viewport = { current: null };
    let layout!: ReturnType<typeof useArchiveViewMode>;
    function Archive(options: ArchiveZoomOptions) { layout = useArchiveViewMode(viewport, options); return null; }
    let renderer!: TestRenderer.ReactTestRenderer;
    const update = (changes: Partial<ArchiveZoomOptions>) => act(() => renderer.update(<Archive {...original} {...changes} />));
    const zoom = (action: Parameters<Listener>[0]['action'], times = 1) => act(() => {
      for (let count = 0; count < times; count++) listener?.({ action });
    });
    act(() => { renderer = TestRenderer.create(<Archive {...original} />); });
    try {
      expect(layout.zoomScale).toBe(1);
      zoom('zoom-in', 7);
      expect(layout.zoomScale).toBe(1.65);
      act(() => layout.changeViewMode('compact'));
      expect(layout.zoomScale).toBe(1);
      zoom('zoom-out', 7);
      expect(layout.zoomScale).toBe(0.72);
      const compactShortcut = listener!;
      act(() => layout.changeViewMode('list'));
      expect(listener).toBeUndefined();
      act(() => compactShortcut({ action: 'reset' }));
      act(() => layout.changeViewMode('compact'));
      expect(layout.zoomScale).toBe(0.72);
      act(() => layout.changeViewMode('grid'));
      const previousScope = listener!;
      update({ folderNodeId: 78 });
      expect(layout.zoomScale).toBe(1);
      act(() => previousScope({ action: 'reset' }));
      zoom('zoom-out');
      expect(layout.zoomScale).toBe(0.85);
      update({ accountScope: 'user:8' });
      expect(layout.zoomScale).toBe(1);
      update({ libraryId: 43 });
      expect(layout.zoomScale).toBe(1);
      update({ viewerKind: 'gallery_archive' });
      expect(layout.zoomScale).toBe(1);
      update({ active: false });
      expect(listener).toBeUndefined();
      update({});
      expect(layout.zoomScale).toBe(1.65);
      const before = saved.size;
      update({ accountScope: null });
      zoom('zoom-out');
      expect(layout.zoomScale).toBe(0.85);
      expect(saved.size).toBe(before);
      act(() => renderer.unmount());
      act(() => { renderer = TestRenderer.create(<Archive {...original} />); });
      expect(layout.zoomScale).toBe(1.65);
      zoom('reset');
      expect(layout.zoomScale).toBe(1);
      act(() => layout.restoreViewMode('compact'));
      expect(layout.zoomScale).toBe(0.72);
    } finally {
      act(() => renderer.unmount());
    }
  });

  it('reanchors gallery cards after browser keyboard zoom and restores the offset on reset', () => {
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    let scale = 1;
    const card = { getBoundingClientRect: () => {
      const top = 200 * scale - viewport.scrollTop;
      return { top, bottom: top + 100 * scale, height: 100 * scale };
    } };
    const viewport = Object.assign(new EventTarget(), {
      clientTop: 0, scrollTop: 250, contains: (node: object) => node === card,
      getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: vi.fn(() => [card]),
    });
    const viewportRef = { current: viewport as unknown as HTMLElement };
    function Archive({ active }: { active: boolean }) {
      const layout = useArchiveViewMode(viewportRef, {
        active, libraryId: 42, folderNodeId: 20, accountScope: null, viewerKind: 'gallery_archive',
      });
      scale = layout.zoomScale;
      return null;
    }
    const press = (key: string, ctrlKey = true) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ctrlKey });
      act(() => { events.dispatchEvent(event); });
      return event.defaultPrevented;
    };
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Archive active />); });
    try {
      expect(press('+', false)).toBe(false);
      expect(press('+')).toBe(true);
      expect(scale).toBe(1.18);
      expect(viewport.querySelectorAll).toHaveBeenCalledWith('.gallery-album-card');
      expect(viewport.scrollTop).toBeCloseTo(295);
      expect(press('0')).toBe(true);
      expect(viewport.scrollTop).toBeCloseTo(250);
      act(() => renderer.update(<Archive active={false} />));
      expect(press('-')).toBe(false);
      expect(scale).toBe(1);
    } finally {
      act(() => renderer.unmount());
    }
  });
});
