import { ipcMain, Menu, type BrowserWindow, type IpcMainInvokeEvent, type MenuItemConstructorOptions, type WebFrameMain } from 'electron';
import {
  DIRECTORY_MENU_FOLDER_ICONS,
  DIRECTORY_MENU_ICON_THEMES,
  DIRECTORY_MENU_CANCEL_CHANNEL,
  DIRECTORY_MENU_OPEN_CHANNEL,
  FILE_LABEL_PALETTE_LIMIT,
  getFileLabelPaletteEntries,
  type BuiltInTypePaletteEntry,
  type DirectoryMenuIcon,
  type DirectoryMenuIconTheme,
  type NativeDirectoryMenuItem,
  type NativeDirectoryMenuRequest,
  type NativeMenuAnchor,
  type NativeDirectoryMenuResult,
} from '../../src/shared/directory-menu';
import { isWorkspaceChildId } from '../../src/shared/workspace-tab-window';
import { DIRECTORY_MENU_ACTION_PATHS } from '../../src/shared/directory-menu-action-icons';
import { findFileLabelPreset, getFileLabelPresetAction } from '../../src/shared/file-label-presets';
import { DEFAULT_LOCALE, getTranslator, type AppLocale } from '../../src/shared/i18n';
import {
  getBrowserToolbarMenuIcon, getDirectoryMenuActionIcon, getDirectoryMenuArchiveIcon, getDirectoryMenuIcon, getDirectoryMenuPaletteIcon, getFileLabelMenuIcon,
} from './directoryMenuIcons';
import { preloadFileLabelMenu, prepareDirectoryMenuPalettes } from '../platform/macos/fileLabelMenu';

const MAX_ITEMS = 256;
const MAX_DEPTH = 5;
const MAX_LABEL_LENGTH = 256;
const MAX_KEY_LENGTH = 160;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const CANCELLED: NativeDirectoryMenuResult = { type: 'cancel' };
const ICONS: ReadonlySet<string> = new Set(DIRECTORY_MENU_FOLDER_ICONS);
const LABEL_COLOR = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;
const PRESET_LABEL_ACTION = /^file-label-preset:/u;
const CUSTOM_LABEL_ACTION = /^file-label-custom:([1-9][0-9]{0,15})$/u;

interface MenuOwner {
  window: BrowserWindow;
  frame: WebFrameMain;
  processId: number;
  routingId: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every(key => keys.includes(key));
}

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && value.trim().length > 0 && !/\p{Cc}/u.test(value);
}

function isDirectoryMenuIcon(value: unknown): value is DirectoryMenuIcon {
  return typeof value === 'string' && ICONS.has(value);
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID.test(value);
}

function validPaletteEntry(value: unknown): boolean {
  if (!record(value) || !hasOnlyKeys(value, ['key', 'name', 'color', 'checked', 'presetKey', 'nameFromPreset'])
    || typeof value.key !== 'string' || !validText(value.name, MAX_LABEL_LENGTH)
    || typeof value.color !== 'string' || !LABEL_COLOR.test(value.color) || typeof value.checked !== 'boolean') return false;
  if (value.nameFromPreset !== undefined && (value.nameFromPreset !== true || value.presetKey === undefined)) return false;
  if (value.presetKey !== undefined) {
    const preset = findFileLabelPreset(value.presetKey);
    return !!preset && value.key === getFileLabelPresetAction(preset.presetKey);
  }
  const match = CUSTOM_LABEL_ACTION.exec(value.key);
  return !!match && Number.isSafeInteger(Number(match[1]));
}

function paletteItemCount(item: Record<string, unknown>): number {
  if ('entries' in item) {
    const entries = item.entries;
    if (!hasOnlyKeys(item, ['key', 'type', 'entries']) || !Array.isArray(entries)
      || entries.length < 1 || entries.length > FILE_LABEL_PALETTE_LIMIT || !entries.every(validPaletteEntry)) return 0;
    return new Set(entries.map(entry => entry.key)).size === entries.length ? entries.length : 0;
  }
  if (!hasOnlyKeys(item, ['key', 'type', 'checkedPresets']) || !Array.isArray(item.checkedPresets)
    || item.checkedPresets.length > FILE_LABEL_PALETTE_LIMIT) return 0;
  const checked = new Set(item.checkedPresets);
  return checked.size === item.checkedPresets.length && [...checked].every(findFileLabelPreset) ? FILE_LABEL_PALETTE_LIMIT : 0;
}

