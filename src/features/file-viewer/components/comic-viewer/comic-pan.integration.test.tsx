import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Modal, Slider } from '@douyinfe/semi-ui';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import { batchGetFileLinks, getChildrenByNodeId } from '@/features/file-explorer/services/file.api';
import * as activity from '@/features/personal-activity';
import ComicViewer from './index';
import ComicReaderDock from './ComicReaderDock';
import type { ComicViewerSessionSnapshot } from './comic-viewer-session';

const localReader = vi.hoisted(() => ({ capture: (): ComicViewerSessionSnapshot | null => null }));
const session = vi.hoisted(() => ({ capture: vi.fn(), markInteracted: vi.fn(), notifyRetentionChanged: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') }));
const locateNodeInDirectoryTree = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => download }));
vi.mock('@/features/file-viewer/session', () => ({
  useViewerSession: ({ adapter }: { adapter: typeof localReader }) => {
    localReader.capture = adapter.capture;
    return session;
  },
  acknowledgeLatestPendingValue: vi.fn(),
}));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getChildrenByNodeId: vi.fn(async () => [1, 2, 3].map(id => ({ id, name: `${id}.png`, ext: 'png', type: 'file' }))),
  fetchNodeDetailById: async () => ({}),
  batchGetFileLinks: vi.fn(async () => new Map([1, 2].map(id => [id, `https://fixture.invalid/${id}.png`]))),
  updateNodeConfig: vi.fn(async () => undefined),
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => visible ? children : null,
  Popover: ({ content }: { content: React.ReactNode }) => content,
  Slider: () => null,
  Spin: () => null,
}));
vi.mock('@/components/ui/context-menu', () => ({ default: () => null }));
vi.mock('./ComicReaderDock', () => ({ default: () => null }));
vi.mock('../ViewerOptionsButton', () => ({ default: () => null }));

const openLabels = vi.fn();
const togglePreset = vi.fn();
const workspace = { fileLabelPicker: { libraryId: 42, open: openLabels, togglePreset } };
function reader(active = true, locale: AppLocale = 'zh-CN', folderNodeId = 12) {
  return (
    <LibraryWorkspaceControlsContext.Provider value={workspace}>
      <I18nProvider locale={locale}>
        <ComicViewer active={active} accountScope="test" contentRevision={null} folderNodeId={folderNodeId} fileName="漫画目录" fileUrl="comic://test" libraryId={42} tabId="test" />
      </I18nProvider>
    </LibraryWorkspaceControlsContext.Provider>
  );
}
let renderer: TestRenderer.ReactTestRenderer;
const listeners = new Map<string, Set<(event: unknown) => void>>();
const key = (type: string, code: string) => act(() => {
  for (const listener of listeners.get(type) ?? []) listener({ code, key: code === 'Space' ? ' ' : code, preventDefault: vi.fn(), stopPropagation: vi.fn(), target: null });
});
const stage = () => renderer.root.findAllByType('div').find(node => String(node.props.className).startsWith('flip-stage'))!;
const drag = () => {
  act(() => stage().props.onMouseDown({ button: 0, clientX: 100, clientY: 100, preventDefault: vi.fn(), currentTarget: { focus: vi.fn() } }));
  act(() => stage().props.onMouseMove({ buttons: 1, clientX: 140, clientY: 130 }));
};
const transform = () => stage().findAllByType('div').find(node => String(node.props.className).startsWith('flip-canvas'))!.props.style.transform as string;

const wheelListeners = new Set<(event: Partial<WheelEvent>) => void>();
const fixtureStage = {
  clientWidth: 800, clientHeight: 600,
  querySelectorAll: () => [],
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  addEventListener: (_type: string, listener: (event: Partial<WheelEvent>) => void) => wheelListeners.add(listener),
  removeEventListener: (_type: string, listener: (event: Partial<WheelEvent>) => void) => wheelListeners.delete(listener),
};

function wheel(input: Partial<WheelEvent>) {
  const event = {
    clientX: 600, clientY: 200, deltaX: 0, deltaY: 0, deltaMode: 0, timeStamp: 1,
    preventDefault: vi.fn(), stopPropagation: vi.fn(), ...input,
  };
  act(() => { for (const listener of wheelListeners) listener(event); });
  return event;
}

