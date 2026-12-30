import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import OutlineIcon from '@/components/ui/outline-icon';
import { createFileLabelBadgeStore } from '@/features/file-labels/services/file-label-badge-store';
import { readNodeFileLabelBadges } from '@/features/tag-management/services/tag.api';
import { LibraryWorkspaceControlsContext, type GalleryGridReturnAction } from '@/contexts/library-workspace-controls.context';
import { ApiResponseError } from '@/service/request/api-error';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import GalleryViewer from './index';

const mocks = vi.hoisted(() => ({
  downloadUrlToDesktopPath: vi.fn(),
  getFileLink: vi.fn(),
  openMenu: vi.fn(),
  pickDownloadDirectoryFromDesktop: vi.fn(),
  saveCroppedImageCopy: vi.fn(),
  showNodeProperties: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Button: () => null,
  Modal: ({ children, visible }: ComponentProps<'div'> & { visible: boolean }) => visible ? children : null,
  Toast: { error: mocks.toastError, success: mocks.toastSuccess, warning: vi.fn() },
  Tooltip: ({ children }: ComponentProps<'div'>) => children,
}));
vi.mock('@douyinfe/semi-icons', () => {
  const Icon = () => null;
  return {
    IconClose: Icon, IconCrop: Icon, IconTick: Icon,
  };
});
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu: mocks.openMenu, closeMenu: vi.fn(), fallback: null }),
  ViewerContextMenu: () => null,
}));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: mocks.showNodeProperties }),
}));
vi.mock('@/features/file-explorer/services/desktop-download.api', () => ({
  downloadUrlToDesktopPath: mocks.downloadUrlToDesktopPath,
  pickDownloadDirectoryFromDesktop: mocks.pickDownloadDirectoryFromDesktop,
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  batchGetFileLinks: async () => new Map([[41, 'https://fixtures.invalid/cover.heic']]),
  getChildrenByNodeId: async (folderNodeId: number) => [
    { id: 41, name: '封面', ext: 'heic', type: 'file' },
    ...(folderNodeId === 50 ? [{ id: 51, name: '短片', ext: 'mp4', type: 'file' }] : []),
    ...(folderNodeId === 60 ? [
      { id: 61, name: '代码', ext: 'ts', type: 'file' },
      { id: 62, name: '定义', ext: '.ts', type: 'file', mimeType: 'text/typescript' },
      { id: 63, name: '直播', ext: 'TS', type: 'file', mimeType: 'video/mp2t; codecs=h264' },
    ] : []),
  ],
  getFileLink: mocks.getFileLink,
}));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => ({ notifyRetentionChanged: vi.fn(), markInteracted: vi.fn() }) }));
vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({ fetchGalleryThumbnail: async () => null }));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: vi.fn() }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({
  floatingVideoService: {
    getState: () => ({}), subscribe: () => () => undefined,
    updatePresentation: vi.fn(), detachTrackActions: vi.fn(), releaseForTab: vi.fn(),
  },
}));
vi.mock('../../services/image-crop.service', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/image-crop.service')>(),
  saveCroppedImageCopy: mocks.saveCroppedImageCopy,
}));

const previewUrl = 'omniflow-preview://fixture/cover.png';
let viewer: TestRenderer.ReactTestRenderer;
let imageStage: EventTarget;

function gallery(active = true, locale: AppLocale = 'zh-CN', folderNodeId = 40) {
  return (
    <I18nProvider locale={locale}>
      <GalleryViewer active={active} accountScope={null} contentRevision={null} folderNodeId={folderNodeId} libraryId={3} tabId="gallery-test" />
    </I18nProvider>
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    electronAPI: { prepareImagePreview: async () => ({ ok: true, previewUrl }) },
  });
  const width = 480;
  const height = 360;
  const getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height });
  imageStage = Object.assign(new EventTarget(), { clientWidth: width, clientHeight: height, getBoundingClientRect });
  const image = { naturalWidth: width, naturalHeight: height, offsetWidth: width, offsetHeight: height, getBoundingClientRect };
  await act(async () => {
    viewer = TestRenderer.create(
      gallery(),
      {
        createNodeMock: ({ props }) => {
          if (String(props.className).startsWith('gallery-detail-stage image')) return imageStage;
          if (props.className === 'gallery-detail-image') return image;
          return null;
        },
      },
    );
  });
});

afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
});

function menuAction(key: string) {
  const items = mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[] | undefined;
  const item = items?.find(candidate => candidate.key === key);
  if (!item || 'type' in item) throw new Error(`Missing menu action ${key}`);
  return item;
}

function openDetailMenu() {
  const stage = viewer.root.findByProps({ className: 'gallery-detail-stage image ' });
  act(() => stage.props.onContextMenu({}));
}

function startCrop() {
  openDetailMenu();
  expect(menuAction('crop').disabled).toBe(false);
  act(() => { void menuAction('crop').onClick(); });
}

function openThumbnailMenu() {
  const thumbnail = viewer.root.findByProps({ className: 'gallery-card' });
  act(() => thumbnail.props.onContextMenu({}));
}

it('keeps transport streams and excludes TypeScript from the album position order', async () => {
  await act(async () => viewer.update(gallery(true, 'zh-CN', 60)));
  const cards = viewer.root.findAllByProps({ className: 'gallery-card' });
  expect(cards.map(card => card.props['data-file-label-node-id'])).toEqual([41, 63]);
  expect(cards[1].findByType(OutlineIcon).props.name).toBe('play');
  expect(cards[1].props['aria-description']).toBe('视频');
  await act(async () => viewer.update(gallery(true, 'en-US', 60)));
  expect(cards[1].props['aria-description']).toBe('Video');
});

it('downloads the original HEIC node instead of its displayed PNG preview', async () => {
  expect(viewer.root.findByType('img').props.src).toBe(previewUrl);
  const originalUrl = 'https://fixtures.invalid/original.heic';
  mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ canceled: false, directoryPath: '/downloads' });
  mocks.getFileLink.mockResolvedValue(originalUrl);

  openThumbnailMenu();
  expect(menuAction('download').label).toBe('下载');
  const originalKeys = (mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).map(item => item.key);
  expect(originalKeys).toEqual(['preview', 'divider-file-actions', 'props', 'locate-in-tree', 'download']);
  act(() => viewer.update(gallery(true, 'en-US')));
  openThumbnailMenu();
  expect((mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).map(item => item.key)).toEqual(originalKeys);
  expect(menuAction('preview').label).toBe('Preview in gallery');
  expect(menuAction('download').label).toBe('Download');
  expect(menuAction('locate-in-tree').label).toBe('Show in file tree');
  expect(menuAction('props').label).toBe('Properties');
  await act(async () => { await menuAction('download').onClick(); });
  await act(async () => { await menuAction('props').onClick(); });
  expect(mocks.getFileLink).toHaveBeenCalledWith(41, 3);
  expect(mocks.downloadUrlToDesktopPath).toHaveBeenCalledWith(originalUrl, '/downloads', '封面.heic');
  expect(mocks.toastSuccess).toHaveBeenCalledWith('Finished downloading 封面.heic');
  expect(mocks.showNodeProperties).toHaveBeenCalledWith({ id: 41, label: '封面.heic' });
  act(() => viewer.update(gallery()));
  openThumbnailMenu();
  await act(async () => { await menuAction('preview').onClick(); });
  act(() => viewer.root.findByProps({ className: 'gallery-detail-stage image ' }).props.onContextMenu({}));
  expect(menuAction('download').label).toBe('下载');
  await act(async () => { await menuAction('download').onClick(); });
  expect(mocks.getFileLink).toHaveBeenLastCalledWith(41, 3);
  expect(mocks.downloadUrlToDesktopPath).toHaveBeenNthCalledWith(2, originalUrl, '/downloads', '封面.heic');
});