function isBuiltInTypeEntry(value: unknown): value is BuiltInTypePaletteEntry {
  return record(value) && hasOnlyKeys(value, ['key', 'label', 'icon', 'checked', 'disabled'])
    && isDirectoryMenuIcon(value.icon) && value.key === `built-in-type-${value.icon.toLowerCase()}`
    && validText(value.label, MAX_LABEL_LENGTH) && typeof value.checked === 'boolean'
    && (value.disabled === undefined || typeof value.disabled === 'boolean');
}

function validAnchor(value: Record<string, unknown>) {
  return (value.workspaceWindowId === undefined || isWorkspaceChildId(value.workspaceWindowId))
    && isRequestId(value.requestId) && typeof value.x === 'number' && Number.isFinite(value.x)
    && typeof value.y === 'number' && Number.isFinite(value.y);
}

function isToolbarMenu(value: unknown): value is NativeMenuAnchor & { kind: 'browser-more' } {
  return record(value) && value.kind === 'browser-more'
    && hasOnlyKeys(value, ['kind', 'requestId', 'x', 'y', 'workspaceWindowId']) && validAnchor(value);
}

function isRequest(value: unknown): value is NativeDirectoryMenuRequest {
  if (!record(value) || !hasOnlyKeys(value, ['requestId', 'x', 'y', 'iconTheme', 'items', 'workspaceWindowId'])
    || !validAnchor(value)
    || !DIRECTORY_MENU_ICON_THEMES.some(theme => theme === value.iconTheme)) return false;

  let total = 0;
  let hasPalette = false;
  let hasBuiltInTypePalette = false;
  const actions = new Set<string>();
  function validItems(items: unknown, depth: number): boolean {
    if (depth > MAX_DEPTH || !Array.isArray(items) || !items.length || items.length > MAX_ITEMS - total) return false;
    total += items.length;
    for (const item of items) {
      if (!record(item) || !validText(item.key, MAX_KEY_LENGTH)) return false;
      if (item.type === 'divider') {
        if (!hasOnlyKeys(item, ['key', 'type'])) return false;
        continue;
      }
      if (item.type === 'file-label-palette') {
        if (hasPalette || depth !== 1 || item.key !== 'quick-file-label-colors') return false;
        const count = paletteItemCount(item);
        if (!count) return false;
        total += count;
        if (total > MAX_ITEMS) return false;
        hasPalette = true;
        continue;
      }
      if (item.type === 'built-in-type-palette') {
        if (hasBuiltInTypePalette || depth !== 1 || item.key !== 'quick-built-in-types'
          || !hasOnlyKeys(item, ['key', 'type', 'entries']) || !Array.isArray(item.entries)
          || !item.entries.length || item.entries.length > DIRECTORY_MENU_FOLDER_ICONS.length
          || !item.entries.every(isBuiltInTypeEntry)) return false;
        total += item.entries.length;
        if (total > MAX_ITEMS || item.entries.filter(entry => entry.checked).length > 1) return false;
        for (const { key } of item.entries) {
          if (actions.has(key)) return false;
          actions.add(key);
        }
        hasBuiltInTypePalette = true;
        continue;
      }
      if (!validText(item.label, MAX_LABEL_LENGTH)) return false;
      if (item.actionIcon !== undefined && (depth !== 1 || typeof item.actionIcon !== 'string'
        || !Object.prototype.hasOwnProperty.call(DIRECTORY_MENU_ACTION_PATHS, item.actionIcon))) return false;
      if (Array.isArray(item.children)) {
        if (!hasOnlyKeys(item, ['key', 'label', 'children', 'actionIcon']) || !validItems(item.children, depth + 1)) return false;
        continue;
      }
      if (!hasOnlyKeys(item, ['key', 'label', 'checked', 'disabled', 'icon', 'actionIcon', 'archiveIconType'])
        || (item.checked !== undefined && typeof item.checked !== 'boolean')
        || (item.disabled !== undefined && typeof item.disabled !== 'boolean')
        || (item.icon !== undefined && !isDirectoryMenuIcon(item.icon))
        || (item.archiveIconType !== undefined && (item.key !== 'archive-mode-off' || item.actionIcon !== 'archive-mode'
          || !isDirectoryMenuIcon(item.archiveIconType) || item.archiveIconType === 'DEF'))
        || actions.has(item.key) || PRESET_LABEL_ACTION.test(item.key) || item.key.startsWith('file-label-custom:')) return false;
      actions.add(item.key);
    }
    return true;
  }
  return validItems(value.items, 1) && (actions.size > 0 || hasPalette);
}