class FixtureElement {
  nodeType = 1;
  tagName = 'DIV';
  dataset: { comicPageNodeId?: string };

  constructor(node?: TestRenderer.ReactTestInstance) {
    const id = node?.props['data-comic-page-node-id'];
    this.dataset = id == null ? {} : { comicPageNodeId: String(id) };
  }

  closest(selector: string) {
    return selector === '[data-comic-page-node-id]' && this.dataset.comicPageNodeId ? this : null;
  }
}

class FixturePageImage extends FixtureElement {
  tagName = 'IMG';
  clientWidth = 200;
  clientHeight = 200;
  naturalWidth = 100;
  naturalHeight = 200;

  getBoundingClientRect() { return { left: 0, top: 0, width: 200, height: 200 }; }
}

function rightClick(viewport: TestRenderer.ReactTestInstance, target: FixtureElement, clientX = 100, clientY = 100) {
  act(() => viewport.props.onContextMenu({
    clientX,
    clientY,
    currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  }));
  return renderer.root.findByType(ContextMenu).props.items as ContextMenuItem[];
}

function clickMenuItem(items: ContextMenuItem[], key: string) {
  const item = items.find(candidate => candidate.key === key);
  if (!item || !('onClick' in item) || !item.onClick) throw new Error(`Missing menu item ${key}`);
  act(() => { item.onClick?.(); });
}

function menuLabel(items: ContextMenuItem[], key: string) {
  const item = items.find(candidate => candidate.key === key);
  return item && 'label' in item ? item.label : undefined;
}

beforeEach(async () => {
  listeners.clear();
  wheelListeners.clear();
  locateNodeInDirectoryTree.mockClear();
  download.mockClear();
  openLabels.mockClear();
  togglePreset.mockClear();
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('Element', FixtureElement);
  vi.stubGlobal('HTMLImageElement', FixturePageImage);
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('Image', class { src = ''; decoding = ''; });
  vi.stubGlobal('window', {
    addEventListener: (type: string, handler: (event: unknown) => void) => { const bucket = listeners.get(type) ?? new Set(); bucket.add(handler); listeners.set(type, bucket); },
    removeEventListener: (type: string, handler: (event: unknown) => void) => listeners.get(type)?.delete(handler),
    requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(), setTimeout: () => 1, clearTimeout: vi.fn(),
  });
  await act(async () => { renderer = TestRenderer.create(reader(), {
      createNodeMock: node => String(node.props.className).startsWith('flip-stage') ? fixtureStage : null,
    }); });
  act(() => renderer.root.findByType(ComicReaderDock).props.onLayoutChange('flip'));
});
afterEach(() => { act(() => renderer?.unmount()); vi.unstubAllGlobals(); });

it('captures the physical position under overlapping tabs, including the initial inset and page gaps', async () => {
  act(() => renderer.unmount());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const viewport = Object.assign(new EventTarget(), {
    clientWidth: 800, clientHeight: 600, scrollHeight: 3100, scrollTop: 0,
    getBoundingClientRect: () => ({ left: 0, right: 800, top: 40, bottom: 640 }),
  });
  await act(async () => {
    renderer = TestRenderer.create(reader(), {
      createNodeMock: node => {
        if (node.props.className === 'pages-scroll') return viewport;
        if (node.props.className !== 'page-shell') return null;
        const offsetTop = 7 + (node.props['data-comic-page-node-id'] - 1) * 1010;
        return {
          offsetTop, offsetHeight: 1000, querySelector: () => null,
          getBoundingClientRect: () => {
            const top = 40 + 37 + offsetTop - viewport.scrollTop;
            return { top, bottom: top + 1000 };
          },
        };
      },
    });
  });
  expect(localReader.capture()).toMatchObject({ anchorPageId: 1, anchorOffsetRatio: 0, anchorGapPx: -44 });
  viewport.scrollTop = 1047.5;
  expect(localReader.capture()).toMatchObject({ anchorPageId: 1, anchorOffsetRatio: 1, anchorGapPx: 3.5 });
  viewport.scrollTop = 1547.5;
  expect(localReader.capture()).toMatchObject({ anchorPageId: 2, anchorOffsetRatio: 0.4935, anchorGapPx: 0 });
});

