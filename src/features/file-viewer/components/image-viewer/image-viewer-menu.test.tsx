import { I18nProvider } from '@/shared/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import TestRenderer, { act } from 'react-test-renderer';
import { ServerStyleSheet } from 'styled-components';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useViewerSession } from '@/features/file-viewer/session';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import ImageViewer from './index';
import { ImageViewerWrapper } from './style';

const mocks = vi.hoisted(() => ({ openNativeMenu: vi.fn(), copy: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: mocks.openNativeMenu }));
vi.mock('@/components/ui/context-menu/viewer-context-menu-fallback', () => ({ default: () => null }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: vi.fn() }));
vi.mock('../image-crop-overlay', () => ({ default: () => null }));

const imageUrl = 'https://fixtures.invalid/photo.png';
const props = { accountScope: null, contentRevision: null, libraryId: 3, nodeId: 42, tabId: 'image-test', url: imageUrl };
let viewer: TestRenderer.ReactTestRenderer;
let imageStage: EventTarget;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('navigator', { clipboard: { writeText: mocks.copy.mockResolvedValue(undefined) } });
  const width = 480;
  const height = 360;
  const getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height });
  imageStage = Object.assign(new EventTarget(), { clientWidth: width, clientHeight: height, getBoundingClientRect });
  act(() => {
    viewer = TestRenderer.create(<ImageViewer {...props} />, {
      createNodeMock: ({ props }) => props.className === 'image-container'
        ? imageStage
        : { naturalWidth: width, naturalHeight: height, offsetWidth: width, offsetHeight: height, getBoundingClientRect },
    });
  });
  act(() => viewer.root.findByType('img').props.onLoad({
    currentTarget: { naturalWidth: width, naturalHeight: height },
  }));
});

afterEach(() => {
  act(() => viewer.unmount());
  vi.unstubAllGlobals();
});

function openMenu() {
  let resolve!: (value: NativeDirectoryMenuResult) => void;
  const result = new Promise<NativeDirectoryMenuResult>(finish => { resolve = finish; });
  const cancel = vi.fn().mockResolvedValue(true);
  mocks.openNativeMenu.mockReturnValueOnce({ result, cancel });
  const viewerSurface = viewer.root.findAllByType('div').find(node => typeof node.props.onContextMenu === 'function');
  act(() => viewerSurface?.props.onContextMenu({
    clientX: 40, clientY: 50, preventDefault: vi.fn(), stopPropagation: vi.fn(),
  }));
  return {
    cancel,
    items: mocks.openNativeMenu.mock.lastCall?.[0]?.items,
    select: (key: string) => act(async () => { resolve({ type: 'action', key }); }),
  };
}

it('assigns a rounded icon to each native action and uses the counterclockwise rotation', async () => {
  const menu = openMenu();
  expect(menu.items).toMatchObject([
    { key: 'reset-view', actionIcon: 'reset-view' },
    { key: 'rotate-left', actionIcon: 'rotate-left' },
    { key: 'crop', actionIcon: 'crop', disabled: false },
    { type: 'divider' },
    { key: 'copy-link', actionIcon: 'link' },
    { key: 'save', actionIcon: 'download', disabled: true },
  ]);
  await menu.select('rotate-left');
  expect(viewer.root.findByType('img').props.style.transform).toContain('rotate(-90deg)');
  const rotatedMenu = openMenu();
  expect(rotatedMenu.items).toContainEqual(expect.objectContaining({ key: 'crop', disabled: true }));
  await rotatedMenu.select('reset-view');
  expect(viewer.root.findByType('img').props.style.transform).toContain('rotate(0deg)');
  await openMenu().select('crop');
  expect(viewer.root.findByProps({ 'data-cropping': true })).toBeDefined();
});

it('cancels an open menu when the image link changes and copies only the current link', async () => {
  const oldMenu = openMenu();
  const newUrl = 'https://fixtures.invalid/new-photo.png';
  act(() => viewer.update(<ImageViewer {...props} url={newUrl} />));
  expect(oldMenu.cancel).toHaveBeenCalledOnce();
  await oldMenu.select('copy-link');
  expect(mocks.copy).not.toHaveBeenCalled();
  await openMenu().select('copy-link');
  expect(mocks.copy).toHaveBeenCalledOnce();
  expect(mocks.copy).toHaveBeenCalledWith(newUrl);
});

function scrollImage(input: WheelEventInit) {
  const event = Object.assign(new Event('wheel', { cancelable: true }), {
    deltaMode: 0, deltaX: 0, deltaY: 0, clientX: 300, clientY: 210, ...input,
  });
  act(() => { imageStage.dispatchEvent(event); });
  return event;
}

