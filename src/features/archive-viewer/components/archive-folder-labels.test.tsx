import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import ComicArchiveViewer from './comic-archive-viewer';
import GalleryArchiveViewer from './gallery-archive-viewer';

const folders = vi.hoisted(() => [
  { id: 71, name: '同名目录', cardKind: 'media', coverNodeId: 910 },
  { id: 72, name: '同名目录', cardKind: 'collection', coverNodeId: undefined },
]);
const queryFolderArtworkCoverIds = vi.hoisted(() => vi.fn(async () => [912, 913, 914]));
vi.mock('@/features/file-labels/services/file-label-results.api', () => ({ queryFolderArtworkCoverIds }));
vi.mock('../hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: () => ({
    getCover: (id?: number) => id ? { url: `thumb:${id}` } : null,
    thumbnailLoadFailed: vi.fn(), coverUnavailable: () => false,
  }),
}));
const session = vi.hoisted(() => ({ capture: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') }));
vi.mock('@/features/file-viewer/session', async () => ({
  ...await import('@/features/file-viewer/session/latest-pending-value'),
  useViewerSession: () => session,
}));
const setFileUrl = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl }) }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async () => ({}),
  updateNodeConfig: async () => ({}),
  fetchArchiveCardsPage: async () => ({ items: folders, offset: 0, total: folders.length, hasMore: false }),
  getChildrenByNodeId: async () => folders.map(({ id, name, cardKind }) => ({
    id, name, type: 'dir', builtInType: 'GALLERY', archiveMode: cardKind === 'collection' ? 1 : 0,
  })),
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Modal: () => null, Popover: () => null, Input: () => null, Spin: () => null }));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({ useNodePropertiesOverlay: () => ({ showNodeProperties: vi.fn() }) }));

let viewer: TestRenderer.ReactTestRenderer | undefined;
afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
});

it.each([
  ['漫画归档', ComicArchiveViewer, 'article'],
  ['图集归档', GalleryArchiveViewer, 'button'],
] as const)('%s labels each clicked folder or nested collection by its own ID', async (_name, Archive, cardElement) => {
  const openPicker = vi.fn();
  const prefetch = vi.fn();
  const togglePreset = vi.fn();
  const openMenu = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>()
    .mockResolvedValue({ type: 'action', key: 'file-labels' });
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    electronDirectoryMenu: { open: openMenu, cancel: vi.fn().mockResolvedValue(true) },
  });
  await act(async () => {
    viewer = TestRenderer.create(
      <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker: {
        libraryId: 42, open: openPicker, prefetch, togglePreset, getCheckedPresets: id => id === 71 ? ['red'] : [],
      } }}>
        <Archive accountScope="fixture" contentRevision={null} folderNodeId={70} libraryId={42} fileUrl="fixture://archive" tabId="archive" />
      </LibraryWorkspaceControlsContext.Provider>,
    );
  });

  const cards = viewer!.root.findAllByType(cardElement).filter(card => card.props.onContextMenu);
  expect(cards).toHaveLength(2);
  act(() => { cards[0].props.onPointerEnter(); cards[1].props.onFocus(); });
  expect(prefetch.mock.calls).toEqual([[71], [72]]);
  expect(openMenu).not.toHaveBeenCalled();
  for (const [index, card] of cards.entries()) {
    const openCardMenu = () => act(async () => card.props.onContextMenu({
      clientX: 10, clientY: 20, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    }));
    await openCardMenu();
    const items = openMenu.mock.lastCall![0].items;
    const paletteIndex = items.findIndex(item => item.key === 'quick-file-label-colors');
    expect(items[paletteIndex]).toEqual({
      key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: index === 0 ? ['red'] : [],
    });
    expect(items[paletteIndex + 1]).toMatchObject({ key: 'file-labels', label: '标签…', actionIcon: 'file-labels' });
    openMenu.mockResolvedValueOnce({ type: 'action', key: 'file-label-preset:red' });
    await openCardMenu();
  }
  expect(openPicker.mock.calls).toEqual([[71, '同名目录'], [72, '同名目录']]);
  expect(togglePreset.mock.calls).toEqual([[71, 'red'], [72, 'red']]);
});

it('shows a single book or a bound set with the original open targets', async () => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout: vi.fn(), clearTimeout: vi.fn() }));
  const target = { dataset: { collectionPreviewId: '72' } };
  let showCollection: () => void = () => { throw new Error('Missing preview observer'); };
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: unknown[]) => void) {}
    observe(element: unknown) {
      if (element === target) showCollection = () => this.callback([{ target, isIntersecting: true }]);
    }
    disconnect() {}
  });
  const viewport = Object.assign(new EventTarget(), {
    scrollHeight: 90, clientHeight: 90, scrollTop: 0, getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: (selector: string) => selector === '[data-collection-preview-id]' ? [target] : [],
  });
  await act(async () => {
    viewer = TestRenderer.create(
      <ComicArchiveViewer accountScope="fixture" contentRevision={null} folderNodeId={70}
        libraryId={42} fileUrl="comic-archive://library/42/node/70" tabId="archive" />,
      { createNodeMock: node => node.props.className === 'table-surface' ? viewport : null },
    );
  });
  const button = viewer!.root.findByProps({ title: '封面图标' });
  act(() => button.props.onClick());
  const [book, stack] = viewer!.root.findAllByType('article');
  expect(book.findByProps({ 'data-folder-tone': 'comic' }).props['data-archive']).toBeUndefined();
  expect(stack.findByProps({ 'data-folder-tone': 'comic', 'data-archive': true })).toBeTruthy();
  expect(book.props['data-cover-node-id']).toBe(910);
  expect(stack.props['data-cover-node-id']).toBeUndefined();
  expect(queryFolderArtworkCoverIds).not.toHaveBeenCalled();
  expect(stack.findAllByType('img')).toHaveLength(0);
  await act(async () => showCollection());
  expect(queryFolderArtworkCoverIds.mock.calls).toEqual([[42, 72]]);
  expect(stack.props['data-artwork-node-id']).toBe(72);
  expect(stack.findAllByType('img').map(image => image.props.src)).toEqual(['thumb:912']);
  act(() => { book.props.onDoubleClick(); stack.props.onDoubleClick(); });
  expect(setFileUrl.mock.calls.map(call => [call[2], call[3], call[4].returnTarget.nodeId])).toEqual([
    ['comic', 71, 70], ['comic_archive', 72, 70],
  ]);
});
