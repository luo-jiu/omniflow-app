import React, { type ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QQMusicLyricsSong } from '@/shared/qqmusic-lyrics/qqmusic-lyrics.types';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import ToolWorkspaceQQMusicLyrics from './ToolWorkspaceQQMusicLyrics';

const mocks = vi.hoisted(() => ({ search: vi.fn(), status: vi.fn() }));
const readable = { supported: true, cacheDatabaseFound: true, libraryDatabaseFound: true };
vi.mock('./qqmusic-lyrics.service', () => ({
  fetchQQMusicLyricsStatus: mocks.status,
  fetchQQMusicStorageProviders: async () => ({ defaultProvider: '', providers: [] }),
  QQMusicLyricsClientError: class extends Error {},
  searchLocalQQMusicLyrics: mocks.search,
}));
vi.mock('@/features/file-explorer', () => ({ LibraryNodePickerModal: () => null }));
vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => {
  const state = { snapshot: null };
  return { resourceMonitorProbeRuntime: { getState: () => state, start: () => {}, subscribe: () => () => {} } };
});
vi.mock('@douyinfe/semi-icons', () => ({
  IconAlertCircle: () => null,
  IconChevronDownStroked: () => null,
  IconChevronRightStroked: () => null,
  IconCrossStroked: () => null,
  IconMusic: () => null,
  IconPause: () => null,
  IconPlay: () => null,
  IconSearch: () => null,
  IconTickCircle: () => null,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, onClick }: ComponentProps<'button'>) => <button type="button" onClick={onClick}>{children}</button>,
  Input: () => null,
  Modal: () => null,
  Select: () => null,
  Spin: () => null,
  Tag: () => null,
}));

const viewport = { clientHeight: 400, scrollHeight: 2200, scrollTop: 0 };
const sentinel = {};
type Intersection = (entries: Array<{ isIntersecting: boolean; target: object }>) => void;
const observers: PaginationObserver[] = [];

class PaginationObserver {
  target: object | null = null;
  disconnected = false;

  constructor(readonly callback: Intersection, readonly options: IntersectionObserverInit) {
    observers.push(this);
  }

  observe(target: object) { this.target = target; }
  disconnect() { this.disconnected = true; }
  notify(isIntersecting = true) { this.callback([{ isIntersecting, target: sentinel }]); }
}

let renderer: ReactTestRenderer | undefined;

function page(firstId: number, count = 50): QQMusicLyricsSong[] {
  return Array.from({ length: count }, (_, index) => {
    const songId = firstId + index;
    return { songId, songMid: String(songId), name: `歌曲 ${songId}`, singer: '歌手', cachedKinds: ['qrc'] };
  });
}

function pendingPage() {
  let resolve!: (songs: QQMusicLyricsSong[]) => void;
  const promise = new Promise<QQMusicLyricsSong[]>(complete => { resolve = complete; });
  return { promise, resolve };
}

function tool(locale: AppLocale = 'zh-CN') {
  return <I18nProvider locale={locale}>
    <ToolWorkspaceQQMusicLyrics libraryId={3} rootNodeId={null} selectedTreeNode={null} />
  </I18nProvider>;
}

async function mount(locale: AppLocale = 'zh-CN') {
  await act(async () => {
    renderer = create(tool(locale), {
      createNodeMock: ({ props }) => {
        if (props.className === 'qq-results') return viewport;
        if (props.className === 'qq-page-end') return sentinel;
        return null;
      },
    });
  });
}

function currentObserver() {
  return observers.find(observer => !observer.disconnected);
}

function button(label: string) {
  return renderer!.root.findAllByType('button').find(node => node.children.includes(label));
}

function renderedSongs() {
  return renderer!.root.findAllByProps({ className: 'qq-result-title' }).map(node => node.children[0]);
}

