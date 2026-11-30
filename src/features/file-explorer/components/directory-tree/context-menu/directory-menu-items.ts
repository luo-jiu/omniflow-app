import { DIRECTORY_MENU_COMMANDS, getDirectoryMenuCommands, isDirectoryMediaFile, type DirectoryMenuSlot } from '@/features/file-explorer/directory-commands';
import { PLUGIN_COMMAND_MENU_PREFIX } from '@/features/plugin-commands/command-menu';
import type { DirectoryContextMenuNodeSnapshot, WorkspaceTabMenu, WorkspaceTabMenuAction } from '@/service/overlay/types';
import { getFileLabelPaletteEntries, type DirectoryMenuIcon, type FileLabelPaletteEntry, type NativeFileLabelPaletteItem } from '@/shared/directory-menu';
import type { DirectoryMenuActionIcon } from '@/shared/directory-menu-action-icons';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';

export type DirectoryMenuStandardItem =
  | { key: string; type: 'divider' }
  | { key: string; label: string; children: DirectoryMenuStandardItem[]; actionIcon?: DirectoryMenuActionIcon }
  | {
    key: string;
    label: string;
    action: string;
    danger?: boolean;
    checked?: boolean;
    disabled?: boolean;
    actionIcon?: DirectoryMenuActionIcon;
    icon?: DirectoryMenuIcon;
    iconPlacement?: 'trailing';
    archiveMode?: 0 | 1;
  };

export type DirectoryMenuItem = DirectoryMenuStandardItem | NativeFileLabelPaletteItem;

const folderTypeChoices = [
  { type: 'DEF', label: '默认' },
  { type: 'COMIC', label: '漫画' },
  { type: 'ASMR', label: 'ASMR' },
  { type: 'VIDEO', label: '视频' },
  { type: 'AUDIO', label: '音频' },
  { type: 'GALLERY', label: '图集' },
] as const;
const fileTypeChoices = folderTypeChoices.slice(0, 3);

function isDirectoryMenuIcon(type: string): type is DirectoryMenuIcon {
  return folderTypeChoices.some(choice => choice.type !== 'DEF' && choice.type === type);
}

const TAB_CLOSE_LABELS: Record<WorkspaceTabMenuAction, string> = {
  'close-tab': '关闭',
  'close-other-tabs': '关闭其他标签',
  'close-all-tabs': '关闭全部标签',
};

export function isAllowedWorkspaceTabAction(action: string, menu: WorkspaceTabMenu): action is WorkspaceTabMenuAction {
  return action === 'close-all-tabs'
    || action === 'close-tab' && menu.hasTarget
    || action === 'close-other-tabs' && menu.hasTarget && menu.hasOtherTabs;
}

const TAB_NODE_ACTIONS = new Set(
  (['props', 'download', 'open-in-browser', 'open-media-tool'] as const).map(key => DIRECTORY_MENU_COMMANDS[key].id),
);

export const isTabNodeAction = (action: string): boolean => TAB_NODE_ACTIONS.has(action);

