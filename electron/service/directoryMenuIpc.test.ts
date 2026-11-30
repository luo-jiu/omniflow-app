import { EventEmitter } from 'node:events';
import type { BrowserWindow, IpcMainInvokeEvent, MenuItemConstructorOptions, PopupOptions } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DIRECTORY_MENU_CANCEL_CHANNEL,
  DIRECTORY_MENU_OPEN_CHANNEL,
  type FileLabelPaletteEntry,
  type NativeDirectoryMenuRequest,
  type NativeDirectoryMenuResult,
} from '../../src/shared/directory-menu';
import { FILE_LABEL_PRESETS } from '../../src/shared/file-label-presets';

const customLabel = { key: 'file-label-custom:43', name: '封面样例', color: '#5432ab', checked: true } satisfies FileLabelPaletteEntry;
const greenLabel = { key: 'file-label-preset:green', presetKey: 'green', name: '绿色', color: '#69D27D', checked: false } satisfies FileLabelPaletteEntry;

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, input: unknown) => unknown>(),
  buildFromTemplate: vi.fn(),
  getDirectoryMenuIcon: vi.fn(),
  getDirectoryMenuActionIcon: vi.fn(),
  getFileLabelMenuIcon: vi.fn(),
  preloadFileLabelMenu: vi.fn(),
  prepareFileLabelMenu: vi.fn(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, input: unknown) => unknown) => {
      electron.handlers.set(channel, handler);
    },
  },
  Menu: { buildFromTemplate: electron.buildFromTemplate },
}));

vi.mock('./directoryMenuIcons', () => ({
  getDirectoryMenuActionIcon: electron.getDirectoryMenuActionIcon,
  getDirectoryMenuIcon: electron.getDirectoryMenuIcon,
  getFileLabelMenuIcon: electron.getFileLabelMenuIcon,
}));
vi.mock('../platform/macos/fileLabelMenu', () => ({
  preloadFileLabelMenu: electron.preloadFileLabelMenu,
  prepareFileLabelMenu: electron.prepareFileLabelMenu,
}));

import { registerDirectoryMenuIpcHandlers } from './directoryMenuIpc';

function createFrame() {
  return { processId: 11, routingId: 21, detached: false, isDestroyed: () => false };
}

class FixtureContents extends EventEmitter {
  mainFrame = createFrame();
  getZoomFactor = vi.fn(() => 1.25);
  isDestroyed = vi.fn(() => false);
}

class FixtureWindow extends EventEmitter {
  webContents = new FixtureContents();
  getContentBounds = vi.fn(() => ({ x: -720, y: 80, width: 520, height: 340 }));
  isDestroyed = vi.fn(() => false);
}

