import { describe, expect, it } from 'vitest';
import type { DirectoryContextMenuNodeSnapshot } from '@/service/overlay/types';
import { buildDirectoryMenuItems, resolveDirectoryMenuAction } from './directory-menu-items';

const node: DirectoryContextMenuNodeSnapshot = { key: '1', label: '文件', type: 'file', builtInType: 'DEF', archiveMode: 0 };

describe('directory menu presentation', () => {
  it('starts a library file tab menu with its close commands and only offers suitable file actions', () => {
    const items = buildDirectoryMenuItems({
      node: { ...node, mimeType: 'audio/opus' },
      isFolder: false,
      tabMenu: { hasTarget: true, hasOtherTabs: true },
      pluginCommands: [{ id: 'example.plugin.command', title: '插件命令' }],
    });
    expect(items.map(item => item.key)).toEqual([
      'close-tab', 'close-other-tabs', 'close-all-tabs', 'tab-node-divider',
      'props', 'download', 'open-in-browser', 'open-media-tool',
    ]);
    expect(resolveDirectoryMenuAction(items, 'close-other-tabs')).toBe('close-other-tabs');
    expect(resolveDirectoryMenuAction(items, 'props')).toBe('omniflow.node.props');
    expect(items.every(item => !('actionIcon' in item))).toBe(true);
  });

  it('limits blank space to closing all and non-library tabs to close commands', () => {
    const blank = buildDirectoryMenuItems({
      node: null, isFolder: false, tabMenu: { hasTarget: false, hasOtherTabs: true },
    });
    expect(blank.map(item => item.key)).toEqual(['close-all-tabs']);

    const local = buildDirectoryMenuItems({
      node: null, isFolder: false, tabMenu: { hasTarget: true, hasOtherTabs: false },
    });
    expect(local.map(item => item.key)).toEqual(['close-tab', 'close-other-tabs', 'close-all-tabs']);
    expect(resolveDirectoryMenuAction(local, 'close-other-tabs')).toBeUndefined();
  });

  it('keeps the root create and upload groups', () => {
    const items = buildDirectoryMenuItems({ node: null, isFolder: true });
    expect(items.map(item => item.key)).toEqual([
      'new-file', 'new-folder', 'root-divider-create-upload', 'upload-file', 'upload-folder',
    ]);
    expect(resolveDirectoryMenuAction(items, 'upload-file')).toBe('omniflow.node.upload-file');
    expect(resolveDirectoryMenuAction(items, 'root-divider-create-upload')).toBeUndefined();
    expect(items.every(item => 'type' in item || item.actionIcon === item.key)).toBe(true);
  });

  it('offers the red-dot label creation command only in the blank tree area', () => {
    const blank = buildDirectoryMenuItems({ node: null, isFolder: true, canCreateFileLabel: true });
    expect(blank.map(item => item.key)).toEqual([
      'new-file', 'new-folder', 'new-label', 'root-divider-create-upload', 'upload-file', 'upload-folder',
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
      node: { ...node, type: 'dir', builtInType: 'AUDIO', archiveMode: 1, data: { audioArchiveSubtitlesVisible: true } },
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
    expect(resolveDirectoryMenuAction(items, 'archive-mode-off')).toBe('设置归档模式:0');
    expect(resolveDirectoryMenuAction(items, 'toggle-audio-subtitles')).toBe('隐藏音频字幕文件');
  });

  it('projects file-specific media, plugin and hidden-file actions', () => {
    const items = buildDirectoryMenuItems({
      node: { ...node, ext: 'flac', data: { audioArchiveAudio: true, parentBuiltInType: 'AUDIO', parentArchiveMode: 1 } },
      isFolder: false,
      pluginCommands: [{ id: 'example.plugin.command', title: '插件命令' }],
    });
    expect(items.map(item => item.key)).toEqual([
      'rename', 'props', 'download', 'open-in-browser', 'open-media-tool', 'plugin-commands', 'built-in-type',
      'divider-audio-subtitles', 'toggle-audio-file-subtitles', 'divider-file-labels', 'file-labels',
      'divider-migrate-storage', 'migrate-storage', 'divider-delete', 'delete',
    ]);
    expect(resolveDirectoryMenuAction(items, 'built-in-type-audio')).toBeUndefined();
    expect(items.find(item => item.key === 'plugin-commands')).toMatchObject({
      actionIcon: 'plugin-commands',
      children: [{ key: 'plugin-command:example.plugin.command', label: '插件命令' }],
    });
    expect(resolveDirectoryMenuAction(items, 'plugin-command:example.plugin.command')).toBe('plugin-command:example.plugin.command');
    expect(resolveDirectoryMenuAction(items, 'toggle-audio-file-subtitles')).toBe('显示音频字幕文件');
    expect(resolveDirectoryMenuAction(items, 'file-labels')).toBe('omniflow.node.file-labels');
    expect(items.find(item => item.key === 'toggle-audio-file-subtitles')).toMatchObject({ actionIcon: 'show-hidden' });
    expect(items.every(item => 'type' in item || item.actionIcon)).toBe(true);
  });
});