it('retains page widths while the workspace hides a comic, then accepts a real resize', async () => {
  act(() => renderer.unmount());
  let resize!: (width: number) => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
      resize = width => callback([{ contentRect: { width } }]);
    }
    observe() {}
    disconnect() {}
  });
  const viewport = Object.assign(new EventTarget(), {
    clientWidth: 800, clientHeight: 600, scrollHeight: 3000, scrollTop: 1100,
    getBoundingClientRect: () => ({ left: 0, right: 800, top: 0, bottom: 600 }),
  });
  await act(async () => {
    renderer = TestRenderer.create(reader(), {
      createNodeMock: node => node.props.className === 'pages-scroll' ? viewport : null,
    });
  });
  const pageWidth = () => renderer.root.findAllByProps({ className: 'page-shell' })[0].props.style.width;
  const original = pageWidth();
  act(() => renderer.update(reader(false)));
  viewport.clientWidth = 0;
  act(() => resize(0));
  expect(pageWidth()).toBe(original);
  act(() => renderer.update(reader()));
  expect(pageWidth()).toBe(original);
  viewport.clientWidth = 650;
  act(() => resize(viewport.clientWidth));
  expect(pageWidth()).not.toBe(original);
});

it.each(['rail', 'scrolling', 'wheel', 'bottom', 'spread', 'unloaded', 'fits'])('records only the painted comic destination (%s)', async motion => {
  act(() => renderer.unmount());
  vi.useFakeTimers();
  const prepare = vi.spyOn(activity, 'prepareReadingActivity').mockResolvedValue('ready');
  const report = vi.spyOn(activity, 'reportActivity').mockResolvedValue(undefined);
  try {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    Object.assign(window, { setTimeout, clearTimeout, requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16) });
    const columns = motion === 'spread' ? 2 : 1;
    const short = ['bottom', 'spread', 'unloaded', 'fits'].includes(motion);
    const height = motion === 'fits' ? 150 : short ? 400 : 1000;
    const ids = short ? [1, 2, 3, 4] : [1, 2, 3];
    vi.mocked(getChildrenByNodeId).mockResolvedValueOnce(ids.map(id => ({ id, name: `${id}.png`, ext: 'png', type: 'file' })));
    vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map(ids.map(id => [id, `https://fixture.invalid/${id}.png`])));
    const bounds = { left: 0, right: 800, top: 0, bottom: 600 };
    const viewport = Object.assign(new EventTarget(), {
      ownerDocument: Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => true, defaultView: window }),
      isConnected: true, clientWidth: 800, clientHeight: 600, scrollHeight: ids.length * height / columns, scrollTop: 0,
      getBoundingClientRect: () => bounds,
    });
    await act(async () => {
      renderer = TestRenderer.create(reader(), {
        createNodeMock: node => {
          if (node.props.className === 'pages-scroll') return viewport;
          if (node.props.className !== 'page-shell') return null;
          const id = node.props['data-comic-page-node-id'];
          const offsetTop = Math.floor((id - 1) / columns) * height;
          return {
            offsetTop, offsetHeight: height,
            querySelector: () => ({
              complete: motion !== 'unloaded' || id !== 4, naturalWidth: 800, isConnected: true,
              getBoundingClientRect: () => ({ ...bounds, top: offsetTop - viewport.scrollTop, bottom: offsetTop + height - viewport.scrollTop }),
            }),
          };
        },
      });
    });
    const dock = () => renderer.root.findByType(ComicReaderDock).props;
    if (columns === 2) act(() => dock().onColumnsChange(2));
    if (motion === 'wheel' || short) {
      act(() => {
        if (motion !== 'fits') viewport.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 100, deltaX: 0 }));
        viewport.scrollTop = short ? Math.max(0, viewport.scrollHeight - viewport.clientHeight - 1) : 1200;
        viewport.dispatchEvent(new Event('scroll'));
        renderer.root.findByProps({ className: 'pages-scroll' }).props.onScroll();
      });
      await act(async () => { vi.advanceTimersByTime(16); });
    } else {
      act(() => dock().onProgressChange(0.5));
      for (let i = 0; i < 4; i++) await act(async () => { vi.advanceTimersByTime(80); });
    }
    const expected = motion === 'fits' ? 1 : motion === 'bottom' ? 4 : short ? 3 : 2;
    expect(dock().page).toBe(expected);
    if (motion === 'bottom') {
      act(() => { viewport.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 50, deltaX: 0 })); });
    }
    const passive = motion === 'scrolling' || motion === 'fits';
    if (motion === 'scrolling') {
      for (let i = 0; i < 10; i++) {
        act(() => { vi.advanceTimersByTime(180); });
        viewport.scrollTop += 10;
        act(() => { viewport.dispatchEvent(new Event('scroll')); });
      }
    }
    act(() => { vi.advanceTimersByTime(passive ? (motion === 'fits' ? 1900 : 190) : 299); });
    expect(report).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(passive ? 110 : 1); });
    const offsetRatio = motion === 'unloaded' ? 0.4975 : motion === 'scrolling' ? 0.3 : short ? 0 : 0.2;
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      workId: 12, itemId: expected, anchor: { kind: 'comic', page: expected, totalPages: ids.length, offsetRatio },
      ...(passive ? { dwellMs: 2000 } : { dwellMs: 300, navigated: true }),
    }));
    act(() => { vi.advanceTimersByTime(2000); });
    expect(report).toHaveBeenCalledOnce();
  } finally {
    prepare.mockRestore();
    report.mockRestore();
    vi.useRealTimers();
  }
});