function menuTemplate(
  items: NativeDirectoryMenuItem[],
  iconTheme: DirectoryMenuIconTheme,
  onClick: (key: string) => void,
  locale: AppLocale,
  paletteMarker?: string,
): MenuItemConstructorOptions[] {
  const t = getTranslator(locale);
  return items.map(item => {
    if ('type' in item) {
      if (item.type === 'divider') return { type: 'separator' };
      if (item.type === 'built-in-type-palette') {
        // Older AppKit versions turn palettes into submenus. Let the presenter use its inline overlay.
        if (!paletteMarker) throw new Error('native menu palettes unavailable');
        const submenu = item.entries.map(entry => {
          const icon = getDirectoryMenuPaletteIcon(entry.icon, iconTheme, entry.checked);
          if (!icon) throw new Error('inline folder icon unavailable');
          const label = entry.checked ? t('files.menu.currentChoice', { label: entry.label }) : entry.label;
          return { label, toolTip: label, icon, enabled: !entry.disabled, click: () => { if (!entry.disabled) onClick(entry.key); } };
        });
        return { label: t('files.menu.builtInType'), type: 'palette', toolTip: paletteMarker + '-types', submenu };
      }
      const submenu = getFileLabelPaletteEntries(item, locale).map(entry => ({
        label: entry.name,
        toolTip: entry.name,
        type: 'checkbox' as const,
        checked: entry.checked,
        icon: getFileLabelMenuIcon(entry, entry.checked),
        click: () => onClick(entry.key),
      }));
      // AppKit presents a palette inline on macOS 14+, or as a named submenu on older versions.
      // A missing swatch still needs a visible name and click target.
      return {
        label: t('tags.menu.colorPalette'), type: submenu.every(child => child.icon) ? 'palette' : 'submenu', submenu,
        ...(paletteMarker ? { toolTip: paletteMarker } : {}),
      };
    }
    const archiveIcon = 'archiveIconType' in item && item.archiveIconType
      ? getDirectoryMenuArchiveIcon(item.archiveIconType, iconTheme)
      : undefined;
    const actionIcon = archiveIcon || (item.actionIcon && getDirectoryMenuActionIcon(item.actionIcon));
    if ('children' in item) {
      return {
        label: item.label,
        submenu: menuTemplate(item.children, iconTheme, onClick, locale),
        ...(actionIcon ? { icon: actionIcon } : {}),
      };
    }
    const icon = actionIcon || (item.icon && getDirectoryMenuIcon(item.icon, iconTheme));
    return {
      label: item.label,
      enabled: !item.disabled,
      ...(item.checked !== undefined ? { type: 'checkbox', checked: item.checked } : {}),
      ...(icon ? { icon } : {}),
      click: () => { if (!item.disabled) onClick(item.key); },
    };
  });
}

