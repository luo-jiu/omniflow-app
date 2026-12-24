import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryContextMenuOverlayProps } from '@/service/overlay/types';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { openDirectoryContextMenu } from './directory-menu-presenter';

const props = { x: 12, y: 34, isFolder: true, node: null };
const placement = {
  position: 'rightBottom', boundaryRect: null, submenuPreferredHorizontal: 'right',
} satisfies Pick<DirectoryContextMenuOverlayProps, 'position' | 'boundaryRect' | 'submenuPreferredHorizontal'>;
const getPlacement = () => placement;
const folder = { key: '42', label: '目录', type: 'dir', builtInType: 'DEF', archiveMode: 0 };
const customLabel = { key: 'file-label-custom:5', name: '封面样例', color: '#22A4AB', checked: true };

function setup() {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>();
  const cancel = vi.fn().mockResolvedValue(true);
  const overlay = { open: vi.fn().mockResolvedValue({ type: 'cancel' }), cancel: vi.fn().mockResolvedValue(true) };
  vi.stubGlobal('window', { electronDirectoryMenu: { open, cancel }, electronOverlay: overlay });
  return { open, cancel, overlay };
}

afterEach(() => vi.unstubAllGlobals());

describe('directory menu session', () => {
  it('validates native selections against the common types of the captured batch', async () => {
    const { open } = setup();
    const target = { ...props, quickBuiltInTypes: true, node: { ...folder, builtInType: 'COMIC' }, bulkSelection: { kind: 'mixed' as const } };
    open.mockResolvedValueOnce({ type: 'action', key: 'built-in-type-comic' })
      .mockResolvedValueOnce({ type: 'action', key: 'built-in-type-audio' })
      .mockResolvedValueOnce({ type: 'action', key: 'rename' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result)
      .resolves.toEqual({ type: 'action', action: 'set-built-in-type:COMIC' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({ type: 'cancel' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({ type: 'cancel' });
  });

  it('sends display data and resolves a selection through the captured commands', async () => {
    const { open, overlay } = setup();
    open.mockResolvedValue({ type: 'action', key: 'new-folder' });
    const measure = vi.fn(getPlacement);
    const session = openDirectoryContextMenu(props, 'outline', measure);
    expect(open.mock.calls[0][0]).toMatchObject({
      x: 12,
      y: 34,
      iconTheme: 'outline',
      items: expect.arrayContaining([{ key: 'new-folder', label: '新建文件夹', actionIcon: 'new-folder' }]),
    });
    await expect(session.result).resolves.toEqual({ type: 'action', action: 'omniflow.node.new-folder' });
    expect(measure).not.toHaveBeenCalled();
    expect(overlay.open).not.toHaveBeenCalled();
  });

  it('passes the new-label icon to the native blank menu and resolves its host command', async () => {
    const { open } = setup();
    open.mockResolvedValue({ type: 'action', key: 'new-label' });
    const session = openDirectoryContextMenu({ ...props, canCreateFileLabel: true }, 'outline', getPlacement);
    expect(open.mock.calls[0][0].items[2]).toEqual({ key: 'new-label', label: '新建标签', actionIcon: 'new-label' });
    await expect(session.result).resolves.toEqual({ type: 'action', action: 'omniflow.node.new-label' });
  });

  it('keeps tab icons and disabled states when sending a detached window menu to the host', async () => {
    const { open } = setup();
    open.mockResolvedValue({ type: 'action', key: 'close-other-tabs' });
    const session = openDirectoryContextMenu({
      ...props, workspaceWindowId: 'secondary',
      tabMenu: { hasTarget: true, hasOtherTabs: false, canRefresh: true, splitState: 'paired' },
    }, 'outline', getPlacement, 'en-US');
    expect(open.mock.calls[0][0]).toMatchObject({
      workspaceWindowId: 'secondary',
      items: [
        { key: 'refresh-tab', actionIcon: 'refresh' },
        { key: 'swap-split', actionIcon: 'swap-split' },
        { key: 'unsplit-tab', actionIcon: 'unsplit-tab' },
        { type: 'divider' },
        { key: 'close-tab', actionIcon: 'close-tab' },
        { key: 'close-other-tabs', actionIcon: 'close-other-tabs', disabled: true },
        { key: 'close-all-tabs', actionIcon: 'close-all-tabs' },
      ],
    });
    await expect(session.result).resolves.toEqual({ type: 'cancel' });
  });

  it.each([false, true])('offers the inline palette before the label picker on a node (folder=%s)', async isFolder => {
    const { open, overlay } = setup();
    open.mockResolvedValue({ type: 'action', key: 'file-label-preset:blue' });
    const session = openDirectoryContextMenu({
      ...props, isFolder, node: { ...folder, type: isFolder ? 'dir' : 'file' },
      checkedFileLabelPresets: ['red'],
    }, 'outline', getPlacement);
    const { items } = open.mock.calls[0][0];
    const picker = items.findIndex(item => item.key === 'file-labels');
    expect(items[picker - 1]).toEqual({ key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: ['red'] });
    await expect(session.result).resolves.toEqual({ type: 'action', action: 'file-label-preset:blue' });
    expect(overlay.open).not.toHaveBeenCalled();
  });

  it('ignores a preset returned for a menu without a palette', async () => {
    const { open, overlay } = setup();
    open.mockResolvedValue({ type: 'action', key: 'file-label-preset:red' });
    await expect(openDirectoryContextMenu(props, 'outline', getPlacement).result).resolves.toEqual({ type: 'cancel' });
    expect(overlay.open).not.toHaveBeenCalled();
  });

  it('projects the available folder types before the archive toggle and resolves both actions', async () => {
    const { open } = setup();
    const target = { ...props, quickBuiltInTypes: true, node: { ...folder, builtInType: 'COMIC', archiveMode: 1 } };
    open.mockResolvedValueOnce({ type: 'action', key: 'built-in-type-audio' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({
      type: 'action', action: 'set-built-in-type:AUDIO',
    });
    const items = open.mock.calls[0][0].items;
    const index = items.findIndex(item => item.key === 'quick-built-in-types');
    const palette = items[index];
    expect(palette).toMatchObject({ type: 'built-in-type-palette' });
    if (!('type' in palette) || palette.type !== 'built-in-type-palette') throw new Error('Missing built-in type palette');
    expect(palette.entries.map(entry => entry.icon)).toEqual(['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY']);
    expect(palette.entries.filter(entry => entry.checked).map(entry => entry.label)).toEqual(['漫画']);
    expect(items[index + 1]).toMatchObject({
      key: 'archive-mode-off', label: '关闭归档', actionIcon: 'archive-mode', archiveIconType: 'COMIC',
    });
    open.mockResolvedValueOnce({ type: 'action', key: 'built-in-type-comic' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({
      type: 'action', action: 'set-built-in-type:DEF',
    });
    open.mockResolvedValueOnce({ type: 'action', key: 'archive-mode-off' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({
      type: 'action', action: 'archive-mode-off',
    });
  });

  it('returns stable type and path operations from translated native menu labels', async () => {
    const { open } = setup();
    const target = { ...props, node: { ...folder, builtInType: 'DEF' } };
    open.mockResolvedValueOnce({ type: 'action', key: 'built-in-type-comic' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement, 'en-US').result).resolves.toEqual({
      type: 'action', action: 'set-built-in-type:COMIC',
    });
    expect(open.mock.calls[0][0].items).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'built-in-type', label: 'Built-in type', children: expect.arrayContaining([
        expect.objectContaining({ key: 'built-in-type-comic', label: 'Comic' }),
      ]) }),
      expect.objectContaining({ key: 'copy-library-path', label: 'Copy library path' }),
    ]));
    open.mockResolvedValueOnce({ type: 'action', key: 'copy-library-path' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement, 'en-US').result).resolves.toEqual({
      type: 'action', action: 'omniflow.node.copy-library-path',
    });
  });

  it('only accepts available inline choices for files and the current folder', async () => {
    const { open } = setup();
    const target = { ...props, node: folder, quickBuiltInTypes: true };
    open.mockResolvedValue({ type: 'action', key: 'archive-mode-on' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({ type: 'cancel' });
    await expect(openDirectoryContextMenu({ ...target, node: { ...folder, builtInType: 'ASMR' } }, 'outline', getPlacement).result)
      .resolves.toEqual({ type: 'action', action: 'archive-mode-on' });
    open.mockResolvedValueOnce({ type: 'action', key: 'built-in-type-gallery' });
    await expect(openDirectoryContextMenu({ ...target, isFolder: false, node: { ...folder, type: 'file' } }, 'outline', getPlacement).result)
      .resolves.toEqual({ type: 'cancel' });
    expect(open.mock.calls[2][0].items.map(item => item.key)).not.toContain('archive-mode-on');
  });

  it('accepts only actions from the displayed ordered palette', async () => {
    const { open } = setup();
    const target = { ...props, node: folder, fileLabelEntries: [customLabel] };
    open.mockResolvedValueOnce({ type: 'action', key: 'file-label-preset:red' });
    open.mockResolvedValueOnce({ type: 'action', key: customLabel.key });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({ type: 'cancel' });
    await expect(openDirectoryContextMenu(target, 'outline', getPlacement).result).resolves.toEqual({ type: 'action', action: customLabel.key });
    expect(open.mock.calls[0][0].items).toContainEqual({
      key: 'quick-file-label-colors', type: 'file-label-palette', entries: [customLabel],
    });
  });

  it('keeps the first-level palette on hosts without a native bridge', async () => {
    const { overlay } = setup();
    vi.stubGlobal('window', { electronOverlay: overlay });
    const target = { ...props, node: folder, checkedFileLabelPresets: [] };
    await openDirectoryContextMenu(target, 'outline', getPlacement).result;
    expect(overlay.open).toHaveBeenCalledWith('directory-context-menu', { ...target, ...placement }, expect.any(String));
  });

  it('falls back on a rejected native menu without losing the original props', async () => {
    const { open, overlay } = setup();
    open.mockRejectedValue(new Error('invalid directory menu request'));
    const measure = vi.fn(getPlacement);
    const { result } = openDirectoryContextMenu(props, 'material', measure);
    expect(measure).not.toHaveBeenCalled();
    await expect(result).resolves.toEqual({ type: 'cancel' });
    expect(measure).toHaveBeenCalledOnce();
    expect(overlay.open).toHaveBeenCalledWith('directory-context-menu', { ...props, ...placement }, expect.any(String));
  });

  it('does not bring back a dismissed menu when the native request fails', async () => {
    const { open, cancel, overlay } = setup();
    open.mockRejectedValue(new Error('invalid directory menu request'));
    const measure = vi.fn(getPlacement);
    const session = openDirectoryContextMenu(props, 'material', measure);
    await session.cancel();
    await expect(session.result).resolves.toEqual({ type: 'cancel' });
    expect(cancel).toHaveBeenCalledWith(open.mock.calls[0][0].requestId);
    expect(measure).not.toHaveBeenCalled();
    expect(overlay.open).not.toHaveBeenCalled();
  });
});