it.each(['reordered', 'first-page', 'legacy', 'delayed-image', 'manual-scroll', 'expired', 'completed'])(
  'reopens a comic at the verified page without rewriting progress (%s)', async scenario => {
    act(() => renderer.unmount());
    vi.useFakeTimers();
    const summary: activity.ActivitySummary = { workId: 12, version: 'v', clearVersion: 0 };
    if (scenario === 'completed') summary.completed = true;
    else {
      summary.itemId = scenario === 'first-page' ? 1 : scenario === 'expired' ? 99 : 2;
      summary.anchor = { kind: 'comic', page: 3, totalPages: 3, offsetRatio: scenario === 'legacy' ? undefined : 0.375 };
    }
    const load = vi.spyOn(activity, 'loadActivitySummary').mockResolvedValue(summary);
    const prepare = vi.spyOn(activity, 'prepareReadingActivity').mockResolvedValue('ready');
    const report = vi.spyOn(activity, 'reportActivity').mockResolvedValue(undefined);
    try {
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      Object.assign(window, { setTimeout, clearTimeout, requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16) });
      const bounds = { left: 0, right: 800, top: 50, bottom: 650 };
      const viewport = Object.assign(new EventTarget(), {
        ownerDocument: Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => true, defaultView: window }),
        isConnected: true, clientWidth: 800, clientHeight: 600, scrollHeight: 3600, scrollTop: 0,
        getBoundingClientRect: () => bounds,
      });
      let painted = scenario !== 'delayed-image';
      await act(async () => {
        renderer = TestRenderer.create(reader(), {
          createNodeMock: node => {
            if (node.props.className === 'pages-scroll') return viewport;
            if (node.props.className !== 'page-shell') return null;
            const id = node.props['data-comic-page-node-id'];
            const offsetTop = (id - 1) * 1200;
            return {
              offsetTop, offsetHeight: 1200,
              querySelector: () => ({
                complete: painted, naturalWidth: painted ? 800 : 0, isConnected: true,
                getBoundingClientRect: () => ({ ...bounds, top: 50 + offsetTop - viewport.scrollTop,
                  bottom: 1250 + offsetTop - viewport.scrollTop }),
              }),
            };
          },
        });
      });
      expect(load).toHaveBeenCalledWith(42, 12, undefined, true);
      if (!painted) {
        for (let i = 0; i < 8; i++) await act(async () => { vi.advanceTimersByTime(80); });
        viewport.scrollTop = 0;
        painted = true;
        act(() => renderer.root.findAllByType('img').find(node => node.props.alt === '2.png')!.props.onLoad());
      }
      if (scenario === 'manual-scroll') {
        act(() => {
          viewport.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: -100 }));
          viewport.scrollTop = 360;
          viewport.dispatchEvent(new Event('scroll'));
          renderer.root.findByProps({ className: 'pages-scroll' }).props.onScroll();
        });
        await act(async () => { vi.advanceTimersByTime(16); });
      }
      for (let i = 0; i < 6; i++) await act(async () => { vi.advanceTimersByTime(80); });
      const expected = scenario === 'manual-scroll' ? 360 : scenario === 'completed' || scenario === 'expired'
        ? 0 : scenario === 'first-page' ? 450 : scenario === 'legacy' ? 1200 : 1650;
      expect(viewport.scrollTop).toBe(expected);
      expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(expected < 1200 ? 1 : 2);
      act(() => { vi.advanceTimersByTime(3000); });
      if (scenario === 'manual-scroll') expect(report).toHaveBeenCalledWith(expect.objectContaining({ itemId: 1 }));
      else expect(report).not.toHaveBeenCalled();
    } finally {
      load.mockRestore();
      report.mockRestore();
      prepare.mockRestore();
      vi.useRealTimers();
    }
  },
);

