import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { WorkspaceDisplayMode } from '@/features/library-workspace/workspace-state';
import { useSidePanelMotion } from '../useSidePanelMotion';
import { useWorkspaceSidePanel } from './use-workspace-side-panel';

let tree: ReactTestRenderer;
afterEach(() => {
  act(() => tree.unmount());
  vi.unstubAllGlobals();
});

function mount() {
  const listeners = new Map<string, (event: { clientX: number }) => void>();
  const observers = new Set<() => void>();
  const frames = new Map<number, () => void>();
  let nextFrame = 0;
  const style = { cursor: 'help', userSelect: 'text' };
  const setProperty = vi.fn();
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => key === 'library-detail:side-panel-width:8' ? '480' : null, setItem,
  });
  vi.stubGlobal('window', { innerWidth: 1000 });
  vi.stubGlobal('document', {
    body: { style },
    addEventListener: (key: string, fn: (event: { clientX: number }) => void) => listeners.set(key, fn),
    removeEventListener: (key: string, fn: (event: { clientX: number }) => void) => {
      expect(listeners.get(key)).toBe(fn);
      listeners.delete(key);
    },
  });
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly update: () => void) {}
    observe() { observers.add(this.update); }
    disconnect() { observers.delete(this.update); }
  });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.set(nextFrame, fn); return nextFrame++; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));

  let panel!: ReturnType<typeof useWorkspaceSidePanel>;
  let renders = 0;
  function Probe({ libraryId, mode }: { libraryId: number; mode: WorkspaceDisplayMode }) {
    renders += 1;
    const ref = React.useRef<HTMLDivElement>(null);
    panel = useWorkspaceSidePanel(libraryId, ref);
    const { observeSidePanelWidth, syncSidePanelCollapsed, restoreSidePanelWidth, cleanupResizeListeners } = panel;
    useSidePanelMotion(ref, panel.sidePanelCollapsed, panel.sidePanelMotionSyncSignal);
    React.useLayoutEffect(() => observeSidePanelWidth(mode), [observeSidePanelWidth, mode]);
    React.useEffect(syncSidePanelCollapsed, [syncSidePanelCollapsed]);
    React.useEffect(restoreSidePanelWidth, [restoreSidePanelWidth]);
    React.useEffect(() => cleanupResizeListeners, [cleanupResizeListeners]);
    return <div ref={panel.detailWrapperRef}><aside ref={ref} /></div>;
  }
  const view = (id: number, mode: WorkspaceDisplayMode) => <Probe key={id} libraryId={id} mode={mode} />;
  act(() => {
    tree = create(view(7, 'file-viewer'), {
      createNodeMock: node => ({
        getBoundingClientRect: () => ({ width: node.type === 'div' ? 900 : 250 }), style: { setProperty },
      }),
    });
  });
  return {
    frames, style, setItem, setProperty, listeners, observers,
    get panel() { return panel; },
    get renders() { return renders; },
    start: () => act(() => panel.handleResizeMouseDown({ clientX: 20, preventDefault() {} } as React.MouseEvent)),
    move: (clientX: number) => listeners.get('mousemove')!({ clientX }),
    update: (id: number, mode: WorkspaceDisplayMode) => act(() => tree.update(view(id, mode))),
  };
}

it('batches drag previews and flushes the last width before releasing the document', () => {
  const view = mount();
  view.start();
  const renders = view.renders;
  act(() => { for (let index = 1; index <= 120; index += 1) view.move(index + 20.6); });
  expect(view.renders).toBe(renders);
  expect(view.frames.size).toBe(1);
  expect(view.setItem).not.toHaveBeenCalled();
  const frame = view.frames.get(0)!;
  view.frames.delete(0);
  act(frame);
  expect(view.setProperty).toHaveBeenLastCalledWith('--side-panel-visual-width', '370px');
  act(() => { view.move(1200); view.listeners.get('mouseup')!({ clientX: 1200 }); });
  expect(view.setProperty).toHaveBeenLastCalledWith('--side-panel-visual-width', '800px');
  expect(view.setItem).toHaveBeenLastCalledWith('library-detail:side-panel-width:7', '800');
  expect(view.panel.sidePanelWidth).toBe(800);
  expect([view.frames.size, view.listeners.size]).toEqual([0, 0]);
  expect(view.style).toEqual({ cursor: 'help', userSelect: 'text' });
});

it('restores the pre-wide intent and cancels a pending preview when the library remounts', () => {
  const view = mount();
  const wide = view.panel.setVideoWideMode;
  act(() => { wide(true); wide(true); view.panel.revealSidePanel(); });
  expect(view.panel.sidePanelCollapsed).toBe(true);
  act(() => wide(false));
  expect(view.panel.sidePanelVisualWidth).toBe(250);
  act(view.panel.toggleSidePanelCollapsed);
  act(() => { wide(true); wide(false); });
  expect(view.panel.sidePanelCollapsed).toBe(true);
  act(view.panel.expandSidePanelForAgent);
  view.update(7, 'search-home');
  expect(view.panel.sidePanelVisualWidth).toBe(0);
  expect(view.panel.sidePanelWidth).toBe(250);
  view.update(7, 'browser');
  expect(view.panel.sidePanelVisualWidth).toBe(250);
  expect(view.panel.setVideoWideMode).toBe(wide);
  view.start();
  act(() => view.move(120));
  const staleFrame = view.frames.get(0)!;
  view.update(8, 'file-viewer');
  expect([view.frames.size, view.listeners.size, view.observers.size]).toEqual([0, 0, 1]);
  view.setProperty.mockClear();
  act(staleFrame);
  expect(view.setProperty).not.toHaveBeenCalled();
  expect(view.panel.sidePanelVisualWidth).toBe(480);
  expect(view.setItem).not.toHaveBeenCalled();
});