function readTransform() {
  const transform: string = viewer.root.findByType('img').props.style.transform;
  const match = /^translate\(([^,]+)px, ([^)]+)px\) scale\(([^)]+)\)/.exec(transform);
  if (!match) throw new Error(`Unexpected image transform: ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) };
}

it('bounds the image to the preview even before its dimensions are known', () => {
  const sheet = new ServerStyleSheet();
  try {
    renderToStaticMarkup(sheet.collectStyles(<ImageViewerWrapper />));
    const css = sheet.getStyleTags();
    const imageRules = /\.viewer-image\{([^}]*)\}/.exec(css)?.[1];
    expect(css).toMatch(/\.image-container\{[^}]*container-type:size/);
    expect(imageRules).toContain('max-width:100%');
    expect(imageRules).toContain('max-height:100%');
    expect(imageRules).not.toContain('will-change:transform');
  } finally {
    sheet.seal();
  }
});

it('fits the original large image in layout and zooms relative to its fitted width', () => {
  const largeUrl = 'https://fixtures.invalid/large-photo.png';
  act(() => viewer.update(<ImageViewer {...props} url={largeUrl} />));
  const image = viewer.root.findByType('img');
  expect(image.props.src).toBe(largeUrl);
  act(() => image.props.onLoad({ currentTarget: { naturalWidth: 9600, naturalHeight: 6400 } }));
  expect(image.props.src).toBe(largeUrl);
  expect(image.props.style.width).toBe('min(100cqw, 150cqh)');
  expect(readTransform()).toEqual({ x: 0, y: 0, scale: 1 });

  scrollImage({ ctrlKey: true, deltaY: -20 });
  const zoom = readTransform().scale;
  expect(zoom).toBeCloseTo(Math.exp(0.2));
  scrollImage({ deltaX: 10000 });
  expect(readTransform().x).toBeCloseTo(-480 * (zoom - 1) / 2);
  expect(image.props.style.width).toBe('min(100cqw, 150cqh)');
});

it('restores a saved zoom, pan, and rotation when the original image finishes loading', () => {
  act(() => viewer.update(<ImageViewer {...props} url="https://fixtures.invalid/restored.png" />));
  const adapter = vi.mocked(useViewerSession).mock.lastCall![0].adapter;
  const snapshot = { zoom: 2, offsetRatioX: 0.25, offsetRatioY: -0.1, offsetX: 120, offsetY: -36, rotateSteps: 1 };
  act(() => adapter.restore(snapshot));
  const image = viewer.root.findByType('img');
  act(() => image.props.onLoad({ currentTarget: { naturalWidth: 9600, naturalHeight: 6400 } }));
  expect(readTransform()).toEqual({ x: 120, y: -36, scale: 2 });
  expect(image.props.style.transform).toContain('rotate(-90deg)');
  expect(adapter.capture()).toEqual(snapshot);
});

it('pans on plain wheel input, pinches around the pointer, and preserves held drag', () => {
  const resetButton = () => viewer.root.findAllByType('button').find(button => button.props['aria-label'] === '重置视图');
  expect(resetButton()).toBeUndefined();
  expect(scrollImage({ deltaX: 12, deltaY: 18 }).defaultPrevented).toBe(true);
  expect(readTransform()).toEqual({ x: 0, y: 0, scale: 1 });

  expect(scrollImage({ ctrlKey: true, deltaY: -20 }).defaultPrevented).toBe(true);
  const pinched = readTransform();
  expect(pinched.scale).toBeCloseTo(Math.exp(0.2));
  expect(viewer.root.findByType('img').props.style['--preview-image-scale']).toBe(pinched.scale);
  expect(pinched.x).toBeCloseTo(60 * (1 - pinched.scale));
  expect(pinched.y).toBeCloseTo(30 * (1 - pinched.scale));

  scrollImage({ deltaX: 12, deltaY: 18 });
  const panned = readTransform();
  expect(panned.scale).toBe(pinched.scale);
  expect(panned.x).toBeCloseTo(pinched.x - 12);
  expect(panned.y).toBeCloseTo(pinched.y - 18);

  const stage = viewer.root.findByProps({ className: 'image-container' });
  act(() => stage.props.onMouseDown({ button: 0, clientX: 300, clientY: 210, preventDefault: vi.fn() }));
  act(() => stage.props.onMouseMove({ clientX: 310, clientY: 215 }));
  act(() => stage.props.onMouseUp());
  const dragged = readTransform();
  expect(dragged.scale).toBe(panned.scale);
  expect(dragged.x).toBeCloseTo(panned.x + 10);
  expect(dragged.y).toBeCloseTo(panned.y + 5);
  act(() => resetButton()!.props.onClick());
  expect(readTransform()).toEqual({ x: 0, y: 0, scale: 1 });
  expect(resetButton()).toBeUndefined();
});

it('keeps the pointer on the same image pixel while the fitted image grows through the viewport width', () => {
  Object.assign(imageStage, { clientWidth: 600,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 360 }) });
  for (let n = 0; n < 3; n++) {
    scrollImage({ ctrlKey: true, clientX: 400, deltaY: -10 });
    const { x, scale } = readTransform();
    expect((100 - x) / scale).toBeCloseTo(100);
  }
});

it('uses English menu labels with the original actions and updates a visible load error', async () => {
  const imageName = '测试图片.png';
  const render = (locale: 'zh-CN' | 'en-US') => <I18nProvider locale={locale}>
    <ImageViewer {...props} fileName={imageName} />
  </I18nProvider>;
  act(() => viewer.update(render('en-US')));
  expect(viewer.root.findByType('img').props.alt).toBe(imageName);
  const menu = openMenu();
  expect(menu.items).toContainEqual(expect.objectContaining({ key: 'copy-link', label: 'Copy link' }));
  await menu.select('copy-link');
  expect(mocks.copy).toHaveBeenCalledWith(imageUrl);

  act(() => viewer.root.findByType('img').props.onError());
  expect(viewer.root.findByProps({ role: 'alert' }).children).toEqual(['Could not display the image']);
  act(() => viewer.update(render('zh-CN')));
  expect(viewer.root.findByProps({ role: 'alert' }).children).toEqual(['无法预览图片']);
});
