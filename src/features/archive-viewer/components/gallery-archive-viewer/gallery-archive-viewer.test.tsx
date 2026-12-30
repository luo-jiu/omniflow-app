import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { ViewerSessionAdapter } from '@/features/file-viewer/session';
import { fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import OutlineIcon from '@/components/ui/outline-icon';
import { getTranslator } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import type { GalleryArchiveViewerSessionSnapshot } from './gallery-archive-viewer-session';
import GalleryArchiveViewer from './index';

const mocks = vi.hoisted(() => ({
  open: vi.fn(), menu: vi.fn(), session: vi.fn(),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: vi.fn() }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu: mocks.menu, closeMenu: vi.fn() }), ViewerContextMenu: () => null,
}));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ setFileUrl: mocks.open }) }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: mocks.session }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ fetchArchiveCardsPage: vi.fn() }));
vi.mock('@/features/archive-viewer/hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: () => ({ getCover: (id?: number) => id ? { url: 'thumb:' + id } : undefined }),
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => vi.fn() }));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: vi.fn() }),
}));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: () => ({ containerRef: vi.fn(), badgesByNode: new Map([
    [1, [{ id: 31, name: '喜欢', color: '#ff6566', presetKey: 'red' }]],
  ]) }),
}));
vi.mock('@/features/personal-activity/use-visible-activity', () => ({
  useVisibleActivity: () => new Map([
    [1, { workId: 1, anchor: { kind: 'video', index: 8, seconds: 91 } }],
    [2, { workId: 2, sourceWorkId: 92, sourceWorkName: '海滩', anchor: { kind: 'image', page: 3 } }],
  ]),
}));

const read = vi.mocked(fetchArchiveCardsPage);
let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('keeps covers clear, exposes positions in descriptions and preserves archive controls and scroll restoration', async () => {
  const viewport = Object.assign(new EventTarget(), { scrollTop: 0, scrollHeight: 5000, clientHeight: 200 });
  const frames = new Set<FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => { frames.add(frame); return frame; });
  vi.stubGlobal('cancelAnimationFrame', (frame: FrameRequestCallback) => frames.delete(frame));
  read.mockImplementation(async ({ offset = 0 }) => ({
    total: 48, offset, limit: 24, hasMore: offset === 0,
    items: Array.from({ length: 24 }, (_, index) => {
      const id = offset + index + 1;
      if (id === 2) return { id, cardKind: 'collection', name: '夏日', albumCount: 4 };
      if (id === 4) return { id, cardKind: 'media', name: '短片', imageCount: 0, videoCount: 2 };
      return { id, cardKind: 'media', name: '旅途 ' + id, imageCount: 9, videoCount: 1, coverNodeId: id + 100 };
    }),
  }));
  await act(async () => {
    view = create(<I18nProvider locale="zh-CN">
      <GalleryArchiveViewer accountScope="fixture" contentRevision={null} folderNodeId={51}
        fileUrl="fixture:gallery-archive" libraryId={3} tabId="archive" />
    </I18nProvider>, { createNodeMock: element => {
      if (element.type === 'section') return viewport;
      if (element.type === 'button') return { offsetTop: 100 * (element.props['data-card-id'] - 1), offsetHeight: 100 };
      return null;
    } });
  });
  expect(read).toHaveBeenCalledTimes(1);
  const cards = view.root.findAllByProps({ className: 'gallery-album-card' });
  expect(cards).toHaveLength(24);
  expect(view.root.findAllByProps({ className: 'card-meta' })).toHaveLength(0);
  const cover = cards[0].findByProps({ className: 'gallery-album-stack' });
  expect(cover.findByType('img').props.src).toBe('thumb:101');
  expect(cover.findAllByType('span').map(span => span.props.className)).toEqual(['gallery-album-stack', 'gallery-album-cover']);
  const caption = cards[0].findByProps({ className: 'gallery-album-caption' });
  expect(caption.findByProps({ className: 'gallery-album-title' }).children).toEqual(['旅途 1']);
  expect(caption.findByProps({ role: 'img' }).props['aria-label']).toContain('喜欢');
  expect(cards[0].props['aria-description']).toContain('第 8 项 · 01:31');
  expect(cards[0].props.title).toBe('旅途 1 · ' + cards[0].props['aria-description']);
  expect(cards[0].props.title).not.toContain('集');
  const collection = cards[1].findByProps({ className: 'gallery-album-caption' });
  expect(collection.findByProps({ className: 'gallery-album-badge' }).children).toEqual(['归档']);
  expect(cards[1].props['aria-description']).toContain('海滩 · 第 3 张 · 4 个相册');
  expect(cards[2].props['aria-description']).toBe('9 图片 · 1 视频');
  expect(cards[3].findByType(OutlineIcon).props.name).toBe('play');
  for (const card of cards.slice(0, 2)) {
    act(() => card.props.onContextMenu({}));
    const menu = mocks.menu.mock.lastCall![1] as ViewerMenuItem[];
    expect(menu.map(item => item.key)).toEqual(expect.arrayContaining(['activity-completion', 'activity-clear']));
    const clear = menu.find(item => item.key === 'activity-clear')!;
    if ('type' in clear) throw new Error('Expected a clear action');
    await clear.onClick();
    await vi.dynamicImportSettled();
    const key = card === cards[1] ? 'activity.confirmGalleryArchive' : 'activity.confirmOne';
    expect(openCompactConfirm).toHaveBeenLastCalledWith(expect.objectContaining({ content: getTranslator('zh-CN')(key) }));
  }
  const adapter = mocks.session.mock.lastCall![0].adapter as ViewerSessionAdapter<GalleryArchiveViewerSessionSnapshot>;
  await act(async () => { adapter.restore({ anchorCardId: 30, anchorOffsetRatio: 0.5, scrollRatio: null, scrollTop: 0 }); });
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 24, builtInType: 'GALLERY' }));
  act(() => { for (const frame of frames) frame(0); });
  expect(viewport.scrollTop).toBe(2950);
});