it('does not pan or turn a page after an ordinary drag, but still turns on a simple click', () => {
  drag();
  expect(transform()).toContain('translate(0px, 0px)');
  act(() => stage().props.onMouseUp());
  const click = (clientX: number) => ({ button: 0, clientX, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 300 }) } });
  act(() => stage().props.onClick(click(150)));
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(1);
  act(() => stage().props.onClick(click(150)));
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(2);
  act(() => stage().props.onClick(click(10)));
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(1);
  act(() => stage().props.onClick(click(290)));
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(2);
  act(() => stage().props.onClick(click(290)));
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(3);
});

it('requires held Space for single-page panning and stops on release or window blur', () => {
  key('keydown', 'Space');
  drag();
  expect(transform()).toContain('translate(40px, 30px)');
  key('keyup', 'Space');
  act(() => stage().props.onMouseMove({ buttons: 1, clientX: 180, clientY: 180 }));
  expect(transform()).toContain('translate(40px, 30px)');
  key('keydown', 'Space');
  key('blur', '');
  expect(stage().props.className).not.toContain('can-pan');
});

it('clears single-page offset on entering double-page and forbids panning even with Space', () => {
  key('keydown', 'Space'); drag();
  expect(transform()).toContain('translate(40px, 30px)');
  act(() => renderer.root.findByType(ComicReaderDock).props.onColumnsChange(2));
  expect(transform()).toContain('translate(0px, 0px)');
  key('keydown', 'Space'); drag();
  expect(transform()).toContain('translate(0px, 0px)');
  expect(stage().props.className).not.toContain('can-pan');
});

it.each([1, 2])('zooms a %i-page spread around the pointer, pans, and resets without changing page', columns => {
  if (columns === 2) act(() => renderer.root.findByType(ComicReaderDock).props.onColumnsChange(2));
  const dock = () => renderer.root.findByType(ComicReaderDock).props;
  expect(dock().onResetView).toBeUndefined();
  expect(wheel({ ctrlKey: true, deltaY: -10 }).preventDefault).toHaveBeenCalledOnce();
  const scale = Math.exp(0.1);
  const pose = () => transform().match(/-?[\d.]+/g)!.map(Number);
  expect(pose()[0]).toBeCloseTo(200 * (1 - scale));
  expect(pose()[1]).toBeCloseTo(-100 * (1 - scale));
  expect(pose()[2]).toBeCloseTo(scale);
  wheel({ deltaX: 4, deltaY: 3 });
  expect(pose()[0]).toBeCloseTo(200 * (1 - scale) - 4);
  expect(pose()[1]).toBeCloseTo(-100 * (1 - scale) - 3);
  act(() => dock().onResetView());
  expect(transform()).toBe('translate(0px, 0px) scale(1)');
  expect(dock().page).toBe(1);
  expect(dock().onResetView).toBeUndefined();
});

