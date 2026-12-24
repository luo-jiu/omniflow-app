import type { DirectorySortRule } from '@/features/file-explorer/services/file.api';
import { isDownloadExcluded } from '@/features/file-identity/download-policy';
import { BUILT_IN_TYPE_LABELS, getSetBuiltInTypeAction } from './directory-mode-actions';
import { DEFAULT_LOCALE, getTranslator, type AppLocale, type MessageKey } from '@/shared/i18n';
import { DIRECTORY_MENU_COMMANDS, getDirectoryMenuCommands, isDirectoryMediaFile, type DirectoryMenuSlot } from '@/features/file-explorer/directory-commands';
import { PLUGIN_COMMAND_MENU_PREFIX } from '@/features/plugin-commands/command-menu';
import type { DirectoryContextMenuNodeSnapshot, DirectoryMenuBulkSelection, WorkspaceTabMenu, WorkspaceTabMenuAction } from '@/service/overlay/types';
import { DIRECTORY_MENU_FOLDER_ICONS, getFileLabelPaletteEntries, type ArchiveFolderIconType, type DirectoryMenuIcon, type FileLabelPaletteEntry, type NativeBuiltInTypePaletteItem, type NativeFileLabelPaletteItem } from '@/shared/directory-menu';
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

const folderTypeChoices = DIRECTORY_MENU_FOLDER_ICONS;
const fileTypeChoices = ['DEF', 'COMIC', 'ASMR'] as const satisfies readonly DirectoryMenuIcon[];

function isBuiltInFolderIcon(type: string): type is ArchiveFolderIconType {
  return folderTypeChoices.some(choice => choice !== 'DEF' && choice === type);
}

const TAB_LABELS: Record<WorkspaceTabMenuAction, MessageKey> = {
  'open-local-files': 'desktop.menu.openLocal',
  'refresh-tab': 'files.menu.refresh',
  'split-tab': 'files.tab.split',
  'unsplit-tab': 'files.tab.unsplit',
  'swap-split': 'files.tab.swap',
  'close-tab': 'files.tab.close',
  'close-other-tabs': 'files.tab.closeOthers',
  'close-all-tabs': 'files.tab.closeAll',
};

function tabActionIcon(action: WorkspaceTabMenuAction): DirectoryMenuActionIcon {
  if (action === 'open-local-files') return 'open-raw-folder';
  if (action === 'refresh-tab') return 'refresh';
  return action;
}

