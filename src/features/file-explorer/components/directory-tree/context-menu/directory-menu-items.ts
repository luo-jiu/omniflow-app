import { DIRECTORY_MENU_COMMANDS, getDirectoryMenuCommands, isDirectoryMediaFile, type DirectoryMenuSlot } from '@/features/file-explorer/directory-commands';
import { PLUGIN_COMMAND_MENU_PREFIX } from '@/features/plugin-commands/command-menu';
import type { DirectoryContextMenuNodeSnapshot, WorkspaceTabMenu, WorkspaceTabMenuAction } from '@/service/overlay/types';
import { getFileLabelPaletteEntries, type ArchiveFolderIconType, type DirectoryMenuIcon, type FileLabelPaletteEntry, type NativeBuiltInTypePaletteItem, type NativeFileLabelPaletteItem } from '@/shared/directory-menu';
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
    archiveIconType?: ArchiveFolderIconType;
    icon?: DirectoryMenuIcon;
    iconPlacement?: 'trailing';
    archiveMode?: 0 | 1;
  };

export type DirectoryMenuItem = DirectoryMenuStandardItem | NativeFileLabelPaletteItem | NativeBuiltInTypePaletteItem;

const folderTypeChoices = [
  { type: 'DEF', label: '默认' },
  { type: 'COMIC', label: '漫画' },
  { type: 'ASMR', label: 'ASMR' },
  { type: 'VIDEO', label: '视频' },
  { type: 'AUDIO', label: '音频' },
  { type: 'GALLERY', label: '图集' },
] as const;
const fileTypeChoices = folderTypeChoices.slice(0, 3);

function isBuiltInFolderIcon(type: string): type is ArchiveFolderIconType {
  return folderTypeChoices.some(choice => choice.type !== 'DEF' && choice.type === type);
}

const TAB_LABELS: Record<WorkspaceTabMenuAction, string> = {
  'split-tab': '分屏',
  'unsplit-tab': '取消合并',
  'swap-split': '交换左右',
  'close-tab': '关闭',
  'close-other-tabs': '关闭其他标签',
  'close-all-tabs': '关闭全部标签',
};

export function isAllowedWorkspaceTabAction(action: string, menu: WorkspaceTabMenu): action is WorkspaceTabMenuAction {
  if (action === 'split-tab') return menu.hasTarget && menu.splitState === 'single';
  if (action === 'swap-split') return menu.hasTarget && menu.splitState === 'paired';
  if (action === 'unsplit-tab') return menu.hasTarget && (menu.splitState === 'pending' || menu.splitState === 'paired');
  return action === 'close-all-tabs'
    || action === 'close-tab' && menu.hasTarget
    || action === 'close-other-tabs' && menu.hasTarget && menu.hasOtherTabs;
}

const TAB_NODE_ACTIONS = new Set(
  (['props', 'download', 'open-in-browser', 'open-media-tool'] as const).map(key => DIRECTORY_MENU_COMMANDS[key].id),
);

export const isTabNodeAction = (action: string): boolean => TAB_NODE_ACTIONS.has(action);

