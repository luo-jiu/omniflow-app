import { EventEmitter } from 'node:events';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSystemVideoWindowController } from './systemVideoWindowController';
import type { SystemVideoWindowOpenPayload } from './systemVideoWindowTypes';
import type { AppLocale } from '../../src/shared/i18n/locale';

const HOST_PAGE = 'system-video.html';
const RENDERER_DIST = '/renderer';
const VIDEO: SystemVideoWindowOpenPayload = {
  src: 'http://127.0.0.1:9000/example.mp4',
  title: '示例视频',
  currentTime: 12,
  duration: 45,
  isPlaying: true,
  volume: 0.8,
  muted: false,
};

class FakeVideoWindow extends EventEmitter {
  private destroyed = false;
  private visible = false;

  webContents = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
  });
  loadURL = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
  loadFile = vi.fn<(file: string) => Promise<void>>().mockResolvedValue(undefined);
  setTitle = vi.fn();
  show = vi.fn(() => { this.visible = true; });
  focus = vi.fn();
  isVisible = () => this.visible;
  isDestroyed = () => this.destroyed;
  destroy = () => {
    this.destroyed = true;
    this.emit('closed');
  };
  close = this.destroy;

  constructor() {
    super();
    if (mocks.loadError) this.loadFile.mockRejectedValueOnce(mocks.loadError);
    mocks.windows.push(this);
  }
}

const mocks = vi.hoisted(() => ({
  windows: [] as FakeVideoWindow[],
  loadError: null as Error | null,
}));

vi.mock('electron', () => ({
  BrowserWindow: function () { return new FakeVideoWindow(); },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1280, height: 800 } }) },
}));

function setup(devServerUrl?: string, getLocale?: () => AppLocale) {
  return createSystemVideoWindowController({
    getMainWindow: () => null,
    getLocale,
    preloadPath: '/preload.cjs',
    rendererDist: RENDERER_DIST,
    devServerUrl,
  });
}

function expectNeverShown(window: FakeVideoWindow) {
  expect(window.show).not.toHaveBeenCalled();
  expect(window.focus).not.toHaveBeenCalled();
  expect(window.webContents.send).not.toHaveBeenCalled();
}

afterEach(() => {
  for (const window of mocks.windows) {
    if (!window.isDestroyed()) window.destroy();
  }
  mocks.windows.length = 0;
  mocks.loadError = null;
  vi.useRealTimers();
});

describe('system video window', () => {
  it.each([undefined, 'http://localhost:8849/'])('loads the app-owned video page for dev server %s', async (devServerUrl) => {
    const controller = setup(devServerUrl);
    const opened = controller.open(VIDEO);
    const [window] = mocks.windows;
    if (devServerUrl) {
      expect(window.loadURL.mock.calls).toEqual([[new URL(HOST_PAGE, devServerUrl).href]]);
      expect(window.loadFile).not.toHaveBeenCalled();
    } else {
      expect(window.loadFile.mock.calls).toEqual([[path.join(RENDERER_DIST, HOST_PAGE)]]);
      expect(window.loadURL).not.toHaveBeenCalled();
    }
    expectNeverShown(window);

    controller.markReady(window.webContents as unknown as Electron.WebContents);

    await expect(opened).resolves.toBe(true);
    expect(window.webContents.send.mock.calls).toEqual([['system-video-window:host:init', { ...VIDEO, copy: { title: VIDEO.title, closeLabel: '关闭' } }]]);
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
  });

  it.each(['', '视频'])('updates the close name and preserves a supplied title on a live language change: %j', async title => {
    let locale: AppLocale = 'zh-CN';
    const controller = setup(undefined, () => locale);
    const opening = controller.open({ ...VIDEO, title });
    const [window] = mocks.windows;
    controller.markReady(window.webContents as unknown as Electron.WebContents);
    await expect(opening).resolves.toBe(true);
    expect(window.setTitle).toHaveBeenLastCalledWith('视频');

    locale = 'en-US';
    controller.refreshLanguage();
    expect(window.setTitle).toHaveBeenLastCalledWith(title || 'Video');
    expect(window.webContents.send.mock.calls).toEqual([
      ['system-video-window:host:init', { ...VIDEO, title, copy: { title: '视频', closeLabel: '关闭' } }],
      ['system-video-window:host:copy', { title: title || 'Video', closeLabel: 'Close' }],
    ]);
    expect(window.show).toHaveBeenCalledOnce();
  });

  it('returns false and releases the window when its page fails to load', async () => {
    mocks.loadError = new Error('simulated page load failure');
    const controller = setup();
    const opened = controller.open(VIDEO);
    const [window] = mocks.windows;

    await expect(opened).resolves.toBe(false);
    expect(window.isDestroyed()).toBe(true);
    expectNeverShown(window);
  });

  it('settles an early close and waits for the replacement window on retry', async () => {
    const controller = setup();
    const opened = controller.open(VIDEO);
    const [closedWindow] = mocks.windows;
    expect(controller.close()).toBe(true);
    await expect(opened).resolves.toBe(false);
    expectNeverShown(closedWindow);

    const retried = controller.open(VIDEO);
    const [, window] = mocks.windows;
    controller.markReady(closedWindow.webContents as unknown as Electron.WebContents);
    await new Promise<void>(resolve => setImmediate(resolve));
    expectNeverShown(window);

    controller.markReady(window.webContents as unknown as Electron.WebContents);
    await expect(retried).resolves.toBe(true);
    expect(window.show).toHaveBeenCalledOnce();
  });

  it('returns false and releases the window if the video host never becomes ready', async () => {
    vi.useFakeTimers();
    const controller = setup();
    const opened = controller.open(VIDEO);
    const [window] = mocks.windows;

    await vi.advanceTimersByTimeAsync(3_000);

    await expect(opened).resolves.toBe(false);
    expect(window.isDestroyed()).toBe(true);
    expectNeverShown(window);
  });
});