export function isAllowedWorkspaceTabAction(action: string, menu: WorkspaceTabMenu): action is WorkspaceTabMenuAction {
  if (action === 'open-local-files') return !menu.hasTarget;
  if (action === 'refresh-tab') return menu.hasTarget && !!menu.canRefresh;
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

const sortOptions = [
  { by: 'name', direction: 'asc', label: 'files.menu.nameAsc' },
  { by: 'name', direction: 'desc', label: 'files.menu.nameDesc' },
  { by: 'createdAt', direction: 'desc', label: 'files.menu.createdNewest' },
  { by: 'createdAt', direction: 'asc', label: 'files.menu.createdOldest' },
  { by: 'updatedAt', direction: 'desc', label: 'files.menu.modifiedNewest' },
  { by: 'updatedAt', direction: 'asc', label: 'files.menu.modifiedOldest' },
] as const satisfies readonly (DirectorySortRule & { label: MessageKey })[];

const sortAction = ({ by, direction }: DirectorySortRule) => `sort-${by}-${direction}`;
export const resolveDirectorySort = (action: string): DirectorySortRule | undefined =>
  sortOptions.find(option => sortAction(option) === action);

export function buildDirectoryMenuItems({ node, isFolder, bulkSelection, pluginCommands = [], tabMenu, fileLabelEntries, checkedFileLabelPresets, canCreateFileLabel, quickBuiltInTypes }: {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  bulkSelection?: DirectoryMenuBulkSelection;
  pluginCommands?: Array<{ id: string; title: string }>;
  tabMenu?: WorkspaceTabMenu;
  canCreateFileLabel?: boolean;
  quickBuiltInTypes?: boolean;
  fileLabelEntries?: readonly FileLabelPaletteEntry[];
  checkedFileLabelPresets?: readonly FileLabelPresetKey[];
}, locale: AppLocale = DEFAULT_LOCALE): DirectoryMenuItem[] {
  const t = getTranslator(locale);
  const context = {
    location: node === null ? 'root' : isFolder ? 'folder' : 'file',
    isMediaFile: isDirectoryMediaFile(node),
  } as const;
  const commandItems = (slot: DirectoryMenuSlot): DirectoryMenuItem[] => getDirectoryMenuCommands(slot, context)
    .filter(command => !tabMenu || isTabNodeAction(command.id))
    .filter(command => command.key !== 'new-label' || canCreateFileLabel)
    .map(command => ({
      key: command.key, label: t(command.titleKey), danger: command.danger, action: command.id,
      actionIcon: command.key,
    }));

  if (tabMenu) {
    const tabItem = (action: WorkspaceTabMenuAction) => ({
      key: action,
      action,
      actionIcon: tabActionIcon(action),
      label: t(action === 'unsplit-tab' && tabMenu.splitState === 'pending' ? 'files.tab.cancelSplit' : TAB_LABELS[action]),
    });
    const closeActions: WorkspaceTabMenuAction[] = tabMenu.hasTarget
      ? ['close-tab', 'close-other-tabs', 'close-all-tabs']
      : ['close-all-tabs'];
    const primaryActions: WorkspaceTabMenuAction[] = ['open-local-files', 'refresh-tab', 'split-tab', 'swap-split', 'unsplit-tab'];
    const primaryItems = primaryActions.filter(action => isAllowedWorkspaceTabAction(action, tabMenu)).map(tabItem);
    const tabItems: DirectoryMenuItem[] = [
      ...primaryItems,
      ...(primaryItems.length ? [{ type: 'divider' as const, key: 'tab-primary-divider' }] : []),
      ...closeActions.map(action => ({
        ...tabItem(action), disabled: !isAllowedWorkspaceTabAction(action, tabMenu),
      })),
    ];
    if (!node || !tabMenu.hasTarget) return tabItems;
    return [
      ...tabItems,
      { type: 'divider', key: 'tab-node-divider' },
      ...commandItems(isFolder ? 'folder.info' : 'file.basic'),
      ...(isDownloadExcluded(node) ? [] : commandItems(isFolder ? 'folder.download' : 'file.download')),
      ...(!isFolder ? commandItems('file.open') : []),
    ];
  }

  const sortMenu = (): DirectoryMenuStandardItem => ({
    key: 'sort', actionIcon: 'sort', label: t(bulkSelection ? 'files.menu.sortSelection' : 'files.menu.sort'),
    children: sortOptions.map(option => ({
      key: sortAction(option), action: sortAction(option), label: t(option.label),
    })),
  });
  if (node === null) {
    return [
      ...commandItems('root.create'),
      { type: 'divider', key: 'root-divider-create-upload' },
      ...commandItems('root.upload'),
      { type: 'divider', key: 'root-divider-refresh' },
      sortMenu(),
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
  const subtitleLabel = t(audioSubtitleVisible ? 'files.menu.hideHiddenFiles' : 'files.menu.showHiddenFiles');
  const subtitleAction = audioSubtitleVisible ? 'hide-audio-subtitles' : 'show-audio-subtitles';
  const subtitleIcon = audioSubtitleVisible ? 'hide-hidden' : 'show-hidden';
  const subtitleToggle = {
    label: subtitleLabel,
    action: subtitleAction,
    actionIcon: subtitleIcon,
    disabled: node.data?.audioArchiveCanToggleSubtitles !== true,
  } as const;

  const allFolders = bulkSelection ? bulkSelection.kind === 'folders' : isFolder;
  const checkedType = bulkSelection ? bulkSelection.commonBuiltInType : currentBuiltInType;
  const typeEntries = (allFolders ? folderTypeChoices : fileTypeChoices).map(type => ({
    key: `built-in-type-${type.toLowerCase()}`,
    icon: type,
    label: t(BUILT_IN_TYPE_LABELS[type]),
    checked: checkedType === type,
  }));
  const typeItem: DirectoryMenuItem = quickBuiltInTypes ? {
    key: 'quick-built-in-types', type: 'built-in-type-palette', entries: typeEntries,
  } : {
    key: 'built-in-type', label: t('files.menu.builtInType'), actionIcon: 'built-in-type',
    children: typeEntries.map(entry => ({ ...entry, action: getSetBuiltInTypeAction(entry.icon) })),
  };
  const pluginItems: DirectoryMenuItem[] = pluginCommands.length && (bulkSelection ? bulkSelection.kind === 'files' : !isFolder) ? [{
    key: 'plugin-commands',
    label: t('files.menu.pluginTools'),
    actionIcon: 'plugin-commands',
    children: pluginCommands.map(command => {
      const action = `${PLUGIN_COMMAND_MENU_PREFIX}${command.id}`;
      return { key: action, label: command.title, action };
    }),
  }] : [];
  const commonItems: DirectoryMenuItem[] = [{ type: 'divider', key: 'divider-file-labels' }];
  if (fileLabelEntries?.length) {
    commonItems.push({ key: 'quick-file-label-colors', type: 'file-label-palette', entries: fileLabelEntries });
  } else if (checkedFileLabelPresets) {
    commonItems.push({ key: 'quick-file-label-colors', type: 'file-label-palette', checkedPresets: checkedFileLabelPresets });
  }
  commonItems.push(
    ...commandItems('common.labels'),
    { type: 'divider', key: 'divider-migrate-storage' },
    ...commandItems('common.migrate'),
    { type: 'divider', key: 'divider-delete' },
    ...commandItems('common.delete'),
  );
  if (bulkSelection) {
    return [typeItem, ...(bulkSelection.canSort ? [sortMenu()] : []), ...pluginItems,
      ...commandItems(isFolder ? 'folder.download' : 'file.download'), ...commonItems];
  }

  const items: DirectoryMenuItem[] = [];
  if (isFolder) {
    items.push(...commandItems('folder.create'), { type: 'divider', key: 'divider-basic-mode' });
  }
  items.push(typeItem);

  if (isFolder) {
    items.push(quickBuiltInTypes ? {
      key: currentArchiveMode ? 'archive-mode-off' : 'archive-mode-on',
      label: t(currentArchiveMode ? 'files.menu.disableArchive' : 'files.menu.enableArchive'),
      action: currentArchiveMode ? 'archive-mode-off' : 'archive-mode-on',
      actionIcon: 'archive-mode',
      ...(currentArchiveMode && isBuiltInFolderIcon(currentBuiltInType) && { archiveIconType: currentBuiltInType }),
      disabled: !currentArchiveMode && currentBuiltInType === 'DEF',
    } : {
      key: 'archive-mode',
      label: t('files.menu.archiveMode'),
      actionIcon: 'archive-mode',
      children: [
        { key: 'archive-mode-off', label: t('files.menu.modeOff'), action: 'archive-mode-off', checked: currentArchiveMode === 0 },
        { key: 'archive-mode-on', label: t('files.menu.modeOn'), action: 'archive-mode-on', checked: currentArchiveMode === 1 },
      ],
    });
    if (quickBuiltInTypes && isBuiltInFolder) {
      items.push({ type: 'divider', key: 'divider-built-in-actions' });
    }
  }

  if (isArchiveFolder) {
    items.push({
      key: 'batch-set-built-in-type',
      label: t('files.menu.batchSetType'),
      action: 'batch-set-built-in-type',
      actionIcon: 'batch-set-built-in-type',
      icon: isBuiltInFolderIcon(currentBuiltInType) ? currentBuiltInType : undefined,
      iconPlacement: 'trailing',
      archiveMode: currentArchiveMode,
    });
  }
  if (isBuiltInFolder) {
    if (!isArchiveFolder) {
      items.push({ key: 'open-raw-folder', label: t('files.menu.openRawFolder'), action: 'open-raw-folder', actionIcon: 'open-raw-folder' });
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
      sortMenu(),
      ...commandItems('folder.refresh'),
    );
  } else {
    items.push(
      ...commandItems('file.download'),
      { type: 'divider', key: 'divider-file-open' },
      ...commandItems('file.open'),
    );
    items.push(...pluginItems);
  }

  return [...items, ...commonItems];
}

export function resolveDirectoryMenuAction(items: DirectoryMenuItem[], key: string): string | undefined {
  for (const item of items) {
    if ('type' in item && item.type === 'file-label-palette') {
      if (getFileLabelPaletteEntries(item).some(entry => entry.key === key)) return key;
    } else if ('type' in item && item.type === 'built-in-type-palette') {
      const entry = item.entries.find(choice => choice.key === key && !choice.disabled);
      if (entry) return getSetBuiltInTypeAction(entry.checked ? 'DEF' : entry.icon);
    } else if ('children' in item) {
      const action = resolveDirectoryMenuAction(item.children, key);
      if (action) return action;
    } else if (item.key === key && 'action' in item && !item.disabled) {
      return item.action;
    }
  }
}
