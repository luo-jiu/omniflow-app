import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { getTranslator, type AppLocale } from '../../src/shared/i18n';
import type {
  SystemVideoWindowCommandPayload,
  SystemVideoWindowCopy,
  SystemVideoWindowInitPayload,
  SystemVideoWindowOpenPayload,
  SystemVideoWindowStatePayload,
} from './systemVideoWindowTypes';

type SystemVideoWindowControllerOptions = {
  getMainWindow: () => BrowserWindow | null;
  getLocale?: () => AppLocale;
  onCreate?: (window: BrowserWindow) => void;
  preloadPath: string;
  rendererDist: string;
  devServerUrl?: string;
};

export type SystemVideoWindowController = {
  open: (payload: SystemVideoWindowOpenPayload) => Promise<boolean>;
  close: () => boolean;
  sendCommand: (payload: SystemVideoWindowCommandPayload) => boolean;
  changeTrack: (from: Electron.WebContents, direction: 'previous' | 'next') => void;
  markReady: (fromWebContents: Electron.WebContents) => void;
  updateState: (payload: SystemVideoWindowStatePayload) => void;
  refreshLanguage: () => void;
  destroy: () => void;
};

const DEFAULT_WIDTH = 560;
const DEFAULT_HEIGHT = 360;
const MIN_WIDTH = 360;
const MIN_HEIGHT = 240;
const READY_TIMEOUT_MS = 3000;

export function createSystemVideoWindowController(
  options: SystemVideoWindowControllerOptions,
): SystemVideoWindowController {
  let videoWin: BrowserWindow | null = null;
  let readyPromise: Promise<boolean> | null = null;
  let settleReady: ((ready: boolean) => void) | null = null;
  let lastState: SystemVideoWindowStatePayload | null = null;
  let videoTitle = '';

  function getCopy(): SystemVideoWindowCopy {
    const t = getTranslator(options.getLocale?.());
    return { title: videoTitle || t('media.video.title'), closeLabel: t('media.video.close') };
  }

  function refreshLanguage() {
    if (!videoWin || videoWin.isDestroyed() || !lastState) return;
    const copy = getCopy();
    videoWin.setTitle(copy.title);
    videoWin.webContents.send('system-video-window:host:copy', copy);
  }

  function ensureCreated(): BrowserWindow {
    if (videoWin && !videoWin.isDestroyed()) {
      return videoWin;
    }

    const mainWindow = options.getMainWindow();
    const mainBounds = mainWindow && !mainWindow.isDestroyed()
      ? mainWindow.getBounds()
      : screen.getPrimaryDisplay().workArea;
    const x = Math.round(mainBounds.x + mainBounds.width - DEFAULT_WIDTH - 48);
    const y = Math.round(mainBounds.y + mainBounds.height - DEFAULT_HEIGHT - 48);

    const win = new BrowserWindow({
      x,
      y,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      frame: false,
      show: false,
      alwaysOnTop: true,
      skipTaskbar: false,
      backgroundColor: '#08090b',
      autoHideMenuBar: true,
      webPreferences: {
        preload: options.preloadPath,
        devTools: true,
      },
    });

    videoWin = win;
    options.onCreate?.(win);
    readyPromise = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => failStartup(), READY_TIMEOUT_MS);
      settleReady = (ready) => {
        clearTimeout(timer);
        settleReady = null;
        resolve(ready);
      };
    });

    function failStartup() {
      if (videoWin !== win || !settleReady) return;
      settleReady(false);
      if (!win.isDestroyed()) win.destroy();
    }

    win.webContents.on('render-process-gone', (_event, details) => {
      console.error('[system-video-window] render-process-gone', details);
      if (!win.isDestroyed()) win.destroy();
    });
    win.webContents.on('preload-error', failStartup);
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    win.on('closed', () => {
      if (videoWin !== win) return;
      settleReady?.(false);
      videoWin = null;
      readyPromise = null;
      const state = lastState;
      lastState = null;
      const main = options.getMainWindow();
      if (state && main && !main.isDestroyed()) {
        main.webContents.send('system-video-window:closed', state);
      }
    });

    const loading = options.devServerUrl
      ? win.loadURL(new URL('system-video.html', options.devServerUrl.replace(/\/?$/, '/')).href)
      : win.loadFile(path.join(options.rendererDist, 'system-video.html'));
    void loading.catch(failStartup);
    return win;
  }

  async function open(payload: SystemVideoWindowOpenPayload) {
    const win = ensureCreated();
    const ready = await readyPromise;
    if (!ready || win !== videoWin || win.isDestroyed()) return false;
    lastState = {
      currentTime: payload.currentTime,
      duration: payload.duration ?? 0,
      isPlaying: payload.isPlaying,
      volume: payload.volume,
      muted: payload.muted,
      ended: false,
    };
    videoTitle = payload.title;
    const copy = getCopy();
    const init: SystemVideoWindowInitPayload = { ...payload, copy };
    win.setTitle(copy.title);
    win.webContents.send('system-video-window:host:init', init);
    if (!win.isVisible()) {
      win.show();
    }
    win.focus();
    return true;
  }

  function close() {
    if (!videoWin || videoWin.isDestroyed()) return false;
    videoWin.close();
    return true;
  }

  function sendCommand(payload: SystemVideoWindowCommandPayload) {
    if (!videoWin || videoWin.isDestroyed()) return false;
    videoWin.webContents.send('system-video-window:host:command', payload);
    return true;
  }

  function changeTrack(from: Electron.WebContents, direction: 'previous' | 'next') {
    if (!videoWin || videoWin.isDestroyed() || from !== videoWin.webContents) return;
    const main = options.getMainWindow();
    if (main && !main.isDestroyed() && (direction === 'previous' || direction === 'next')) {
      main.webContents.send('system-video-window:track', direction);
    }
  }

  function markReady(fromWebContents: Electron.WebContents) {
    if (!videoWin || videoWin.isDestroyed()) return;
    if (fromWebContents !== videoWin.webContents) return;
    settleReady?.(true);
  }

  function updateState(payload: SystemVideoWindowStatePayload) {
    lastState = payload;
    const main = options.getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('system-video-window:state', payload);
    }
  }

  function destroy() {
    settleReady?.(false);
    if (videoWin && !videoWin.isDestroyed()) {
      videoWin.destroy();
    }
    videoWin = null;
    readyPromise = null;
    lastState = null;
  }

  return {
    open,
    close,
    sendCommand,
    changeTrack,
    markReady,
    updateState,
    refreshLanguage,
    destroy,
  };
}
