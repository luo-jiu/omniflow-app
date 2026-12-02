import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type {
  OverlayDismissFromMainPayload,
  OverlaySpec,
  OverlayUpdatePayload,
} from './overlayWindowTypes';

type OverlayWindowControllerOptions = {
  getMainWindow: () => BrowserWindow | null;
  onCreate?: (window: BrowserWindow) => void;
  preloadPath: string;
  rendererDist: string;
  devServerUrl: string | undefined;
};

export type OverlayWindowController = {
  ensureReady: () => Promise<void>;
  markReady: (fromWebContents: Electron.WebContents) => void;
  getWindow: () => BrowserWindow | null;
  showSpec: (spec: OverlaySpec) => void;
  updateSpec: (payload: OverlayUpdatePayload) => void;
  dismissSpec: (payload: OverlayDismissFromMainPayload) => void;
  setClickThrough: (ignore: boolean) => void;
  hideIdle: () => void;
  restoreActive: () => void;
  syncBoundsFromMain: () => void;
  destroy: () => void;
};

export function createOverlayWindowController(
  options: OverlayWindowControllerOptions,
): OverlayWindowController {
  let overlayWin: BrowserWindow | null = null;
  let readyPromise: Promise<void> | null = null;
  let readyResolve: (() => void) | null = null;
  let boundsSyncScheduled = false;
  let screenListenerAttached = false;
  let activeSpec: OverlaySpec | null = null;
  let restoreScheduled = false;

  function ensureCreated(): BrowserWindow | null {
    if (overlayWin && !overlayWin.isDestroyed()) {
      return overlayWin;
    }
    const mainWindow = options.getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      return null;
    }

    if (!screenListenerAttached) {
      // Attach lazily: `screen` module is only accessible after app 'ready'
      screen.on('display-metrics-changed', syncBoundsFromMain);
      screenListenerAttached = true;
    }

    const win = new BrowserWindow({
      parent: mainWindow,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      skipTaskbar: true,
      hasShadow: false,
      focusable: true,
      show: false,
      backgroundColor: '#00000000',
      acceptFirstMouse: true,
      webPreferences: {
        preload: options.preloadPath,
        devTools: true,
      },
    });

    overlayWin = win;
    options.onCreate?.(win);
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setContentBounds(mainWindow.getContentBounds());

    readyPromise = new Promise<void>((resolve) => {
      readyResolve = resolve;
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      console.error('[overlay] render-process-gone', details);
    });

    if (options.devServerUrl) {
      const url = options.devServerUrl.replace(/\/$/, '') + '/overlay.html';
      void win.loadURL(url);
    } else {
      void win.loadFile(path.join(options.rendererDist, 'overlay.html'));
    }

    win.on('closed', () => {
      if (overlayWin === win) {
        overlayWin = null;
        readyPromise = null;
        readyResolve = null;
      }
    });

    return win;
  }

  async function ensureReady() {
    const win = ensureCreated();
    if (!win) return;
    if (readyPromise) await readyPromise;
  }

  function markReady(fromWebContents: Electron.WebContents) {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    if (fromWebContents !== overlayWin.webContents) return;
    if (readyResolve) {
      const resolve = readyResolve;
      readyResolve = null;
      resolve();
    }
  }

  function syncBoundsFromMain() {
    if (boundsSyncScheduled) return;
    boundsSyncScheduled = true;
    setImmediate(() => {
      boundsSyncScheduled = false;
      if (!overlayWin || overlayWin.isDestroyed()) return;
      const mainWindow = options.getMainWindow();
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        overlayWin.setContentBounds(mainWindow.getContentBounds());
      } catch {
        // ignore transient bounds errors (e.g. during fullscreen transition)
      }
    });
  }

  function showSpec(spec: OverlaySpec) {
    activeSpec = spec;
    const win = ensureCreated();
    if (!win) return;
    void (async () => {
      await ensureReady();
      if (!overlayWin || overlayWin.isDestroyed() || activeSpec !== spec) return;
      syncBoundsFromMain();
      overlayWin.setIgnoreMouseEvents(false);
      if (!overlayWin.isVisible()) {
        overlayWin.show();
      }
      overlayWin.webContents.send('overlay:host:show', spec);
      overlayWin.focus();
    })();
  }

  function dismissSpec(payload: OverlayDismissFromMainPayload) {
    if (activeSpec?.requestId === payload.requestId) activeSpec = null;
    if (!overlayWin || overlayWin.isDestroyed()) return;
    overlayWin.webContents.send('overlay:host:dismiss-from-main', payload);
  }

  function updateSpec(payload: OverlayUpdatePayload) {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    void (async () => {
      await ensureReady();
      if (!overlayWin || overlayWin.isDestroyed()) return;
      overlayWin.webContents.send('overlay:host:update', payload);
    })();
  }

  function setClickThrough(ignore: boolean) {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    if (ignore) {
      overlayWin.setIgnoreMouseEvents(true, { forward: true });
      const mainWindow = options.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
      }
    } else {
      overlayWin.setIgnoreMouseEvents(false);
    }
  }

  function hideIdle() {
    activeSpec = null;
    // Hide the overlay window entirely when no pending requests, so it stops
    // intercepting drag/drop events from macOS (setIgnoreMouseEvents does not
    // reliably pass drag events through a visible transparent window).
    if (!overlayWin || overlayWin.isDestroyed()) return;
    if (overlayWin.isVisible()) {
      overlayWin.hide();
    }
  }

  function restoreActive() {
    if (restoreScheduled) return;
    restoreScheduled = true;
    setImmediate(() => {
      restoreScheduled = false;
      const mainWindow = options.getMainWindow();
      if (!activeSpec || !overlayWin || overlayWin.isDestroyed()
        || !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()
        || mainWindow.isMinimized() || !mainWindow.isFocused()) return;
      syncBoundsFromMain();
      overlayWin.setIgnoreMouseEvents(false);
      if (!overlayWin.isVisible()) overlayWin.show();
      overlayWin.moveTop();
      overlayWin.focus();
    });
  }

  function destroy() {
    if (screenListenerAttached) screen.off('display-metrics-changed', syncBoundsFromMain);
    screenListenerAttached = false;
    activeSpec = null;
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.destroy();
    }
    overlayWin = null;
    readyPromise = null;
  }

  return {
    ensureReady,
    markReady,
    getWindow: () => overlayWin,
    showSpec,
    updateSpec,
    dismissSpec,
    setClickThrough,
    hideIdle,
    restoreActive,
    syncBoundsFromMain,
    destroy,
  };
}