it('uses the new language for an in-flight download error and keeps the request ID', async () => {
  mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ canceled: false, directoryPath: '/downloads' });
  let rejectLink!: (error: Error) => void;
  mocks.getFileLink.mockReturnValueOnce(new Promise((_, reject) => { rejectLink = reject; }));
  openThumbnailMenu();
  await act(async () => { void menuAction('download').onClick(); });
  act(() => viewer.update(gallery(true, 'en-US')));
  await act(async () => rejectLink(new ApiResponseError('旧诊断', 500, 'A000001', { requestId: 'gallery-fixture-request' })));
  expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("Couldn't download the file"));
  expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('gallery-fixture-request'));
  expect(mocks.downloadUrlToDesktopPath).not.toHaveBeenCalled();
});

it('opens file labels for the same source node from the grid and image detail', async () => {
  const open = vi.fn();
  const inLibrary = (libraryId: number) => (
    <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker: { libraryId, open } }}>
      {gallery()}
    </LibraryWorkspaceControlsContext.Provider>
  );

  await act(async () => viewer.update(inLibrary(4)));
  openThumbnailMenu();
  expect((mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).some(item => item.key === 'file-labels')).toBe(false);

  act(() => viewer.update(inLibrary(3)));
  openThumbnailMenu();
  await menuAction('file-labels').onClick();
  await act(async () => { await menuAction('preview').onClick(); });
  act(() => viewer.root.findByProps({ className: 'gallery-detail-stage image ' }).props.onContextMenu({}));
  await menuAction('file-labels').onClick();

  expect(open.mock.calls).toEqual([[41, '封面.heic'], [41, '封面.heic']]);
});

it('keeps the original thumbnail labels and menu checks in sync through a pending edit and a catalog refresh', async () => {
  const store = createFileLabelBadgeStore(3);
  const red = { id: 72, name: '红色', color: '#ff6566', presetKey: 'red', usage: 'file_label' as const, enabled: 1, sortOrder: 0 } as const;
  const read = vi.mocked(readNodeFileLabelBadges);
  read.mockResolvedValueOnce([]).mockResolvedValueOnce([{ nodeId: 41, tags: [red] }]).mockResolvedValueOnce([]);
  let finishWrite!: () => void;
  const toggleQuickLabel = vi.fn(async (nodeId: number) => {
    await new Promise<void>(resolve => { finishWrite = resolve; });
    store.invalidate(nodeId);
  });
  const fileLabelPicker = {
    libraryId: 3, quickLabels: [red], toggleQuickLabel, open: vi.fn(),
    isQuickLabelChecked: (id: number) => !!store.badgesByNode.get(id)?.length,
  };
  await act(async () => viewer.update(
    <LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker, fileLabelBadges: { libraryId: 3, store } }}>
      {gallery()}
    </LibraryWorkspaceControlsContext.Provider>,
  ));
  const lastMenu = () => mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[] | Promise<ViewerMenuItem[]>;
  const dots = () => viewer.root.findAllByType('span').filter(span => span.props['data-file-label-dots'] === '');
  openThumbnailMenu();
  const palette = (await lastMenu()).find(item => 'type' in item && item.type === 'file-label-palette');
  if (!palette || !('entries' in palette)) throw new Error('Missing quick label palette');
  expect(palette.entries[0].checked).toBe(false);
  void palette.onSelect(palette.entries[0].key);
  expect(toggleQuickLabel).toHaveBeenCalledWith(41, red);
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  openDetailMenu();
  const pendingMenu = lastMenu();
  expect(pendingMenu).toBeInstanceOf(Promise);
  await act(async () => finishWrite());
  expect(await pendingMenu).toContainEqual(expect.objectContaining({
    type: 'file-label-palette', entries: [expect.objectContaining({ checked: true })],
  }));
  expect(dots().map(dot => dot.props.title)).toEqual(['红色']);
  act(() => viewer.root.findByProps({ 'aria-label': '返回图集' }).props.onClick());
  expect(dots().map(dot => dot.props.title)).toEqual(['红色']);
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  await act(async () => { store.invalidate(); });
  expect(dots()).toHaveLength(0);
  openDetailMenu();
  expect(lastMenu()).toContainEqual(expect.objectContaining({
    type: 'file-label-palette', entries: [expect.objectContaining({ checked: false })],
  }));
  expect(read.mock.calls).toEqual([[3, [41]], [3, [41]], [3, [41]]]);
});

