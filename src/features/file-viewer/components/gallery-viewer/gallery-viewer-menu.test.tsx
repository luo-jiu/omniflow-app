import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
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
  Modal: () => null,
  Spin: () => null,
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
  getChildrenByNodeId: async () => [{ id: 41, name: '封面', ext: 'heic', type: 'file' }],
  getFileLink: mocks.getFileLink,
}));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => ({ notifyRetentionChanged: vi.fn() }) }));
vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({ fetchGalleryThumbnail: async () => null }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({
  floatingVideoService: { getState: () => ({}), subscribe: () => () => undefined },
}));
vi.mock('../../services/image-crop.service', async importOriginal => ({
  ...await importOriginal<typeof import('../../services/image-crop.service')>(),
  saveCroppedImageCopy: mocks.saveCroppedImageCopy,
}));

const previewUrl = 'omniflow-preview://fixture/cover.png';
let viewer: TestRenderer.ReactTestRenderer;
let imageStage: EventTarget;

function gallery(active = true, locale: AppLocale = 'zh-CN') {
  return (
    <I18nProvider locale={locale}>
      <GalleryViewer active={active} accountScope={null} contentRevision={null} folderNodeId={40} libraryId={3} tabId="gallery-test" />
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

function openThumbnailMenu() {
  const thumbnail = viewer.root.findByProps({ className: 'gallery-card' });
  act(() => thumbnail.props.onContextMenu({}));
}

it('downloads the original HEIC node instead of its displayed PNG preview', async () => {
  expect(viewer.root.findByType('img').props.src).toBe(previewUrl);
  const originalUrl = 'https://fixtures.invalid/original.heic';
  mocks.pickDownloadDirectoryFromDesktop.mockResolvedValue({ canceled: false, directoryPath: '/downloads' });
  mocks.getFileLink.mockResolvedValue(originalUrl);

  openThumbnailMenu();
  expect(menuAction('download').label).toBe('下载原文件');
  const originalKeys = (mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).map(item => item.key);
  act(() => viewer.update(gallery(true, 'en-US')));
  openThumbnailMenu();
  expect((mocks.openMenu.mock.lastCall?.[1] as ViewerMenuItem[]).map(item => item.key)).toEqual(originalKeys);
  expect(menuAction('preview').label).toBe('Preview in gallery');
  expect(menuAction('download').label).toBe('Download original file');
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
  expect(menuAction('download').label).toBe('下载原文件');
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

it('uses the existing image actions and disables cropping until the image is ready and unrotated', async () => {
  openThumbnailMenu();
  await act(async () => { await menuAction('preview').onClick(); });
  const image = () => viewer.root.findByProps({ className: 'gallery-detail-image' });
  const openDetailMenu = () => {
    const stage = viewer.root.findByProps({ className: 'gallery-detail-stage image ' });
    act(() => stage.props.onContextMenu({}));
  };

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

it('renders preview actions below the media and returns to the grid from that footer', async () => {
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  const detail = viewer.root.findByProps({ className: 'gallery-detail' });
  const [media, footer] = detail.children as TestRenderer.ReactTestInstance[];
  expect(media.props.className).toBe('gallery-media-viewport');
  expect(footer.type).toBe('footer');
  expect(footer.findByProps({ title: '缩放 100%' })).toBeDefined();
  expect(footer.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  act(() => footer.findByProps({ 'aria-label': '顺时针旋转 90°' }).props.onClick());
  expect(media.findByProps({ className: 'gallery-detail-image' }).props.style.transform).toContain('rotate(90deg)');
  act(() => footer.findByProps({ 'aria-label': '重置视图' }).props.onClick());
  expect(media.findByProps({ className: 'gallery-detail-image' }).props.style.transform).toContain('rotate(0deg)');
  expect(footer.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  act(() => media.findByProps({ className: 'gallery-detail-image' }).props.onLoad({
    currentTarget: { naturalWidth: 480, naturalHeight: 360 },
  }));
  act(() => footer.findByProps({ 'aria-label': '裁剪为副本' }).props.onClick());
  expect(detail.props['data-cropping']).toBe(true);
  expect(media.findAllByProps({ className: 'image-crop-toolbar' })).toHaveLength(0);
  expect(media.findAllByProps({ className: 'image-crop-box' })).toHaveLength(1);
  expect(footer.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  act(() => footer.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
  expect(detail.props['data-cropping']).toBeUndefined();
  expect(media.findAllByProps({ className: 'image-crop-box' })).toHaveLength(0);
  expect(footer.findByProps({ title: '缩放 100%' })).toBeDefined();
  act(() => footer.findByProps({ className: 'gallery-tool-button gallery-back-button' }).props.onClick());
  expect(viewer.root.findByProps({ className: 'gallery-grid-wrap' })).toBeDefined();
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
  const footer = viewer.root.findByType('footer');
  expect(footer.findAllByProps({ className: 'gallery-tool-button gallery-back-button' })).toHaveLength(0);
  expect(footer.findByProps({ title: '图集位置' })).toBeDefined();

  act(() => viewer.root.findByProps({ className: 'gallery-detail-image' }).props.onLoad({
    currentTarget: { naturalWidth: 480, naturalHeight: 360 },
  }));
  act(() => footer.findByProps({ 'aria-label': '裁剪为副本' }).props.onClick());
  expect(registeredAction()).toMatchObject({ tabId: 'gallery-test', disabled: true });
  act(() => footer.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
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

it('saves the adjusted selection from the footer and locks the controls until the copy completes', async () => {
  await act(async () => viewer.root.findByProps({ className: 'gallery-card' }).props.onClick());
  act(() => viewer.root.findByProps({ className: 'gallery-detail-image' }).props.onLoad({
    currentTarget: { naturalWidth: 480, naturalHeight: 360 },
  }));
  const footer = viewer.root.findByType('footer');
  act(() => footer.findByProps({ 'aria-label': '裁剪为副本' }).props.onClick());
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
  const save = () => footer.findByProps({ 'aria-label': '保存裁剪副本' });
  const cancel = () => footer.findByProps({ 'aria-label': '取消裁剪' });
  await act(async () => { void save().props.onClick(); });
  expect(save().props.disabled).toBe(true);
  expect(cancel().props.disabled).toBe(true);
  expect(mocks.saveCroppedImageCopy).toHaveBeenCalledWith(expect.objectContaining({
    beforeNodeId: 41,
    sourceFileName: '封面.heic',
    selection: expect.objectContaining({ width: cropBox.props.style.width }),
  }));
  act(() => viewer.update(gallery(true, 'en-US')));
  const englishSave = footer.findByProps({ 'aria-label': 'Save cropped copy' });
  expect(englishSave.props.disabled).toBe(true);
  expect(englishSave.props.children[1]).toBe('Saving…');
  await act(async () => resolveCopy({ id: 42, name: '封面 副本', ext: 'png' }));
  expect(viewer.root.findAllByProps({ className: 'image-crop-box' })).toHaveLength(0);
  expect(mocks.toastSuccess).toHaveBeenCalledWith('Cropped copy saved');
  act(() => viewer.update(gallery()));
  expect(footer.findByProps({ title: '图集位置' }).props.children.join('')).toBe('2 / 2');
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
  const footer = viewer.root.findByType('footer');
  expect(footer.findByProps({ title: '缩放 122%' })).toBeDefined();
  scrollImage({ deltaX: 12, deltaY: 18 });
  const panned = image.props.style.transform;
  expect(panned).toContain('translate(-12px, -18px)');
  expect(footer.findByProps({ title: '缩放 122%' })).toBeDefined();

  act(() => footer.findByProps({ 'aria-label': '裁剪为副本' }).props.onClick());
  expect(scrollImage({ ctrlKey: true, deltaY: -20 }).defaultPrevented).toBe(true);
  scrollImage({ deltaY: 10 });
  expect(image.props.style.transform).toBe(panned);
  act(() => footer.findByProps({ 'aria-label': '取消裁剪' }).props.onClick());
  act(() => footer.findByProps({ className: 'gallery-tool-button gallery-back-button' }).props.onClick());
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
  expect(viewer.root.findByProps({ title: '缩放 122%' })).toBeDefined();
});