export function registerDirectoryMenuIpcHandlers({ getMainWindow, getWorkspaceWindow, getLocale }: {
  getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null;
  getWorkspaceWindow?: (id: string, owner: BrowserWindow) => BrowserWindow | null;
  getLocale?: (owner: BrowserWindow) => AppLocale;
}) {
  if (process.platform === 'darwin') preloadFileLabelMenu();

  let active: {
    requestId: string;
    owner: MenuOwner;
    finish: (result: NativeDirectoryMenuResult, close: boolean) => void;
  } | null = null;

  function getOwner(event: IpcMainInvokeEvent): MenuOwner | null {
    const window = getMainWindow(event.sender);
    if (!window || window.isDestroyed() || event.sender !== window.webContents || event.sender.isDestroyed()) return null;
    try {
      const frame = event.senderFrame;
      if (!frame || frame !== event.sender.mainFrame || frame.detached || frame.isDestroyed()) return null;
      return { window, frame, processId: frame.processId, routingId: frame.routingId };
    } catch {
      return null;
    }
  }

  function ownsMenu(event: IpcMainInvokeEvent, original: MenuOwner) {
    const current = getOwner(event);
    return !!current && current.window === original.window && current.frame === original.frame
      && current.processId === original.processId && current.routingId === original.routingId;
  }

  ipcMain.handle(DIRECTORY_MENU_OPEN_CHANNEL, (event, request: unknown) => {
    const owner = getOwner(event);
    if (!owner) throw new Error('invalid directory menu sender');
    const toolbar = isToolbarMenu(request);
    if (!toolbar && (process.platform !== 'darwin' || !isRequest(request))) throw new Error('invalid directory menu request');
    if (active?.requestId === request.requestId) throw new Error('directory menu request already exists');
    const workspaceWindowId = request.workspaceWindowId;
    const targetWindow = workspaceWindowId ? getWorkspaceWindow?.(workspaceWindowId, owner.window) : owner.window;
    if (!targetWindow || targetWindow.isDestroyed()) return CANCELLED;
    const window = targetWindow;
    const contents = event.sender;
    const { width, height } = window.getContentBounds();
    // macOS positions the menu in content-view points, independent of backing scale.
    const zoom = window.webContents.getZoomFactor();
    const x = Math.min(Math.max(0, width - 1), Math.max(0, Math.round(request.x * zoom)));
    const y = Math.min(Math.max(0, height - 1), Math.max(0, Math.round(request.y * zoom)));

    return new Promise<NativeDirectoryMenuResult>((resolve) => {
      const palette = toolbar ? undefined : request.items.find(item => 'type' in item && item.type === 'file-label-palette');
      const folders = toolbar ? undefined : request.items.find(item => 'type' in item && item.type === 'built-in-type-palette');
      active?.finish(CANCELLED, true);
      const nativePalette = (palette || folders) && prepareDirectoryMenuPalettes(
        palette?.type === 'file-label-palette' ? palette : undefined,
        folders?.type === 'built-in-type-palette' ? folders.entries.length : 0,
      );
      let menu: Menu;
      const onClick = (key: string) => {
        if (!ownsMenu(event, owner) || (workspaceWindowId && getWorkspaceWindow?.(workspaceWindowId, owner.window) !== window)) {
          finish(CANCELLED, true);
        } else {
          finish({ type: 'action', key }, false);
        }
      };
      try {
        const locale = getLocale?.(owner.window) ?? DEFAULT_LOCALE;
        if (toolbar) {
          const t = getTranslator(locale);
          menu = Menu.buildFromTemplate([
            { label: t('browser.history.title'), icon: getBrowserToolbarMenuIcon('history'), accelerator: process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H',
              registerAccelerator: false, click: () => onClick('history') },
            { label: t('browser.toolbar.settings'), icon: getBrowserToolbarMenuIcon('settings'), click: () => onClick('settings') },
          ]);
        } else {
          menu = Menu.buildFromTemplate(menuTemplate(request.items, request.iconTheme, onClick, locale, nativePalette?.marker));
        }
      } catch (error) {
        nativePalette?.release();
        throw error;
      }
      const cancel = () => finish(CANCELLED, true);
      const onNavigation = (details: { isMainFrame?: boolean }, _url: string, _inPlace: boolean, isMainFrame: boolean) => {
        if (details.isMainFrame ?? isMainFrame) cancel();
      };
      const onNavigateInPage = (_event: unknown, _url: string, isMainFrame: boolean) => {
        if (isMainFrame) cancel();
      };
      const session = { requestId: request.requestId, owner, finish };
      function finish(result: NativeDirectoryMenuResult, close: boolean) {
        if (active !== session) return;
        active = null;
        nativePalette?.release();
        contents.removeListener('did-start-navigation', onNavigation);
        contents.removeListener('did-navigate-in-page', onNavigateInPage);
        contents.removeListener('render-process-gone', cancel);
        contents.removeListener('destroyed', cancel);
        window.removeListener('closed', cancel);
        if (workspaceWindowId) window.removeListener('hide', cancel);
        resolve(result);
        if (close && !window.isDestroyed()) {
          try { menu.closePopup(window); } catch { /* Window can close while the native menu unwinds. */ }
        }
      }

      active = session;
      contents.on('did-start-navigation', onNavigation);
      contents.on('did-navigate-in-page', onNavigateInPage);
      contents.once('render-process-gone', cancel);
      contents.once('destroyed', cancel);
      window.once('closed', cancel);
      if (workspaceWindowId) window.once('hide', cancel);
      try {
        // Passing a frame opts into macOS Services, Writing Tools and AutoFill.
        menu.popup({ window, x, y, callback: () => finish(CANCELLED, false) });
      } catch {
        finish(CANCELLED, true);
      }
    });
  });

  ipcMain.handle(DIRECTORY_MENU_CANCEL_CHANNEL, (event, requestId: unknown) => {
    if (!isRequestId(requestId) || active?.requestId !== requestId || !ownsMenu(event, active.owner)) return false;
    active.finish(CANCELLED, true);
    return true;
  });
}
