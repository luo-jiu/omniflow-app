import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import type { ArchiveViewMode } from '../session/archive-card-session';
import { useArchiveViewMode } from './useArchiveViewMode';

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
});