export function buildDirectoryMenuItems({ node, isFolder, pluginCommands = [], tabMenu, fileLabelEntries, checkedFileLabelPresets, canCreateFileLabel }: {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  pluginCommands?: Array<{ id: string; title: string }>;
  tabMenu?: WorkspaceTabMenu;
  canCreateFileLabel?: boolean;
  fileLabelEntries?: readonly FileLabelPaletteEntry[];
  checkedFileLabelPresets?: readonly FileLabelPresetKey[];
}): DirectoryMenuItem[] {
  const context = {
    location: node === null ? 'root' : isFolder ? 'folder' : 'file',
    isMediaFile: isDirectoryMediaFile(node),
  } as const;
  const commandItems = (slot: DirectoryMenuSlot): DirectoryMenuItem[] => getDirectoryMenuCommands(slot, context)
    .filter(command => !tabMenu || isTabNodeAction(command.id))
    .filter(command => command.key !== 'new-label' || canCreateFileLabel)
    .map(command => ({
      key: command.key, label: command.title, danger: command.danger, action: command.id,
      ...(tabMenu ? {} : { actionIcon: command.key }),
    }));

  if (tabMenu) {
    const closeActions: WorkspaceTabMenuAction[] = tabMenu.hasTarget
      ? ['close-tab', 'close-other-tabs', 'close-all-tabs']
      : ['close-all-tabs'];
    const closeItems: DirectoryMenuItem[] = closeActions.map(action => ({
      key: action, label: TAB_CLOSE_LABELS[action], action, disabled: !isAllowedWorkspaceTabAction(action, tabMenu),
    }));
    if (!node || !tabMenu.hasTarget) return closeItems;
    return [
      ...closeItems,
      { type: 'divider', key: 'tab-node-divider' },
      ...(isFolder ? [...commandItems('folder.info'), ...commandItems('folder.download')] : commandItems('file.basic')),
    ];
  }

  if (node === null) {
    return [
      ...commandItems('root.create'),
      { type: 'divider', key: 'root-divider-create-upload' },
      ...commandItems('root.upload'),
    ];
  }

  const currentBuiltInType = String(node.builtInType || 'DEF').toUpperCase();
  const currentArchiveMode = Number(node.archiveMode ?? 0) === 1 ? 1 : 0;
  const parentBuiltInType = String(node.data?.parentBuiltInType || 'DEF').toUpperCase();
  const parentArchiveMode = Number(node.data?.parentArchiveMode ?? 0) === 1 ? 1 : 0;
  const isAudioArchiveAudioFile = !isFolder && parentBuiltInType === 'AUDIO' && parentArchiveMode === 1
    && node.data?.audioArchiveAudio === true;
  const isBuiltInFolder = isFolder && currentBuiltInType !== 'DEF';
  const isArchiveFolder = isBuiltInFolder && currentArchiveMode === 1;
  const audioSubtitleVisible = node.data?.audioArchiveSubtitlesVisible === true;
  const subtitleLabel = audioSubtitleVisible ? '隐藏文件' : '显示隐藏文件';
  const subtitleAction = audioSubtitleVisible ? '隐藏音频字幕文件' : '显示音频字幕文件';
  const subtitleIcon = audioSubtitleVisible ? 'hide-hidden' : 'show-hidden';

  const items = commandItems(isFolder ? 'folder.create' : 'file.basic');
  if (!isFolder && pluginCommands.length) {
    items.push({
      key: 'plugin-commands',
      label: '插件工具',
      actionIcon: 'plugin-commands',
      children: pluginCommands.map(command => {
        const action = `${PLUGIN_COMMAND_MENU_PREFIX}${command.id}`;
        return { key: action, label: command.title, action };
      }),
    });
  }

  if (isFolder) {
    items.push({ type: 'divider', key: 'divider-basic-mode' });
  }
  items.push({
    key: 'built-in-type',
    label: '内置类型',
    actionIcon: 'built-in-type',
    children: (isFolder ? folderTypeChoices : fileTypeChoices).map(({ type, label }) => ({
      key: `built-in-type-${type.toLowerCase()}`,
      label,
      action: `设置内置类型:${type}`,
      checked: currentBuiltInType === type,
      icon: type,
    })),
  });

  if (isFolder) {
    items.push({
      key: 'archive-mode',
      label: '归档模式',
      actionIcon: 'archive-mode',
      children: [
        { key: 'archive-mode-off', label: '关闭', action: '设置归档模式:0', checked: currentArchiveMode === 0 },
        { key: 'archive-mode-on', label: '开启', action: '设置归档模式:1', checked: currentArchiveMode === 1 },
      ],
    });
  }

  if (isArchiveFolder) {
    items.push({
      key: 'batch-set-built-in-type',
      label: '批量设置内置类型',
      action: '批量设置内置类型',
      actionIcon: 'batch-set-built-in-type',
      icon: isDirectoryMenuIcon(currentBuiltInType) ? currentBuiltInType : undefined,
      iconPlacement: 'trailing',
      archiveMode: currentArchiveMode,
    });
  }
  if (isBuiltInFolder) {
    if (!isArchiveFolder) {
      items.push({ key: 'open-raw-folder', label: '打开原始目录', action: '打开原始目录', actionIcon: 'open-raw-folder' });
    }
    if (currentBuiltInType === 'COMIC' || currentBuiltInType === 'AUDIO') {
      items.push({ key: 'sort-by-name', label: '按名称排序', action: '按名称排序', actionIcon: 'sort-by-name' });
    }
    if (currentBuiltInType === 'AUDIO' && currentArchiveMode === 1) {
      items.push({ key: 'toggle-audio-subtitles', label: subtitleLabel, action: subtitleAction, actionIcon: subtitleIcon });
    }
  }
  if (isAudioArchiveAudioFile) {
    items.push(
      { type: 'divider', key: 'divider-audio-subtitles' },
      { key: 'toggle-audio-file-subtitles', label: subtitleLabel, action: subtitleAction, actionIcon: subtitleIcon },
    );
  }

  if (isFolder) {
    items.push(
      { type: 'divider', key: 'divider-rename-props' },
      ...commandItems('folder.info'),
      { type: 'divider', key: 'divider-upload' },
      ...commandItems('folder.upload'),
      ...commandItems('folder.download'),
      { type: 'divider', key: 'divider-refresh' },
      ...commandItems('folder.refresh'),
    );
  }

  items.push({ type: 'divider', key: 'divider-file-labels' });
  if (fileLabelEntries?.length) {
    items.push({ key: 'quick-file-label-colors', type: 'file-label-palette', entries: fileLabelEntries });
  } else if (checkedFileLabelPresets) {
    items.push({ key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: checkedFileLabelPresets });
  }
  items.push(
    ...commandItems('common.labels'),
    { type: 'divider', key: 'divider-migrate-storage' },
    ...commandItems('common.migrate'),
    { type: 'divider', key: 'divider-delete' },
    ...commandItems('common.delete'),
  );

  return items;
}

export function resolveDirectoryMenuAction(items: DirectoryMenuItem[], key: string): string | undefined {
  for (const item of items) {
    if ('type' in item && item.type === 'file-label-palette') {
      if (getFileLabelPaletteEntries(item).some(entry => entry.key === key)) return key;
    } else if ('children' in item) {
      const action = resolveDirectoryMenuAction(item.children, key);
      if (action) return action;
    } else if (item.key === key && 'action' in item && !item.disabled) {
      return item.action;
    }
  }
}
