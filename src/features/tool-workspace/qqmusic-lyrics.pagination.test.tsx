import type { ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QQMusicLyricsSong } from '@/shared/qqmusic-lyrics/qqmusic-lyrics.types';
import ToolWorkspaceQQMusicLyrics from './ToolWorkspaceQQMusicLyrics';

const mocks = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('./qqmusic-lyrics.service', () => ({
  fetchQQMusicLyricsStatus: async () => ({ supported: true, cacheDatabaseFound: true, libraryDatabaseFound: true }),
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

async function mount() {
  await act(async () => {
    renderer = create(<ToolWorkspaceQQMusicLyrics libraryId={3} rootNodeId={null} selectedTreeNode={null} />, {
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
  mocks.search.mockReset().mockResolvedValueOnce(page(1));
  vi.stubGlobal('IntersectionObserver', PaginationObserver);
  vi.stubGlobal('window', { IntersectionObserver: PaginationObserver });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe('QQ Music lyrics scroll pagination', () => {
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