it('turns only one spread per horizontal swipe and ignores vertical scrolling at fit', () => {
  const page = () => renderer.root.findByType(ComicReaderDock).props.page;
  wheel({ deltaX: 40, deltaY: 60 });
  wheel({ deltaX: 40, timeStamp: 20 });
  expect(page()).toBe(1);
  wheel({ deltaX: 30, timeStamp: 40 });
  expect(page()).toBe(2);
  wheel({ deltaX: 90, timeStamp: 60 });
  expect(page()).toBe(2);
  wheel({ deltaX: 70, timeStamp: 400 });
  expect(page()).toBe(3);
});

it('downloads and locates each right-clicked scroll page including an image error placeholder', () => {
  act(() => renderer.root.findByType(ComicReaderDock).props.onLayoutChange('scroll'));
  act(() => renderer.root.findByType(ComicReaderDock).props.onColumnsChange(2));
  const scroll = renderer.root.findByProps({ className: 'pages-scroll' });
  const pages = scroll.findAllByType('article');
  expect(pages[2].findByProps({ className: 'page-skeleton' }).props['aria-busy']).toBe(false);

  clickMenuItem(rightClick(scroll, new FixtureElement(pages[1])), 'locate-in-tree');
  clickMenuItem(rightClick(scroll, new FixtureElement(pages[1])), 'download');
  clickMenuItem(rightClick(scroll, new FixtureElement(pages[2])), 'download');
  expect(download.mock.calls).toEqual([
    [{ id: 2, type: 'file', name: '2.png' }],
    [{ id: 3, type: 'file', name: '3.png' }],
  ]);
  const errorPageMenu = rightClick(scroll, new FixtureElement(pages[2]));
  clickMenuItem(errorPageMenu, 'locate-in-tree');
  clickMenuItem(rightClick(scroll, new FixtureElement(pages[2])), 'file-labels');
  expect(openLabels).toHaveBeenLastCalledWith(3, '3.png');
  expect(locateNodeInDirectoryTree.mock.calls).toEqual([
    [{ libraryId: 42, nodeId: 2 }],
    [{ libraryId: 42, nodeId: 3 }],
  ]);

  const backgroundMenu = rightClick(scroll, new FixtureElement());
  expect(backgroundMenu.map(item => item.key)).toEqual(['reset-view', 'viewer-settings']);
});