it('uses the existing image actions and disables cropping until the image is ready and unrotated', async () => {
  openThumbnailMenu();
  await act(async () => { await menuAction('preview').onClick(); });
  const image = () => viewer.root.findByProps({ className: 'gallery-detail-image' });
  openDetailMenu();
  expect(menuAction('crop').disabled).toBe(true);

  act(() => image().props.onLoad({ currentTarget: { naturalWidth: 480, naturalHeight: 360 } }));
  openDetailMenu();
  expect(menuAction('crop').disabled).toBe(false);

  act(() => { void menuAction('rotate-right').onClick(); });
  expect(image().props.style.transform).toContain('rotate(90deg)');
  act(() => viewer.update(gallery(true, 'en-US')));
  openDetailMenu();
  expect(menuAction('rotate-right').label).toBe('Rotate 90° clockwise');
  expect(menuAction('reset-view').label).toBe('Reset view');
  expect(menuAction('crop').label).toBe('Crop as a copy');
  expect(menuAction('crop').disabled).toBe(true);

  act(() => { void menuAction('reset-view').onClick(); });
  expect(image().props.style.transform).toContain('rotate(0deg)');
});

it('uses the full grid and preview without a footer and shows controls only when needed', async () => {
  expect(viewer.root.findAllByType('footer')).toHaveLength(0);
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  const detail = viewer.root.findByProps({ className: 'gallery-detail' });
  const image = detail.findByProps({ className: 'gallery-detail-image' });
  expect(detail.findAllByType('footer')).toHaveLength(0);
  expect(detail.findAllByProps({ 'aria-label': '媒体详情' })).toHaveLength(0);
  expect(detail.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  openDetailMenu();
  act(() => { void menuAction('rotate-right').onClick(); });
  expect(image.props.style.transform).toContain('rotate(90deg)');
  act(() => detail.findByProps({ 'aria-label': '重置视图' }).props.onClick());
  expect(image.props.style.transform).toContain('rotate(0deg)');
  expect(detail.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  act(() => image.props.onLoad({ currentTarget: { naturalWidth: 480, naturalHeight: 360 } }));
  startCrop();
  expect(detail.props['data-cropping']).toBe(true);
  const toolbar = detail.findByProps({ className: 'image-crop-toolbar' });
  expect(detail.findAllByProps({ className: 'image-crop-box' })).toHaveLength(1);
  expect(detail.findAllByProps({ 'aria-label': '返回图集' })).toHaveLength(0);
  act(() => toolbar.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
  expect(detail.props['data-cropping']).toBeUndefined();
  expect(detail.findAllByProps({ className: 'image-crop-toolbar' })).toHaveLength(0);
  expect(detail.findAllByProps({ className: 'image-crop-box' })).toHaveLength(0);
  act(() => detail.findByProps({ 'aria-label': '返回图集' }).props.onClick());
  expect(viewer.root.findByProps({ className: 'gallery-grid-wrap' })).toBeDefined();
});

it('keeps media details for videos only and dismisses them when switching to an image', async () => {
  await act(async () => viewer.update(gallery(true, 'zh-CN', 50)));
  await act(async () => viewer.root.findByProps({ 'data-file-label-node-id': 51 }).props.onClick());
  expect(viewer.root.findAllByType('footer')).toHaveLength(0);
  const controls = viewer.root.findByProps({ className: 'gallery-video-controls' });
  act(() => controls.findByProps({ 'aria-label': '媒体详情' }).props.onClick());
  expect(viewer.root.findAllByType('dt').map(node => node.children[0])).toEqual(['类型', '节点 ID', '扩展名']);
  act(() => viewer.update(gallery(true, 'en-US', 50)));
  expect(viewer.root.findByProps({ 'aria-label': 'Media details' })).toBeDefined();
  expect(viewer.root.findAllByType('dt').map(node => node.children[0])).toEqual(['Type', 'Node ID', 'Extension']);
  await act(async () => viewer.root.findByProps({ className: 'gallery-nav prev' }).props.onClick());
  expect(viewer.root.findAllByProps({ 'aria-label': 'Media details' })).toHaveLength(0);
  expect(viewer.root.findAllByType('dl')).toHaveLength(0);
  await act(async () => viewer.root.findByProps({ className: 'gallery-nav next' }).props.onClick());
  expect(viewer.root.findAllByType('dl')).toHaveLength(0);
});

it('exposes the grid return through the workspace while detail is active', async () => {
  const unregister = vi.fn();
  const registerGalleryGridReturn = vi.fn((action: GalleryGridReturnAction) => () => unregister(action));
  const controls = { registerGalleryGridReturn };
  const renderInWorkspace = (active: boolean) => (
    <LibraryWorkspaceControlsContext.Provider value={controls}>
      {gallery(active)}
    </LibraryWorkspaceControlsContext.Provider>
  );
  const registeredAction = () => {
    const action = registerGalleryGridReturn.mock.lastCall?.[0];
    if (!action) throw new Error('Missing gallery return action');
    return action;
  };

  await act(async () => viewer.update(renderInWorkspace(true)));
  expect(registerGalleryGridReturn).not.toHaveBeenCalled();
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  const initialAction = registeredAction();
  expect(initialAction).toMatchObject({ tabId: 'gallery-test', disabled: false });
  expect(viewer.root.findAllByProps({ 'aria-label': '返回图集' })).toHaveLength(0);

  act(() => viewer.root.findByProps({ className: 'gallery-detail-image' }).props.onLoad({
    currentTarget: { naturalWidth: 480, naturalHeight: 360 },
  }));
  startCrop();
  expect(registeredAction()).toMatchObject({ tabId: 'gallery-test', disabled: true });
  act(() => viewer.root.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
  const activeAction = registeredAction();
  expect(activeAction.disabled).toBe(false);

  const registrations = registerGalleryGridReturn.mock.calls.length;
  act(() => viewer.update(renderInWorkspace(false)));
  expect(unregister).toHaveBeenLastCalledWith(activeAction);
  expect(registerGalleryGridReturn).toHaveBeenCalledTimes(registrations);
  act(() => viewer.update(renderInWorkspace(true)));
  const returnToGrid = registeredAction();
  expect(returnToGrid).not.toBe(activeAction);
  expect(returnToGrid.disabled).toBe(false);

  act(() => returnToGrid.onReturn());
  expect(viewer.root.findByProps({ className: 'gallery-grid-wrap' })).toBeDefined();
  expect(unregister).toHaveBeenLastCalledWith(returnToGrid);
});

it('saves the adjusted selection from the crop overlay and locks the controls until the copy completes', async () => {
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  act(() => viewer.root.findByProps({ className: 'gallery-detail-image' }).props.onLoad({
    currentTarget: { naturalWidth: 480, naturalHeight: 360 },
  }));
  startCrop();
  const cropBox = viewer.root.findByProps({ className: 'image-crop-box' });
  const initialWidth = cropBox.props.style.width;
  const pointer = {
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    currentTarget: { setPointerCapture: vi.fn() },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
  act(() => viewer.root.findByProps({ className: 'image-crop-handle e' }).props.onPointerDown(pointer));
  act(() => viewer.root.findByProps({ className: 'image-crop-layer' }).props.onPointerMove({ ...pointer, clientX: 20 }));
  expect(cropBox.props.style.width).toBeCloseTo(initialWidth + 20);

  let resolveCopy!: (value: { id: number; name: string; ext: string }) => void;
  mocks.saveCroppedImageCopy.mockReturnValue(new Promise(resolve => { resolveCopy = resolve; }));
  const save = () => viewer.root.findByProps({ 'aria-label': '保存裁剪副本' });
  const cancel = () => viewer.root.findByProps({ 'aria-label': '取消裁剪' });
  await act(async () => { void save().props.onClick(); });
  expect(save().props.disabled).toBe(true);
  expect(cancel().props.disabled).toBe(true);
  expect(mocks.saveCroppedImageCopy).toHaveBeenCalledWith(expect.objectContaining({
    beforeNodeId: 41,
    sourceFileName: '封面.heic',
    selection: expect.objectContaining({ width: cropBox.props.style.width }),
  }));
  act(() => viewer.update(gallery(true, 'en-US')));
  const englishSave = viewer.root.findByProps({ 'aria-label': 'Save cropped copy' });
  expect(englishSave.props.disabled).toBe(true);
  expect(englishSave.props.loading).toBe(true);
  await act(async () => resolveCopy({ id: 42, name: '封面 副本', ext: 'png' }));
  expect(viewer.root.findAllByProps({ className: 'image-crop-box' })).toHaveLength(0);
  expect(mocks.toastSuccess).toHaveBeenCalledWith('Cropped copy saved');
  act(() => viewer.update(gallery()));
  expect(viewer.root.findByProps({ className: 'gallery-detail-image' }).props.alt).toBe('封面.heic');
  act(() => viewer.root.findByProps({ 'aria-label': '返回图集' }).props.onClick());
  expect(viewer.root.findAllByProps({ className: 'gallery-card' }).map(card => card.props.title))
    .toEqual(['封面 副本.png', '封面.heic']);
});

function scrollImage(input: WheelEventInit) {
  const event = Object.assign(new Event('wheel', { cancelable: true }), {
    deltaMode: 0, deltaX: 0, deltaY: 0, clientX: 240, clientY: 180, ...input,
  });
  act(() => { imageStage.dispatchEvent(event); });
  return event;
}

it('pans a zoomed image without changing scale and releases the wheel listener when leaving detail', async () => {
  expect(scrollImage({ deltaY: 18 }).defaultPrevented).toBe(false);
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  const image = viewer.root.findByProps({ className: 'gallery-detail-image' });
  act(() => image.props.onLoad({ currentTarget: { naturalWidth: 480, naturalHeight: 360 } }));

  expect(scrollImage({ metaKey: true, deltaY: -20 }).defaultPrevented).toBe(true);
  expect(image.props.style['--preview-image-scale']).toBeCloseTo(Math.exp(0.2));
  expect(viewer.root.findByProps({ 'aria-label': '重置视图' })).toBeDefined();
  scrollImage({ deltaX: 12, deltaY: 18 });
  const panned = image.props.style.transform;
  expect(panned).toContain('translate(-12px, -18px)');
  expect(image.props.style['--preview-image-scale']).toBeCloseTo(Math.exp(0.2));

  startCrop();
  expect(viewer.root.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  expect(scrollImage({ ctrlKey: true, deltaY: -20 }).defaultPrevented).toBe(true);
  scrollImage({ deltaY: 10 });
  expect(image.props.style.transform).toBe(panned);
  act(() => viewer.root.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
  act(() => viewer.root.findByProps({ 'aria-label': '返回图集' }).props.onClick());
  expect(scrollImage({ deltaY: 18 }).defaultPrevented).toBe(false);
});

it('pans both ways when a zoomed image overflows vertically and still fits horizontally', async () => {
  const width = 680;
  const height = 360;
  Object.assign(imageStage, {
    clientWidth: width,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: width, bottom: height, width, height }),
  });
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  const image = viewer.root.findByProps({ className: 'gallery-detail-image' });
  act(() => image.props.onLoad({ currentTarget: { naturalWidth: 480, naturalHeight: 360 } }));

  scrollImage({ deltaX: 24 });
  expect(image.props.style.transform).toContain('translate(0px, 0px)');
  scrollImage({ ctrlKey: true, clientX: width / 2, deltaY: -20 });
  scrollImage({ deltaX: 24 });
  expect(image.props.style.transform).toContain('translate(-24px, 0px)');

  const limit = (width - 480 * Math.exp(0.2)) / 2;
  scrollImage({ deltaX: 300 });
  expect(image.props.style.transform).toContain(`translate(${-limit}px, 0px)`);
  scrollImage({ deltaX: -300 });
  expect(image.props.style.transform).toContain(`translate(${limit}px, 0px)`);
  expect(image.props.style['--preview-image-scale']).toBeCloseTo(Math.exp(0.2));
});