export function buildDirectoryMenuItems({ node, isFolder, pluginCommands = [], tabMenu, fileLabelEntries, checkedFileLabelPresets, canCreateFileLabel, quickBuiltInTypes }: {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  pluginCommands?: Array<{ id: string; title: string }>;
  tabMenu?: WorkspaceTabMenu;
  canCreateFileLabel?: boolean;
  quickBuiltInTypes?: boolean;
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
    const splitActions: WorkspaceTabMenuAction[] = ['split-tab', 'swap-split', 'unsplit-tab'];
    const splitItems = splitActions.filter(action => isAllowedWorkspaceTabAction(action, tabMenu)).map(action => ({
      key: action, label: action === 'unsplit-tab' && tabMenu.splitState === 'pending' ? '取消分屏' : TAB_LABELS[action], action,
    }));
    const tabItems: DirectoryMenuItem[] = [
      ...splitItems,
      ...(splitItems.length ? [{ type: 'divider' as const, key: 'tab-split-divider' }] : []),
      ...closeActions.map(action => ({
        key: action, label: TAB_LABELS[action], action, disabled: !isAllowedWorkspaceTabAction(action, tabMenu),
      })),
    ];
    if (!node || !tabMenu.hasTarget) return tabItems;
    return [
      ...tabItems,
      { type: 'divider', key: 'tab-node-divider' },
      ...commandItems(isFolder ? 'folder.info' : 'file.basic'),
      ...commandItems(isFolder ? 'folder.download' : 'file.download'),
      ...(!isFolder ? commandItems('file.open') : []),
    ];
  }

  if (node === null) {
    return [
      ...commandItems('root.create'),
      { type: 'divider', key: 'root-divider-create-upload' },
      ...commandItems('root.upload'),
      { type: 'divider', key: 'root-divider-refresh' },
      ...commandItems('root.refresh'),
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
  const subtitleToggle = {
    label: subtitleLabel,
    action: subtitleAction,
    actionIcon: subtitleIcon,
    disabled: node.data?.audioArchiveCanToggleSubtitles !== true,
  } as const;

  const items: DirectoryMenuItem[] = [];
  if (isFolder) {
    items.push(...commandItems('folder.create'), { type: 'divider', key: 'divider-basic-mode' });
  }
  const typeEntries = (isFolder ? folderTypeChoices : fileTypeChoices).map(({ type, label }) => ({
    key: `built-in-type-${type.toLowerCase()}`,
    icon: type,
    label,
    checked: currentBuiltInType === type,
  }));
  items.push(quickBuiltInTypes ? {
    key: 'quick-built-in-types', type: 'built-in-type-palette', entries: typeEntries,
  } : {
    key: 'built-in-type', label: '内置类型', actionIcon: 'built-in-type',
    children: typeEntries.map(entry => ({ ...entry, action: `设置内置类型:${entry.icon}` })),
  });

  if (isFolder) {
    items.push(quickBuiltInTypes ? {
      key: currentArchiveMode ? 'archive-mode-off' : 'archive-mode-on',
      label: currentArchiveMode ? '关闭归档' : '开启归档...',
      action: currentArchiveMode ? '设置归档模式:0' : '设置归档模式:1',
      actionIcon: 'archive-mode',
      ...(currentArchiveMode && isBuiltInFolderIcon(currentBuiltInType) && { archiveIconType: currentBuiltInType }),
      disabled: !currentArchiveMode && currentBuiltInType === 'DEF',
    } : {
      key: 'archive-mode',
      label: '归档模式',
      actionIcon: 'archive-mode',
      children: [
        { key: 'archive-mode-off', label: '关闭', action: '设置归档模式:0', checked: currentArchiveMode === 0 },
        { key: 'archive-mode-on', label: '开启', action: '设置归档模式:1', checked: currentArchiveMode === 1 },
      ],
    });
    if (quickBuiltInTypes && isBuiltInFolder) {
      items.push({ type: 'divider', key: 'divider-built-in-actions' });
    }
  }

  if (isArchiveFolder) {
    items.push({
      key: 'batch-set-built-in-type',
      label: '批量设置内置类型',
      action: '批量设置内置类型',
      actionIcon: 'batch-set-built-in-type',
      icon: isBuiltInFolderIcon(currentBuiltInType) ? currentBuiltInType : undefined,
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
      items.push({ key: 'toggle-audio-subtitles', ...subtitleToggle });
    }
  }
  if (isAudioArchiveAudioFile) {
    items.push(
      { type: 'divider', key: 'divider-audio-subtitles' },
      { key: 'toggle-audio-file-subtitles', ...subtitleToggle },
    );
  }

  items.push(
    { type: 'divider', key: 'divider-rename-props' },
    ...commandItems(isFolder ? 'folder.info' : 'file.basic'),
    { type: 'divider', key: isFolder ? 'divider-folder-organize' : 'divider-file-organize' },
    ...commandItems(isFolder ? 'folder.organize' : 'file.organize'),
  );
  if (isFolder) {
    items.push(
      { type: 'divider', key: 'divider-upload' },
      ...commandItems('folder.upload'),
      ...commandItems('folder.download'),
      { type: 'divider', key: 'divider-refresh' },
      ...commandItems('folder.refresh'),
    );
  } else {
    items.push(
      ...commandItems('file.download'),
      { type: 'divider', key: 'divider-file-open' },
      ...commandItems('file.open'),
    );
    if (pluginCommands.length) {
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
    } else if ('type' in item && item.type === 'built-in-type-palette') {
      const entry = item.entries.find(choice => choice.key === key && !choice.disabled);
      if (entry) return `设置内置类型:${entry.checked ? 'DEF' : entry.icon}`;
    } else if ('children' in item) {
      const action = resolveDirectoryMenuAction(item.children, key);
      if (action) return action;
    } else if (item.key === key && 'action' in item && !item.disabled) {
      return item.action;
    }
  }
}
