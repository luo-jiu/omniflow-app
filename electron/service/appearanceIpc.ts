import type { WindowIpcBindings } from './workspaceWindowServices';
import { ipcMain, nativeTheme, type BrowserWindow, type WebContents } from 'electron';
import { validateThemeView, type ThemeView } from '../../src/features/appearance/theme-view';
import { workspaceShell } from '../../src/shells/registry';
import { updateMainWindowToolbarInset } from '../platform';
import { applyMainWindowAppearanceBackground } from './mainWindowBackground';

export function registerAppearanceIpc(options: { getMainWindow: () => BrowserWindow | null; getOverlayWindow: () => BrowserWindow | null; extraOverlays?: () => BrowserWindow[] }, ipc: WindowIpcBindings = ipcMain) {
  let snapshot: ThemeView | null = null;
  let owner: WebContents | null = null;
  let claimedEpoch: string | null = null;
  const overlays = () => [options.getOverlayWindow(), ...(options.extraOverlays?.() ?? [])].filter((win): win is BrowserWindow => !!win && !win.isDestroyed());
  const trusted = (sender: WebContents) => sender === options.getMainWindow()?.webContents || overlays().some(win => sender === win.webContents);
  ipc.handle('appearance:claim', (event, epoch: unknown) => {
    if (event.sender !== options.getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame || typeof epoch !== 'string' || !epoch.trim() || epoch.length > 128) return false;
    if (owner !== event.sender) {
      owner = event.sender;
      event.sender.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => { if (isMainFrame && !inPlace) { snapshot = null; claimedEpoch = null; } });
      event.sender.once('destroyed', () => { snapshot = null; owner = null; claimedEpoch = null; });
    }
    if (claimedEpoch !== epoch) { snapshot = null; claimedEpoch = epoch; }
    return true;
  });
  ipc.handle('appearance:get', event => event.senderFrame === event.sender.mainFrame && trusted(event.sender) ? snapshot : null);
  ipc.handle('appearance:publish', (event, input: unknown) => {
    const main = options.getMainWindow();
    if (!main || event.sender !== main.webContents || event.senderFrame !== event.sender.mainFrame) return false;
    const next = validateThemeView(input);
    if (!next || next.ownerEpoch !== claimedEpoch) return false;
    if (snapshot && (snapshot.ownerEpoch !== next.ownerEpoch || snapshot.revision >= next.revision)) return false;
    if (snapshot?.shellId !== next.shellId) updateMainWindowToolbarInset(main, workspaceShell(next.shellId).toolbarInset);
    snapshot = next;
    nativeTheme.themeSource = next.source;
    applyMainWindowAppearanceBackground(main, next.colors['surface.app']);
    for (const overlay of overlays()) overlay.webContents.send('appearance:changed', next);
    return true;
  });
  // Main consumers read the same validated cache; no second theme owner or IPC.
  return Object.freeze({ getAccentColor: (): string | undefined => snapshot?.colors['accent.default'] });
}
