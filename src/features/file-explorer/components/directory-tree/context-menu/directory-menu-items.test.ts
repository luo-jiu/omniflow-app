import { describe, expect, it } from 'vitest';
import type { DirectoryContextMenuNodeSnapshot } from '@/service/overlay/types';
import { buildDirectoryMenuItems, isAllowedWorkspaceTabAction, resolveDirectoryMenuAction, resolveDirectorySort } from './directory-menu-items';
import { getDirectoryMenuBulkSelection } from './directory-mode-actions';

const node: DirectoryContextMenuNodeSnapshot = { key: '1', label: '文件', type: 'file', builtInType: 'DEF', archiveMode: 0 };

describe('directory menu presentation', () => {
  const folder = { ...node, type: 'dir', builtInType: 'COMIC', archiveMode: 1 };
  const file = { ...node, builtInType: 'ASMR' };
  it.each([
    { targets: [folder, { ...folder, builtInType: 'comic' }], kind: 'folders', checked: 'COMIC' },
    { targets: [file, { ...file, type: '1' }], kind: 'files', checked: 'ASMR' },
    { targets: [folder, file], kind: 'mixed', checked: undefined },
    { targets: [file, folder], kind: 'mixed', checked: undefined },
  ])('builds a $kind selection menu using the types shared by all targets', ({ targets, kind, checked }) => {
    const bulkSelection = getDirectoryMenuBulkSelection(targets);
    expect(bulkSelection).toEqual({ kind, commonBuiltInType: checked });
    const items = buildDirectoryMenuItems({
      node: targets[0], isFolder: targets[0].type === 'dir', bulkSelection,
      checkedFileLabelPresets: ['red'], pluginCommands: [{ id: 'example.rename', title: 'Rename with plugin' }],
    });
    expect(items.map(item => item.key)).toEqual([
      'built-in-type', ...(kind === 'files' ? ['plugin-commands'] : []), 'download',
      'divider-file-labels', 'quick-file-label-colors', 'file-labels', 'divider-migrate-storage', 'migrate-storage',
      'divider-delete', 'delete',
    ]);
    const types = items[0];
    if (!('children' in types)) throw new Error('Missing type submenu');
    const choices = types.children.flatMap(item => 'icon' in item ? [{ type: item.icon, checked: item.checked }] : []);
    expect(choices.map(choice => choice.type)).toEqual(kind === 'folders'
      ? ['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] : ['DEF', 'COMIC', 'ASMR']);
    expect(choices.filter(choice => choice.checked).map(choice => choice.type)).toEqual(checked ? [checked] : []);
    expect(resolveDirectoryMenuAction(items, 'built-in-type-comic')).toBe('set-built-in-type:COMIC');
    expect(resolveDirectoryMenuAction(items, 'file-label-preset:red')).toBe('file-label-preset:red');
    expect(resolveDirectoryMenuAction(items, 'rename')).toBeUndefined();
  });

  it.each(['COMIC', 'VIDEO', 'AUDIO', 'ASMR', 'GALLERY'])('offers %s archives from the tree but not the view tab', builtInType => {
    const collection = { ...folder, builtInType };
    const unit = { ...collection, archiveMode: 0 };
    const tree = buildDirectoryMenuItems({ node: collection, isFolder: true });
    expect(resolveDirectoryMenuAction(tree, 'download')).toBe('omniflow.node.download');
    const tabMenu = { hasTarget: true, hasOtherTabs: false };
    const tab = (target: typeof unit) => buildDirectoryMenuItems({ node: target, isFolder: true, tabMenu });
    expect(resolveDirectoryMenuAction(tab(collection), 'download')).toBeUndefined();
    expect(resolveDirectoryMenuAction(tab(unit), 'download')).toBe('omniflow.node.download');
  });

  it('keeps a single selected node on its own menu', () => {
    expect(getDirectoryMenuBulkSelection([folder])).toBeUndefined();
    expect(getDirectoryMenuBulkSelection([])).toBeUndefined();
  });

  it('puts refresh directly in a library tab menu and only offers suitable file actions', () => {
    const items = buildDirectoryMenuItems({
      node: { ...node, mimeType: 'audio/opus' },
      isFolder: false,
      tabMenu: { hasTarget: true, canRefresh: true, hasOtherTabs: true },
      pluginCommands: [{ id: 'example.plugin.command', title: '插件命令' }],
    });
    expect(items.map(item => item.key)).toEqual([
      'refresh-tab', 'tab-primary-divider', 'close-tab', 'close-other-tabs', 'close-all-tabs', 'tab-node-divider',
      'props', 'download', 'open-in-browser', 'open-media-tool',
    ]);
    expect(resolveDirectoryMenuAction(items, 'close-other-tabs')).toBe('close-other-tabs');
    expect(resolveDirectoryMenuAction(items, 'props')).toBe('omniflow.node.props');
    expect(items.map(item => 'actionIcon' in item ? item.actionIcon : null)).toEqual([
      'refresh', null, 'close-tab', 'close-other-tabs', 'close-all-tabs', null,
      'props', 'download', 'open-in-browser', 'open-media-tool',
    ]);
  });

  it('offers refresh for local files and focused split files without requiring a directory node', () => {
    const tabMenu = { hasTarget: true, hasOtherTabs: true, canRefresh: true };
    for (const splitState of ['single', 'pending', 'paired'] as const) {
      const items = buildDirectoryMenuItems({ node: null, isFolder: false, tabMenu: { ...tabMenu, splitState } }, 'en-US');
      expect(items[0]).toMatchObject({ key: 'refresh-tab', action: 'refresh-tab', actionIcon: 'refresh', label: 'Refresh' });
      expect(resolveDirectoryMenuAction(items, 'refresh-tab')).toBe('refresh-tab');
    }
    expect(isAllowedWorkspaceTabAction('refresh-tab', { ...tabMenu, hasTarget: false })).toBe(false);
    expect(isAllowedWorkspaceTabAction('refresh-tab', { ...tabMenu, canRefresh: false })).toBe(false);
  });

  it('offers local open on the empty rail and limits system tabs to close commands', () => {
    const blank = buildDirectoryMenuItems({
      node: null, isFolder: false, tabMenu: { hasTarget: false, hasOtherTabs: true },
    });
    expect(blank.map(item => item.key)).toEqual(['open-local-files', 'tab-primary-divider', 'close-all-tabs']);
    expect(blank[0]).toMatchObject({ actionIcon: 'open-raw-folder' });
    expect(resolveDirectoryMenuAction(blank, 'open-local-files')).toBe('open-local-files');

    const local = buildDirectoryMenuItems({
      node: null, isFolder: false, tabMenu: { hasTarget: true, hasOtherTabs: false },
    });
    expect(local.map(item => item.key)).toEqual(['close-tab', 'close-other-tabs', 'close-all-tabs']);
    expect(local[1]).toMatchObject({ actionIcon: 'close-other-tabs', disabled: true });
    expect(resolveDirectoryMenuAction(local, 'open-local-files')).toBeUndefined();
    expect(resolveDirectoryMenuAction(local, 'close-other-tabs')).toBeUndefined();
  });

  it.each([
    ['single', ['split-tab']], ['pending', ['unsplit-tab']], ['paired', ['swap-split', 'unsplit-tab']],
  ] as const)('exposes actions for the %s split state', (splitState, actions) => {
    const items = buildDirectoryMenuItems({ node: null, isFolder: false, tabMenu: { hasTarget: true, hasOtherTabs: false, splitState } });
    expect(items.map(item => item.key)).toEqual([...actions, 'tab-primary-divider', 'close-tab', 'close-other-tabs', 'close-all-tabs']);
    for (const [index, action] of actions.entries()) {
      expect(items[index]).toMatchObject({ actionIcon: action });
      expect(resolveDirectoryMenuAction(items, action)).toBe(action);
    }
    const blank = buildDirectoryMenuItems({ node: null, isFolder: false, tabMenu: { hasTarget: false, hasOtherTabs: true, splitState } });
    expect(blank.map(item => item.key)).toEqual(['open-local-files', 'tab-primary-divider', 'close-all-tabs']);
  });

  it('offers one-shot sorting for each folder type, the root, and contiguous selections only', () => {
    for (const target of [null, ...['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'].map(builtInType => ({
      ...folder, builtInType,
    }))]) {
      const items = buildDirectoryMenuItems({ node: target, isFolder: true });
      const sort = items.find(item => item.key === 'sort');
      if (!sort || !('children' in sort)) throw new Error('Missing sort submenu');
      expect(sort.children).toHaveLength(6);
      for (const by of ['name', 'createdAt', 'updatedAt']) {
        for (const direction of ['asc', 'desc']) {
          const action = resolveDirectoryMenuAction(items, `sort-${by}-${direction}`);
          expect(resolveDirectorySort(action!)).toMatchObject({ by, direction });
        }
      }
    }
    const props = { node: file, isFolder: false };
    expect(buildDirectoryMenuItems(props).some(item => item.key === 'sort')).toBe(false);
    for (const kind of ['files', 'mixed', 'folders'] as const) {
      const items = buildDirectoryMenuItems({ ...props, bulkSelection: { kind, canSort: true } }, 'en-US');
      expect(items.find(item => item.key === 'sort')).toMatchObject({ label: 'Sort selection' });
      expect(buildDirectoryMenuItems({ ...props, bulkSelection: { kind } }).some(item => item.key === 'sort')).toBe(false);
    }
    expect(resolveDirectorySort('sort-name')).toBeUndefined();
  });

  it('keeps the root create and upload groups', () => {
    const items = buildDirectoryMenuItems({ node: null, isFolder: true });
    expect(items.map(item => item.key)).toEqual([
      'new-file', 'new-folder', 'root-divider-create-upload', 'upload-file', 'upload-folder', 'root-divider-refresh', 'sort', 'refresh',
    ]);
    expect(resolveDirectoryMenuAction(items, 'refresh')).toBe('omniflow.node.refresh');
    expect(resolveDirectoryMenuAction(items, 'upload-file')).toBe('omniflow.node.upload-file');
    expect(resolveDirectoryMenuAction(items, 'root-divider-create-upload')).toBeUndefined();
    expect(items.every(item => 'type' in item || item.actionIcon === item.key)).toBe(true);
  });

  it('offers the red-dot label creation command only in the blank tree area', () => {
    const blank = buildDirectoryMenuItems({ node: null, isFolder: true, canCreateFileLabel: true });
    expect(blank.map(item => item.key)).toEqual([
      'new-file', 'new-folder', 'new-label', 'root-divider-create-upload', 'upload-file', 'upload-folder', 'root-divider-refresh', 'sort', 'refresh',
    ]);
    expect(blank[2]).toMatchObject({ label: '新建标签', actionIcon: 'new-label' });
    expect(resolveDirectoryMenuAction(blank, 'new-label')).toBe('omniflow.node.new-label');
    for (const isFolder of [true, false]) {
      const occupied = buildDirectoryMenuItems({ node, isFolder, canCreateFileLabel: true });
      expect(resolveDirectoryMenuAction(occupied, 'new-label')).toBeUndefined();
    }
  });

  it('shows the selected modes and inherited audio controls for a music archive', () => {
    const items = buildDirectoryMenuItems({
      node: {
        ...node, type: 'dir', builtInType: 'AUDIO', archiveMode: 1,
        data: { audioArchiveSubtitlesVisible: true, audioArchiveCanToggleSubtitles: true },
      },
      isFolder: true,
    });
    expect(items.find(item => item.key === 'built-in-type')).toMatchObject({
      actionIcon: 'built-in-type',
      children: expect.arrayContaining([expect.objectContaining({ key: 'built-in-type-audio', checked: true, icon: 'AUDIO' })]),
    });
    expect(items.find(item => item.key === 'archive-mode')).toMatchObject({
      actionIcon: 'archive-mode',
      children: [expect.objectContaining({ checked: false }), expect.objectContaining({ checked: true })],
    });
    expect(items.find(item => item.key === 'batch-set-built-in-type')).toMatchObject({
      actionIcon: 'batch-set-built-in-type', icon: 'AUDIO', iconPlacement: 'trailing', archiveMode: 1,
    });
    expect(items.find(item => item.key === 'toggle-audio-subtitles')).toMatchObject({ label: '隐藏文件', actionIcon: 'hide-hidden' });
    expect(items.at(-1)).toMatchObject({ key: 'delete', danger: true, actionIcon: 'delete' });
    expect(items.every(item => 'type' in item || item.actionIcon)).toBe(true);
    expect(resolveDirectoryMenuAction(items, 'built-in-type')).toBeUndefined();
    expect(resolveDirectoryMenuAction(items, 'archive-mode-off')).toBe('archive-mode-off');
    expect(resolveDirectoryMenuAction(items, 'toggle-audio-subtitles')).toBe('hide-audio-subtitles');
  });

  it.each([
    ['DEF', 0, false], ['GALLERY', 0, true], ['COMIC', 1, false],
  ] as const)('groups path and transfer commands between folder info and uploads for %s/%i', (builtInType, archiveMode, quickBuiltInTypes) => {
    const target = { node: { ...node, type: 'dir', builtInType, archiveMode }, isFolder: true, quickBuiltInTypes };
    const items = buildDirectoryMenuItems(target);
    const start = items.findIndex(item => item.key === 'rename');
    expect(items.slice(start, start + 9).map(item => item.key)).toEqual([
      'rename', 'props', 'divider-folder-organize', 'copy-path', 'copy-library-path', 'copy-to', 'move-to', 'divider-upload', 'upload-file',
    ]);
    const tabItems = buildDirectoryMenuItems({ ...target, tabMenu: { hasTarget: true, hasOtherTabs: true } });
    for (const key of ['copy-path', 'copy-library-path', 'copy-to', 'move-to']) {
      expect(resolveDirectoryMenuAction(items, key)).toBe(`omniflow.node.${key}`);
      expect(resolveDirectoryMenuAction(tabItems, key)).toBeUndefined();
    }
  });

  it.each([
    { builtInType: 'DEF', archiveMode: 0, label: '开启归档...', nextAction: 'rename' },
    { builtInType: 'COMIC', archiveMode: 0, label: '开启归档...', nextAction: 'open-raw-folder' },
    { builtInType: 'COMIC', archiveMode: 1, label: '关闭归档', nextAction: 'batch-set-built-in-type' },
  ])('keeps one divider below the quick archive action for $builtInType/$archiveMode', ({ builtInType, archiveMode, label, nextAction }) => {
    const items = buildDirectoryMenuItems({
      node: { ...node, type: 'dir', builtInType, archiveMode }, isFolder: true, quickBuiltInTypes: true,
    });
    const index = items.findIndex(item => item.key === 'quick-built-in-types');
    expect(items.slice(index + 1, index + 4)).toMatchObject([
      { label }, { type: 'divider' }, { key: nextAction },
    ]);
    const archiveItem = items[index + 1];
    if (archiveMode === 1) {
      expect(archiveItem).toMatchObject({ actionIcon: 'archive-mode', archiveIconType: builtInType });
    } else {
      expect(archiveItem).not.toHaveProperty('archiveIconType');
    }
  });

  it('projects file-specific media, plugin and hidden-file actions', () => {
    const items = buildDirectoryMenuItems({
      node: {
        ...node, ext: 'flac',
        data: { audioArchiveAudio: true, audioArchiveCanToggleSubtitles: true, parentBuiltInType: 'AUDIO', parentArchiveMode: 1 },
      },
      isFolder: false,
      pluginCommands: [{ id: 'example.plugin.command', title: '插件命令' }],
    });
    expect(items.map(item => item.key)).toEqual([
      'built-in-type', 'divider-audio-subtitles', 'toggle-audio-file-subtitles',
      'divider-rename-props', 'rename', 'props',
      'divider-file-organize', 'copy-path', 'copy-library-path', 'copy-to', 'move-to', 'download',
      'divider-file-open', 'open-in-browser', 'open-media-tool', 'plugin-commands',
      'divider-file-labels', 'file-labels',
      'divider-migrate-storage', 'migrate-storage', 'divider-delete', 'delete',
    ]);
    expect(resolveDirectoryMenuAction(items, 'built-in-type-audio')).toBeUndefined();
    for (const key of ['copy-path', 'copy-library-path', 'copy-to', 'move-to']) {
      expect(resolveDirectoryMenuAction(items, key)).toBe(`omniflow.node.${key}`);
    }
    expect(items.find(item => item.key === 'plugin-commands')).toMatchObject({
      actionIcon: 'plugin-commands',
      children: [{ key: 'plugin-command:example.plugin.command', label: '插件命令' }],
    });
    expect(resolveDirectoryMenuAction(items, 'plugin-command:example.plugin.command')).toBe('plugin-command:example.plugin.command');
    expect(resolveDirectoryMenuAction(items, 'toggle-audio-file-subtitles')).toBe('show-audio-subtitles');
    expect(resolveDirectoryMenuAction(items, 'file-labels')).toBe('omniflow.node.file-labels');
    expect(items.find(item => item.key === 'toggle-audio-file-subtitles')).toMatchObject({ actionIcon: 'show-hidden' });
    expect(items.every(item => 'type' in item || item.actionIcon)).toBe(true);
  });

  it.each([true, false])('disables subtitle commands with no available change (folder=%s)', isFolder => {
    const items = buildDirectoryMenuItems({
      node: isFolder
        ? { ...node, type: 'dir', builtInType: 'AUDIO', archiveMode: 1 }
        : { ...node, data: { audioArchiveAudio: true, parentBuiltInType: 'AUDIO', parentArchiveMode: 1 } },
      isFolder,
    });
    const key = isFolder ? 'toggle-audio-subtitles' : 'toggle-audio-file-subtitles';
    expect(items.find(item => item.key === key)).toMatchObject({ label: '显示隐藏文件', disabled: true });
    expect(resolveDirectoryMenuAction(items, key)).toBeUndefined();
  });

  it('groups a plain file with quick types first and only the applicable open action', () => {
    const items = buildDirectoryMenuItems({
      node: { ...node, ext: 'txt' }, isFolder: false, quickBuiltInTypes: true, checkedFileLabelPresets: [],
    });
    expect(items.map(item => item.key)).toEqual([
      'quick-built-in-types', 'divider-rename-props', 'rename', 'props',
      'divider-file-organize', 'copy-path', 'copy-library-path', 'copy-to', 'move-to', 'download',
      'divider-file-open', 'open-in-browser', 'divider-file-labels', 'quick-file-label-colors', 'file-labels',
      'divider-migrate-storage', 'migrate-storage', 'divider-delete', 'delete',
    ]);
  });
});