it('targets only the clicked flip page and omits file actions for letterboxes or the empty half', () => {
  const firstImage = () => stage().findAllByType('img')[0];
  const singleMenu = rightClick(stage(), new FixturePageImage(firstImage()));
  expect(singleMenu.map(item => item.key)).toEqual([
    'reset-view', 'rotate-ccw-90', 'viewer-settings', 'divider-file-actions', 'locate-in-tree', 'download',
    'divider-file-labels', 'quick-file-label-colors', 'file-labels',
  ]);
  expect(singleMenu.slice(0, 3)).toMatchObject([
    { icon: { props: { name: 'reset-view' } } }, { icon: { props: { name: 'rotate-left' } } }, { icon: { props: { name: 'settings' } } },
  ]);
  clickMenuItem(singleMenu, 'locate-in-tree');
  expect(locateNodeInDirectoryTree).toHaveBeenLastCalledWith({ libraryId: 42, nodeId: 1 });
  const letterboxMenu = rightClick(stage(), new FixturePageImage(firstImage()), 20);
  expect(letterboxMenu.map(item => item.key)).not.toContain('download');
  expect(letterboxMenu.map(item => item.key)).not.toContain('locate-in-tree');
  expect(letterboxMenu.map(item => item.key)).not.toContain('file-labels');

  clickMenuItem(letterboxMenu, 'rotate-ccw-90');
  expect(rightClick(stage(), new FixturePageImage(firstImage()), 20).some(item => item.key === 'locate-in-tree')).toBe(true);
  expect(rightClick(stage(), new FixturePageImage(firstImage()), 100, 20).some(item => item.key === 'locate-in-tree')).toBe(false);

  act(() => renderer.root.findByType(ComicReaderDock).props.onColumnsChange(2));
  const [left, right] = stage().findAllByType('img');
  for (const image of [left, right]) {
    const target = new FixturePageImage(image);
    clickMenuItem(rightClick(stage(), target), 'download');
    clickMenuItem(rightClick(stage(), target), 'locate-in-tree');
    const menu = rightClick(stage(), target);
    const paletteIndex = menu.findIndex(item => item.type === 'file-label-palette');
    const palette = menu[paletteIndex];
    expect(menu[paletteIndex + 1]?.key).toBe('file-labels');
    if (palette?.type !== 'file-label-palette') throw new Error('Missing file label palette');
    act(() => { void palette.onSelect('blue'); });
    clickMenuItem(rightClick(stage(), target), 'file-labels');
  }
  expect(togglePreset.mock.calls).toEqual([[1, 'blue'], [2, 'blue']]);
  expect(download.mock.calls).toEqual([
    [{ id: 1, type: 'file', name: '1.png' }],
    [{ id: 2, type: 'file', name: '2.png' }],
  ]);
  expect(openLabels.mock.calls).toEqual([[1, '1.png'], [2, '2.png']]);
  expect(locateNodeInDirectoryTree.mock.calls.slice(-2)).toEqual([
    [{ libraryId: 42, nodeId: 1 }],
    [{ libraryId: 42, nodeId: 2 }],
  ]);
  expect(renderer.root.findByType(ComicReaderDock).props.page).toBe(1);

  key('keydown', 'ArrowRight');
  expect(renderer.root.findAllByType(ContextMenu)).toHaveLength(0);
  const skeleton = stage().findByProps({ className: 'flip-image-skeleton' });
  clickMenuItem(rightClick(stage(), new FixtureElement(skeleton)), 'locate-in-tree');
  expect(locateNodeInDirectoryTree).toHaveBeenLastCalledWith({ libraryId: 42, nodeId: 3 });
  const emptyHalf = stage().findByProps({ className: 'flip-image-empty' });
  const emptyMenu = rightClick(stage(), new FixtureElement(emptyHalf));
  expect(emptyMenu.map(item => item.key)).not.toContain('download');
  expect(emptyMenu.map(item => item.key)).not.toContain('locate-in-tree');
  expect(emptyMenu.map(item => item.key)).not.toContain('file-labels');
});

it('dismisses the page menu when the comic tab becomes inactive or switches layout', () => {
  rightClick(stage(), new FixturePageImage(stage().findByType('img')));
  act(() => renderer.update(reader(false)));
  expect(renderer.root.findAllByType(ContextMenu)).toHaveLength(0);
  act(() => renderer.update(reader(true)));
  rightClick(stage(), new FixturePageImage(stage().findByType('img')));
  act(() => renderer.root.findByType(ComicReaderDock).props.onLayoutChange('scroll'));
  expect(renderer.root.findAllByType(ContextMenu)).toHaveLength(0);
  expect(openLabels).not.toHaveBeenCalled();
});