function from(contents: FixtureContents, frame = contents.mainFrame) {
  return { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
}

function request(requestId = 'request-a'): NativeDirectoryMenuRequest {
  return {
    requestId,
    x: 120.2,
    y: 900,
    iconTheme: 'outline',
    items: [
      { key: 'properties', label: '属性', actionIcon: 'props' },
      { key: 'divider', type: 'divider' },
      {
        key: 'view-type',
        label: '类型',
        actionIcon: 'built-in-type',
        children: [
          { key: 'audio', label: '音乐', icon: 'AUDIO', checked: true },
          { key: 'video', label: '视频', icon: 'VIDEO', checked: false, disabled: true },
        ],
      },
    ],
  };
}

function createMenu(template: MenuItemConstructorOptions[]) {
  return {
    template,
    popup: vi.fn<(_options: PopupOptions) => void>(),
    closePopup: vi.fn<(_window: BrowserWindow) => void>(),
  };
}

describe('native directory context menu', () => {
  const actualPlatform = process.platform;
  let owner: FixtureWindow;
  let mainWindow: FixtureWindow;
  let menus: ReturnType<typeof createMenu>[];

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    owner = mainWindow = new FixtureWindow();
    menus = [];
    electron.handlers.clear();
    electron.buildFromTemplate.mockReset().mockImplementation((template: MenuItemConstructorOptions[]) => {
      const menu = createMenu(template);
      menus.push(menu);
      return menu;
    });
    electron.getDirectoryMenuIcon.mockReset().mockReturnValue({});
    electron.getDirectoryMenuActionIcon.mockReset().mockReturnValue({ template: true });
    electron.getFileLabelMenuIcon.mockReset().mockImplementation((preset, checked) => ({ color: preset.color, checked }));
    electron.preloadFileLabelMenu.mockClear();
    electron.prepareFileLabelMenu.mockReset();
    registerDirectoryMenuIpcHandlers({ getMainWindow: () => mainWindow as unknown as BrowserWindow });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: actualPlatform });
  });

  const open = (input: unknown = request(), event = from(owner.webContents)) =>
    electron.handlers.get(DIRECTORY_MENU_OPEN_CHANNEL)!(event, input) as Promise<NativeDirectoryMenuResult>;
  const cancel = (id: unknown = 'request-a', event = from(owner.webContents)) =>
    electron.handlers.get(DIRECTORY_MENU_CANCEL_CHANNEL)!(event, id);
  const popup = (index = 0) => menus[index].popup.mock.calls[0][0];

  function itemClick(item: MenuItemConstructorOptions) {
    item.click?.(...([] as unknown as Parameters<NonNullable<typeof item.click>>));
  }

  it('opens in the owner window at local zoom-adjusted points without macOS Services', async () => {
    expect(electron.preloadFileLabelMenu).toHaveBeenCalledOnce();
    expect(electron.prepareFileLabelMenu).not.toHaveBeenCalled();
    const result = open();
    expect(popup()).toMatchObject({ window: owner, x: 150, y: 339 });
    expect(popup()).not.toHaveProperty('frame');
    expect(popup()).not.toHaveProperty('sourceType');
    popup().callback?.();
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(menus[0].closePopup).not.toHaveBeenCalled();
    expect(owner.webContents.listenerCount('did-start-navigation')).toBe(0);
  });

  it('builds declarative submenus and returns the chosen leaf key once', async () => {
    const result = open();
    const items = menus[0].template;
    expect(items[0]).toMatchObject({ label: '属性', icon: { template: true } });
    expect(items[1]).toEqual({ type: 'separator' });
    expect(items[2]).toMatchObject({ label: '类型', icon: { template: true } });
    expect(electron.getDirectoryMenuActionIcon.mock.calls).toEqual([['props'], ['built-in-type']]);
    expect(items[2]).not.toHaveProperty('click');
    const submenu = items[2].submenu as MenuItemConstructorOptions[];
    expect(submenu[0]).toMatchObject({ label: '音乐', checked: true, type: 'checkbox', enabled: true, icon: expect.anything() });
    expect(submenu[1]).toMatchObject({ label: '视频', checked: false, type: 'checkbox', enabled: false });
    expect(electron.getDirectoryMenuIcon.mock.calls).toEqual([
      ['AUDIO', 'outline'],
      ['VIDEO', 'outline'],
    ]);

    itemClick(submenu[1]);
    itemClick(submenu[0]);
    popup().callback?.();
    itemClick(items[0]);
    await expect(result).resolves.toEqual({ type: 'action', key: 'audio' });
    expect(menus[0].closePopup).not.toHaveBeenCalled();
    expect(cancel()).toBe(false);
  });

  it('omits missing icons while keeping items usable', async () => {
    electron.getDirectoryMenuIcon.mockReturnValue(undefined);
    const result = open();
    const submenu = menus[0].template[2].submenu as MenuItemConstructorOptions[];
    expect(submenu.every(item => !('icon' in item))).toBe(true);
    itemClick(submenu[0]);
    await expect(result).resolves.toEqual({ type: 'action', key: 'audio' });
  });

  it('builds an inline native palette and returns the selected preset through its original owner', async () => {
    const release = vi.fn();
    electron.prepareFileLabelMenu.mockReturnValue({ marker: 'this-palette', release });
    const result = open({ ...request(), items: [
      { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: ['green', 'blue'] },
      { key: 'file-labels', label: '标签…' },
    ] });
    const [palette, manager] = menus[0].template;
    expect(palette.type).toBe('palette');
    expect(palette.toolTip).toBe('this-palette');
    expect(manager.toolTip).toBeUndefined();
    expect(electron.prepareFileLabelMenu).toHaveBeenCalledWith({
      key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: ['green', 'blue'],
    });
    expect(manager.label).toBe('标签…');
    const colors = palette.submenu as MenuItemConstructorOptions[];
    expect(colors.map(({ label, toolTip, checked, icon, type }) => ({ label, toolTip, checked, icon, type })))
      .toEqual(FILE_LABEL_PRESETS.map(({ name, color, presetKey }) => {
        const checked = presetKey === 'green' || presetKey === 'blue';
        return { label: name, toolTip: name, checked, icon: { color, checked }, type: 'checkbox' };
      }));
    itemClick(colors[4]);
    itemClick(colors[3]);
    popup().callback?.();
    await expect(result).resolves.toEqual({ type: 'action', key: 'file-label-preset:blue' });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('presents ordered custom and preset entries in the same palette and returns the exact custom action', async () => {
    const entries = [greenLabel, customLabel];
    const palette = { key: 'quick-file-label-colors', type: 'file-label-palette', entries } as const;
    const result = open({ ...request(), items: [palette] });
    expect(electron.prepareFileLabelMenu).toHaveBeenCalledWith(palette);
    const colors = menus[0].template[0].submenu as MenuItemConstructorOptions[];
    expect(colors.map(({ label, checked, icon }) => ({ label, checked, icon }))).toEqual(entries.map(entry => ({
      label: entry.name, checked: entry.checked, icon: { color: entry.color, checked: entry.checked },
    })));
    itemClick(colors[1]);
    await expect(result).resolves.toEqual({ type: 'action', key: customLabel.key });
  });

  it('disarms the color palette if menu construction fails', async () => {
    const release = vi.fn();
    electron.prepareFileLabelMenu.mockReturnValue({ marker: 'this-palette', release });
    electron.buildFromTemplate.mockImplementationOnce(() => { throw Error('cannot build'); });
    await expect(open({ ...request(), items: [
      { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: [] },
    ] })).rejects.toThrow('cannot build');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('preserves named color commands if native image rasterization fails', async () => {
    electron.getFileLabelMenuIcon.mockReturnValueOnce(undefined);
    const result = open({ ...request(), items: [
      { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: [] },
    ] });
    const [palette] = menus[0].template;
    expect(palette).toMatchObject({ type: 'submenu', label: '标签颜色' });
    const colors = palette.submenu as MenuItemConstructorOptions[];
    expect(colors[0].label).toBe('红色');
    itemClick(colors[0]);
    await expect(result).resolves.toEqual({ type: 'action', key: 'file-label-preset:red' });
  });

  it.each([
    'minimal-colored-outline-light', 'minimal-colored-outline-dark',
    'minimal-soft-fill-light', 'minimal-soft-fill-dark',
    'minimal-full-fill-light', 'minimal-full-fill-dark',
    'minimal-inner-tint-light', 'minimal-inner-tint-dark',
  ])('passes the selected %s theme to the submenu icons', async (iconTheme) => {
    const result = open({ ...request(), iconTheme });
    expect(electron.getDirectoryMenuIcon.mock.calls).toEqual([
      ['AUDIO', iconTheme], ['VIDEO', iconTheme],
    ]);
    popup().callback?.();
    await expect(result).resolves.toEqual({ type: 'cancel' });
  });

  it('rejects foreign and subframe senders before menu construction', () => {
    const foreign = new FixtureContents();
    expect(() => open(request(), from(foreign))).toThrow('sender');
    expect(() => open(request(), from(owner.webContents, createFrame()))).toThrow('sender');
    owner.webContents.mainFrame.detached = true;
    expect(() => open()).toThrow('sender');
    expect(electron.buildFromTemplate).not.toHaveBeenCalled();
  });

  it('rejects malformed or oversized requests without replacing the existing menu', async () => {
    const result = open();
    let tooDeep: unknown = { key: 'leaf', label: 'Item' };
    for (let depth = 0; depth < 5; depth++) tooDeep = { key: 'branch', label: 'Branch', children: [tooDeep] };
    const palette = { key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: [] };
    const malformed = [
      { ...request('other'), x: Infinity },
      { ...request('other'), items: [{ key: 'x', label: 'x'.repeat(257) }] },
      { ...request('other'), items: Array.from({ length: 257 }, (_, n) => ({ key: String(n), label: 'Item' })) },
      { ...request('other'), items: [tooDeep] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', role: 'quit' }] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', icon: '__proto__' }] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', actionIcon: '__proto__' }] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', actionIcon: '/tmp/icon.png' }] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', children: [{ key: 'leaf', label: 'Leaf', actionIcon: 'rename' }] }] },
      { ...request('other'), items: [{ key: 'x', label: 'Item', icon: '/tmp/icon.png' }] },
      { ...request('other'), iconTheme: '/tmp/icons' },
      { ...request('other'), items: [{ key: 'x', label: 'One' }, { key: 'x', label: 'Two' }] },
      { ...request('other'), items: [{ ...palette, key: 'other' }] },
      { ...request('other'), items: [{ ...palette, checkedPresets: 'red' }] },
      { ...request('other'), items: [{ ...palette, checkedPresets: ['red', 'red'] }] },
      { ...request('other'), items: [{ ...palette, checkedPresets: ['red', '__proto__'] }] },
      { ...request('other'), items: [{ ...palette, icon: '/tmp/path' }] },
      { ...request('other'), items: [palette, palette] },
      { ...request('other'), items: [{ key: 'file-label-preset:red', label: 'Item' }] },
      { ...request('other'), items: [{ key: 'x', label: 'Group', children: [palette] }] },
      { ...request('other'), items: [...Array.from({ length: 249 }, (_, n) => ({ key: String(n), label: 'Item' })), palette] },
    ];
    for (const input of malformed) expect(() => open(input)).toThrow('request');
    expect(() => open()).toThrow('already exists');
    expect(electron.buildFromTemplate).toHaveBeenCalledTimes(1);
    expect(menus[0].closePopup).not.toHaveBeenCalled();
    cancel();
    await expect(result).resolves.toEqual({ type: 'cancel' });
  });

  it('rejects invalid ordered color entries and reserved actions on ordinary commands', () => {
    const palette = { key: 'quick-file-label-colors', type: 'file-label-palette' };
    for (const entries of [
      [],
      [customLabel, customLabel],
      [null],
      [{ ...customLabel, key: 'file-label-custom:9007199254740992' }],
      [{ ...customLabel, key: 'file-label-custom:0' }],
      [{ ...customLabel, style: {} }],
      [{ ...customLabel, color: '#F0' }],
      [{ ...customLabel, name: 'wrong\nname' }],
      [{ ...greenLabel, presetKey: 'red' }],
      Array.from({ length: 8 }, (_, i) => ({ ...customLabel, key: `file-label-custom:${i + 1}` })),
    ]) {
      expect(() => open({ ...request(), items: [{ ...palette, entries }] })).toThrow('request');
    }
    expect(() => open({ ...request(), items: [{ key: customLabel.key, label: customLabel.name }] })).toThrow('request');
    expect(electron.buildFromTemplate).not.toHaveBeenCalled();
  });

  it('cancels only the matching request from the original frame generation', async () => {
    const result = open();
    expect(cancel('request-b')).toBe(false);
    expect(cancel('request-a', from(new FixtureContents()))).toBe(false);
    const { webContents } = owner;
    const previousFrame = webContents.mainFrame;
    webContents.mainFrame = createFrame();
    expect(cancel()).toBe(false);
    webContents.mainFrame = previousFrame;
    webContents.mainFrame.routingId += 1;
    expect(cancel()).toBe(false);
    webContents.mainFrame.routingId -= 1;
    expect(cancel()).toBe(true);
    expect(cancel()).toBe(false);
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(menus[0].closePopup).toHaveBeenCalledTimes(1);
    expect(menus[0].closePopup).toHaveBeenCalledWith(owner);
    expect(owner.webContents.listenerCount('destroyed')).toBe(0);
  });

  it('ignores replaced-menu callbacks and clicks without touching the replacement', async () => {
    const previous = open();
    const replacement = open(request('request-b'));
    await expect(previous).resolves.toEqual({ type: 'cancel' });
    expect(menus[0].closePopup).toHaveBeenCalledTimes(1);
    expect(menus[0].closePopup).toHaveBeenCalledWith(owner);
    popup(0).callback?.();
    itemClick(menus[0].template[0]);
    expect(cancel()).toBe(false);
    expect(menus[1].closePopup).not.toHaveBeenCalled();
    itemClick(menus[1].template[0]);
    await expect(replacement).resolves.toEqual({ type: 'action', key: 'properties' });
  });

  it('does not execute a click captured before the main window was replaced', async () => {
    const result = open();
    mainWindow = new FixtureWindow();
    itemClick(menus[0].template[0]);
    await expect(result).resolves.toEqual({ type: 'cancel' });
  });

  it.each([
    ['navigation', (window: FixtureWindow) => window.webContents.emit('did-start-navigation', { isMainFrame: true })],
    ['in-page navigation', (window: FixtureWindow) => window.webContents.emit('did-navigate-in-page', {}, 'app://next', true)],
    ['crash', (window: FixtureWindow) => window.webContents.emit('render-process-gone')],
    ['renderer destroyed', (window: FixtureWindow) => window.webContents.emit('destroyed')],
    ['window closed', (window: FixtureWindow) => { window.isDestroyed.mockReturnValue(true); window.emit('closed'); }],
  ])('cleans up on %s and ignores subframe navigation', async (_reason, event) => {
    const result = open();
    owner.webContents.emit('did-start-navigation', { isMainFrame: false });
    owner.webContents.emit('did-navigate-in-page', {}, 'app://iframe', false);
    expect(menus[0].closePopup).not.toHaveBeenCalled();
    event(owner);
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(owner.webContents.eventNames()).toEqual([]);
    expect(owner.listenerCount('closed')).toBe(0);
  });

  it('cleans up if macOS cannot open the popup', async () => {
    electron.buildFromTemplate.mockImplementationOnce(template => {
      const menu = createMenu(template);
      menu.popup.mockImplementation(() => { throw Error('cannot open'); });
      return menu;
    });
    await expect(open()).resolves.toEqual({ type: 'cancel' });
    expect(cancel()).toBe(false);
    expect(owner.webContents.eventNames()).toEqual([]);
  });

  it('registers neither IPC operation outside macOS', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    electron.handlers.clear();
    registerDirectoryMenuIpcHandlers({ getMainWindow: () => null });
    expect(electron.handlers.size).toBe(0);
  });
});