beforeEach(() => {
  observers.length = 0;
  viewport.scrollTop = 0;
  mocks.status.mockReset().mockResolvedValue(readable);
  mocks.search.mockReset().mockResolvedValueOnce(page(1));
  vi.stubGlobal('IntersectionObserver', PaginationObserver);
  vi.stubGlobal('window', { IntersectionObserver: PaginationObserver });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('uses a single pending status probe to load the first page after mount effects restart', async () => {
  let resolveStatus!: (value: typeof readable) => void;
  mocks.status.mockReturnValueOnce(new Promise<typeof readable>(resolve => { resolveStatus = resolve; }));
  // The test renderer omits StrictMode's initial passive-effect replay. Restart
  // every effect together, preserving component state and the in-flight IPC.
  let generation = 0;
  const originalEffect = React.useEffect;
  vi.spyOn(React, 'useEffect').mockImplementation((setup, deps) => originalEffect(setup, deps && [...deps, generation]));
  await mount();
  generation++;
  await act(async () => { renderer!.update(tool()); });
  const beforeStatus = renderer!.root.findAllByProps({ className: 'qq-status-path' }).flatMap(label => label.children);
  await act(async () => resolveStatus(readable));
  expect(renderedSongs()).toHaveLength(50);
  expect(beforeStatus).not.toContain('本地缓存不可用');
  expect(mocks.status).toHaveBeenCalledTimes(1);
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(renderer!.root.findAllByProps({ className: 'qq-loading' })).toHaveLength(0);
});

it.each(['read failure', 'missing cache'])('can refresh the first page after %s', async reason => {
  if (reason === 'missing cache') mocks.status.mockResolvedValueOnce({ ...readable, cacheDatabaseFound: false });
  else mocks.status.mockRejectedValueOnce(new Error('Fixture status failure'));
  await mount();
  expect(renderer!.root.findByProps({ className: 'qq-status-path' }).children).toEqual(['本地缓存不可用']);
  expect(renderer!.root.findAllByProps({ className: 'qq-loading' })).toHaveLength(0);
  expect(mocks.search).not.toHaveBeenCalled();
  await act(async () => renderer!.root.findByProps({ 'aria-label': '刷新本地状态' }).props.onClick());
  expect(renderedSongs()).toHaveLength(50);
  expect(mocks.status).toHaveBeenCalledTimes(2);
});

describe('QQ Music lyrics scroll pagination', () => {
  it('switches the real search scope using the English segment labels', async () => {
    mocks.search.mockResolvedValueOnce(page(501, 1));
    await mount('en-US');
    const control = renderer!.root.find(node => node.type === 'div' && node.props['aria-label'] === 'Song scope');
    expect(control.props).toMatchObject({ role: 'tablist', 'data-segmented-control': 'text' });
    const [local, all] = control.findAllByType('button');
    expect(local.children).toEqual(['Local']);
    expect(all.children).toEqual(['All']);
    expect(local.props).toMatchObject({ 'aria-label': 'Locally cached lyrics', 'aria-selected': true, type: 'button' });
    expect(all.props['aria-label']).toBe('Entire music library');

    await act(async () => all.props.onClick());
    expect(all.props['aria-selected']).toBe(true);
    expect(local.props['aria-selected']).toBe(false);
    expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({ cachedOnly: false, offset: 0 }));
    expect(renderedSongs()).toEqual(['歌曲 501']);
  });

  it('loads once per pending page and advances by the raw result count when rows overlap', async () => {
    const pending = pendingPage();
    mocks.search.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page(100, 1));
    await mount();
    const observer = currentObserver()!;
    expect(observer.options.root).toBe(viewport);
    expect(observer.target).toBe(sentinel);
    expect(button('加载更多')).toBeUndefined();

    viewport.scrollTop = 1800;
    await act(async () => {
      observer.notify(false);
      expect(mocks.search).toHaveBeenCalledTimes(1);
      observer.notify();
      observer.notify();
    });
    expect(mocks.search).toHaveBeenCalledTimes(2);
    expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({ cachedOnly: true, offset: 50, limit: 50 }));

    await act(async () => pending.resolve(page(50)));
    expect(renderedSongs()).toHaveLength(99);
    expect(viewport.scrollTop).toBe(1800);
    await act(async () => currentObserver()!.notify());
    expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100 }));
    expect(renderedSongs()).toHaveLength(100);
    expect(currentObserver()).toBeUndefined();
  });

  it('discards a pending local page and queued observer callback after switching scope', async () => {
    const pending = pendingPage();
    mocks.search.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page(501, 1));
    await mount();
    const observer = currentObserver()!;
    await act(async () => observer.notify());

    await act(async () => button('全部')!.props.onClick());
    expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({ cachedOnly: false, offset: 0 }));
    await act(async () => {
      observer.notify();
      pending.resolve(page(51, 1));
    });

    expect(renderedSongs()).toEqual(['歌曲 501']);
    expect(mocks.search).toHaveBeenCalledTimes(3);
  });

  it('keeps rows after an append failure and retries the same page only on user action', async () => {
    mocks.search.mockRejectedValueOnce(new Error('暂时读取失败')).mockResolvedValueOnce(page(51, 1));
    await mount();
    const observer = currentObserver()!;
    await act(async () => observer.notify());

    expect(renderedSongs()).toHaveLength(50);
    expect(currentObserver()).toBeUndefined();
    await act(async () => observer.notify());
    expect(mocks.search).toHaveBeenCalledTimes(2);

    await act(async () => button('重试')!.props.onClick());
    expect(mocks.search).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 50 }));
    expect(renderedSongs()).toHaveLength(51);
    expect(button('重试')).toBeUndefined();
  });
});
