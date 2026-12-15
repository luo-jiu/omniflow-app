import { getEventListeners } from 'node:events';
import type { ReactNode } from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { I18nProvider } from '@/shared/i18n/react';
import FileTabsBar, { type FileTabsBarExtraTab } from './FileTabsBar';
import type { ViewerMounts } from './WorkspaceTabHint';

const portal = vi.hoisted(() => vi.fn<(child: ReactNode, owner: unknown) => ReactNode>(child => child));
vi.mock('react-dom', async importOriginal => ({ ...await importOriginal<typeof import('react-dom')>(), createPortal: portal }));

const file: FileViewerTab = {
  id: 'node:7', libraryId: 2, nodeId: 7, fileName: '我的草稿.md', fileUrl: 'file', fileType: 'text',
  tabTypeLabel: 'MD', loading: false, contentRevision: null,
};
const settings: FileTabsBarExtraTab = {
  id: 'system:settings', title: 'Settings', active: true, onActivate: vi.fn(), onClose: vi.fn(),
};
const split: FileTabsBarExtraTab = {
  ...settings, id: 'split', title: '左页 | 右页', active: false,
  splitMembers: [
    { title: '左页', closeLabel: 'Close left', onClose: vi.fn() },
    { title: '右页', closeLabel: 'Close right', onClose: vi.fn() },
  ],
};

const read = vi.fn<() => Promise<number | null>>();
const activate = vi.fn();
const ownerDocument = { body: {}, documentElement: { clientWidth: 880 }, defaultView: new EventTarget() };
const anchor = (left: number) => ({ ownerDocument, getBoundingClientRect: () => ({ left, right: left + 100, bottom: 60 }) });
const anchors = { [file.id]: anchor(16), [settings.id]: anchor(760), [split.id]: anchor(290) };
let view: ReactTestRenderer;

function rail(locale: 'zh-CN' | 'en-US', tabs: FileViewerTab[] = [file], viewerMounts?: ViewerMounts) {
  return <I18nProvider locale={locale}>
    <FileTabsBar tabs={tabs} extraTabs={[settings, split]} activeTabId={null} viewerMounts={viewerMounts}
      onActivate={activate} onClose={vi.fn()} onReorder={vi.fn()} />
  </I18nProvider>;
}

// Keep a monotonic clock for the module-level renderer cache, expiring it between tests.
beforeAll(() => { vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] }); });
beforeEach(() => {
  vi.advanceTimersByTime(2_001);
  read.mockReset().mockResolvedValue(128.5 * 1024 ** 2);
  activate.mockClear();
  portal.mockClear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout,
    requestAnimationFrame: vi.fn(), cancelAnimationFrame: vi.fn(),
    electronWorkspaceTabWindows: { getRendererPrivateBytes: read } }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const viewport = Object.assign(new EventTarget(), { ownerDocument, scrollWidth: 880, clientWidth: 880, scrollLeft: 0 });
  act(() => {
    view = create(rail('zh-CN'), { createNodeMock: ({ props }) => props.onPointerDownCapture ? viewport : null });
  });
});
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
  expect(getEventListeners(ownerDocument.defaultView, 'wheel')).toHaveLength(0);
});
afterAll(() => { vi.useRealTimers(); });

const tab = (id: string) => view.root.find(node => node.type === 'div' && node.props['data-file-tab-id'] === id);
const strip = () => view.root.find(node => node.type === 'div' && node.props.onPointerDownCapture);
const hint = () => view.root.findAll(node => node.type === 'div' && node.props.role === 'tooltip')[0];
const text = (node: ReactTestInstance): string => node.children.map(child => typeof child === 'string' ? child : '\n' + text(child)).join('');
const tick = async (ms = 400) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
const pointer = (id: string, close = false) => ({
  currentTarget: anchors[id], target: { closest: (selector: string) => close && selector === '[data-tab-close]' },
  movementX: 1, movementY: 0, buttons: 0,
});
function move(id: string, event = pointer(id)) {
  act(() => tab(id).props.onPointerMove(event));
}

it('reports an unloaded viewer independently of shared renderer memory only while hovering a file', async () => {
  let mounted = true;
  const listeners = new Set<() => void>();
  const mounts: ViewerMounts = {
    isMounted: id => id === file.id && mounted,
    subscribeMounts: callback => { listeners.add(callback); return () => listeners.delete(callback); },
  };
  act(() => view.update(rail('zh-CN', [file], mounts)));
  expect(listeners.size).toBe(0);
  move(file.id);
  await tick();
  expect(listeners.size).toBe(1);
  expect(text(hint())).not.toContain('已休眠');
  mounted = false;
  act(() => listeners.forEach(listener => listener()));
  expect(text(hint())).toContain('查看器已休眠，切回时恢复。');
  act(() => view.update(rail('en-US', [file], mounts)));
  expect(text(hint())).toContain('Viewer inactive. Reopens when selected.');
  expect(text(hint())).toContain('128.5 MiB');
  move(settings.id);
  await tick();
  expect(listeners.size).toBe(0);
  expect(text(hint())).not.toContain('Viewer inactive');
  expect(read).toHaveBeenCalledOnce();
  expect(activate).not.toHaveBeenCalled();
});