it('reopens reader actions in the current language and keeps the selected page and spacing', () => {
  const target = () => new FixturePageImage(stage().findByType('img'));
  const chineseMenu = rightClick(stage(), target());
  expect(menuLabel(chineseMenu, 'viewer-settings')).toBe('设置');
  expect(menuLabel(chineseMenu, 'download')).toBe('下载');
  expect(menuLabel(chineseMenu, 'locate-in-tree')).toBe('在目录树中定位');
  act(() => renderer.update(reader(true, 'en-US')));
  const englishMenu = rightClick(stage(), target());
  expect(englishMenu.map(item => item.key)).toEqual(chineseMenu.map(item => item.key));
  expect(menuLabel(englishMenu, 'reset-view')).toBe('Reset view');
  expect(menuLabel(englishMenu, 'download')).toBe('Download');
  expect(menuLabel(englishMenu, 'rotate-ccw-90')).toBe('Rotate 90° counterclockwise');
  expect(menuLabel(englishMenu, 'locate-in-tree')).toBe('Show in file tree');
  expect(menuLabel(englishMenu, 'viewer-settings')).toBe('Settings');
  clickMenuItem(englishMenu, 'locate-in-tree');
  expect(locateNodeInDirectoryTree).toHaveBeenCalledWith({ libraryId: 42, nodeId: 1 });
  clickMenuItem(rightClick(stage(), target()), 'file-labels');
  expect(openLabels).toHaveBeenCalledWith(1, '1.png');
  clickMenuItem(rightClick(stage(), target()), 'viewer-settings');
  const modal = renderer.root.findByType(Modal);
  const slider = renderer.root.findByType(Slider);
  expect(modal.props.title).toBe('View settings');
  expect(slider.props['aria-label']).toBe('Page spacing');
  act(() => slider.props.onChange(1));
  expect(slider.props['aria-valuetext']).toBe('1 pixel');

  act(() => renderer.update(reader()));
  expect(modal.props.title).toBe('视图设置');
  expect(slider.props.value).toBe(1);
  expect(slider.props['aria-label']).toBe('页面间隔');
  expect(slider.props['aria-valuetext']).toBe('1 像素');
  const dock = renderer.root.findByType(ComicReaderDock);
  expect(dock.props.title).toBe('漫画目录');
  expect(dock.props.page).toBe(1);
  act(() => modal.props.onCancel());
  expect(menuLabel(rightClick(stage(), target()), 'viewer-settings')).toBe('设置');
});

async function loadBook(folderNodeId: number, ids: number[]) {
  vi.mocked(getChildrenByNodeId).mockResolvedValueOnce(ids.map(id => ({ id, name: `${id}.png`, ext: 'png', type: 'file' })));
  await act(async () => renderer.update(reader(true, 'zh-CN', folderNodeId)));
}

it.each([64, 65])('keeps the first prefix and batches %i additional idle pages in order', async count => {
  const ids = Array.from({ length: 60 + count }, (_, index) => 200 - index);
  const links = vi.mocked(batchGetFileLinks).mockClear();
  await loadBook(13, ids);
  expect(links.mock.calls.map(([request]) => request.nodeIds)).toEqual([ids.slice(0, 48), ids.slice(48, 60)]);
  links.mockClear();
  await act(async () => { renderer.root.findByType(ComicReaderDock).props.onProgressChange(1); });
  const batches = [ids.slice(60, 124), ids.slice(124)].filter(batch => batch.length);
  expect(links.mock.calls.map(([request]) => request)).toEqual(batches.map(nodeIds => ({ libraryId: 42, nodeIds, expiry: 240 })));
});

it('prefetches the same ID again when its other position enters the prefix', async () => {
  await loadBook(13, [...Array.from({ length: 60 }, (_, index) => index + 1), 1]);
  const links = vi.mocked(batchGetFileLinks).mockClear();
  await act(async () => { renderer.root.findByType(ComicReaderDock).props.onLayoutChange('flip'); });
  expect(links).toHaveBeenCalledOnce();
  expect(links).toHaveBeenCalledWith({ libraryId: 42, nodeIds: [1], expiry: 240 });
});

it('ignores late links from the previous book even for matching IDs and positions', async () => {
  let finish!: (links: Map<number, string>) => void;
  const pending = new Promise<Map<number, string>>(resolve => { finish = resolve; });
  const links = vi.mocked(batchGetFileLinks).mockClear().mockReturnValueOnce(pending);
  await loadBook(13, [1, 3]);
  await loadBook(14, [1, 3]);
  await act(async () => finish(new Map([[1, 'stale'], [3, 'stale']])));
  const pages = renderer.root.findAllByType('article');
  expect(pages[0].findByType('img').props.src).toBe('https://fixture.invalid/1.png');
  expect(pages[1].findByProps({ className: 'page-skeleton' }).props['aria-busy']).toBe(false);
  expect(links).toHaveBeenCalledTimes(2);
});