it('delays one read for an inactive file and translates the visible hint without changing its name or sampling again', async () => {
  act(() => tab(file.id).props.onPointerEnter({ ...pointer(file.id), pointerType: 'mouse' }));
  await tick(399);
  expect(hint()).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  move(file.id);
  await tick(1);
  expect(text(hint())).toBe('我的草稿.md · MD\n渲染进程私有内存（多标签共享）：128.5 MiB');
  expect(tab(file.id).props['aria-describedby']).toBe(hint().props.id);
  expect(hint().props.style).toMatchObject({ left: 16, top: 66 });
  expect(portal.mock.calls.at(-1)?.[1]).toBe(ownerDocument.body);
  act(() => view.update(rail('en-US')));
  expect(text(hint())).toBe('我的草稿.md · MD\nPrivate renderer memory (shared by tabs): 128.5 MiB');
  expect(read).toHaveBeenCalledOnce();
});

it('coalesces pending and fresh samples across file, system and split tabs, then resamples after two seconds', async () => {
  let resolve!: (bytes: number) => void;
  read.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce(1.375 * 1024 ** 3);
  act(() => view.update(rail('en-US')));
  move(file.id);
  await tick();
  expect(text(hint())).toBe('我的草稿.md · MD');
  move(settings.id);
  await tick();
  expect(text(hint())).toBe('Settings · System');
  expect(hint().props.style).toMatchObject({ right: 20, top: 66 });
  await act(async () => { resolve(256 * 1024 ** 2); });
  expect(text(hint())).toContain('256 MiB');
  move(split.id);
  await tick();
  expect(text(hint())).toBe('左页 | 右页\nPrivate renderer memory (shared by tabs): 256 MiB');
  expect(read).toHaveBeenCalledOnce();
  await tick(1_200);
  move(file.id);
  await tick();
  expect(text(hint())).toContain('1.38 GiB');
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows unavailable in both languages for invalid and rejected reads, then retries without caching failures', async () => {
  read.mockResolvedValueOnce(NaN).mockRejectedValueOnce(new Error('bridge disconnected'));
  move(file.id);
  await tick();
  expect(text(hint())).toContain('渲染进程内存暂不可用');
  act(() => view.update(rail('en-US')));
  move(settings.id);
  await tick();
  expect(text(hint())).toContain('Renderer memory unavailable');
  move(file.id);
  await tick();
  expect(text(hint())).toContain('128.5 MiB');
  expect(read).toHaveBeenCalledTimes(3);
});

it('keeps a plain file name free of generic type labels and ignores keyboard-generated clicks', async () => {
  act(() => view.update(rail('en-US', [{ ...file, tabTypeLabel: undefined }])));
  act(() => tab(file.id).props.onClick({ detail: 0 }));
  await tick();
  expect(activate).toHaveBeenCalledWith(file.id);
  expect(read).not.toHaveBeenCalled();
  move(file.id);
  await tick();
  expect(text(hint()).split('\n')[0]).toBe(file.fileName);
});

it('cancels on quick leave, close control, drag or scroll and accepts a new pointer click after capture', async () => {
  act(() => tab(file.id).props.onPointerEnter({ ...pointer(file.id), pointerType: 'touch' }));
  await tick();
  move(file.id);
  act(() => tab(file.id).props.onPointerLeave());
  await tick();
  move(file.id);
  move(file.id, pointer(file.id, true));
  await tick();
  move(file.id);
  act(() => strip().props.onPointerDownCapture());
  move(file.id, { ...pointer(file.id), buttons: 1 });
  move(file.id, { ...pointer(file.id), movementX: 0 });
  await tick();
  expect(read).not.toHaveBeenCalled();
  act(() => tab(file.id).props.onClick({ ...pointer(file.id), detail: 1 }));
  await tick();
  expect(activate).toHaveBeenCalledWith(file.id);
  expect(text(hint())).toContain('128.5 MiB');
  act(() => strip().props.onScroll());
  expect(hint()).toBeUndefined();
  expect(tab(file.id).props['aria-describedby']).toBeUndefined();
});

it('waits for movement when a close or reorder slides the next tab beneath the pointer', async () => {
  act(() => strip().props.onPointerDownCapture());
  act(() => tab(settings.id).props.onPointerEnter({ ...pointer(settings.id), pointerType: 'mouse' }));
  move(settings.id, { ...pointer(settings.id), movementX: 0 });
  await tick();
  expect(read).not.toHaveBeenCalled();
  move(settings.id);
  await tick();
  expect(text(hint())).toContain(settings.title);
});

it('discards a closed target before the timeout and never resurrects it on a late result', async () => {
  move(file.id);
  act(() => view.update(rail('zh-CN', [])));
  act(() => view.update(rail('zh-CN')));
  await tick();
  expect(read).not.toHaveBeenCalled();
  let resolve!: (bytes: number) => void;
  read.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  move(file.id);
  await tick();
  expect(hint()).toBeDefined();
  act(() => view.update(rail('zh-CN', [])));
  await act(async () => { resolve(200 * 1024 ** 2); });
  act(() => view.update(rail('zh-CN')));
  expect(hint()).toBeUndefined();
});

it.each(['blur', 'keydown', 'resize', 'wheel'])('cancels both pending and visible hints on %s in the tab owner window', async event => {
  move(settings.id);
  await tick(200);
  act(() => { ownerDocument.defaultView.dispatchEvent(new Event(event)); });
  await tick(200);
  expect(hint()).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  move(settings.id);
  await tick();
  expect(hint()).toBeDefined();
  act(() => { ownerDocument.defaultView.dispatchEvent(new Event(event)); });
  expect(hint()).toBeUndefined();
});
