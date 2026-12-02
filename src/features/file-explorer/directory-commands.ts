import { DEFAULT_LOCALE, getTranslator, type MessageKey } from '@/shared/i18n';
import { HostCommandRegistry } from '@/features/extensions/host-command-registry';

export type DirectoryCommandLocation = 'root' | 'folder' | 'file';
const definitions = [
  { key: 'new-file', titleKey: 'files.menu.newFile', locations: ['root', 'folder'] },
  { key: 'new-folder', titleKey: 'files.menu.newFolder', locations: ['root', 'folder'] },
  { key: 'new-label', titleKey: 'files.menu.newTag', locations: ['root'] },
  { key: 'upload-file', titleKey: 'files.menu.uploadFile', locations: ['root', 'folder'] },
  { key: 'upload-folder', titleKey: 'files.menu.uploadFolder', locations: ['root', 'folder'] },
  { key: 'rename', titleKey: 'files.menu.rename', locations: ['folder', 'file'] },
  { key: 'props', titleKey: 'files.menu.properties', locations: ['folder', 'file'] },
  { key: 'copy-path', titleKey: 'files.menu.copyRelativePath', locations: ['folder', 'file'] },
  { key: 'copy-library-path', titleKey: 'files.menu.copyLibraryPath', locations: ['folder', 'file'] },
  { key: 'copy-to', titleKey: 'files.menu.copyTo', locations: ['folder', 'file'] },
  { key: 'move-to', titleKey: 'files.menu.moveTo', locations: ['folder', 'file'] },
  { key: 'file-labels', titleKey: 'files.menu.tags', locations: ['folder', 'file'] },
  { key: 'download', titleKey: 'files.menu.download', locations: ['folder', 'file'] },
  { key: 'open-in-browser', titleKey: 'files.menu.openInBrowser', locations: ['file'] },
  { key: 'open-media-tool', titleKey: 'files.menu.openInMediaTools', locations: ['file'] },
  { key: 'refresh', titleKey: 'files.menu.refresh', locations: ['root', 'folder'] },
  { key: 'migrate-storage', titleKey: 'files.menu.migrateStorage', locations: ['folder', 'file'] },
  { key: 'delete', titleKey: 'files.menu.delete', locations: ['folder', 'file'] },
] as const;
export type DirectoryMenuCommandKey = typeof definitions[number]['key'];
export const DIRECTORY_MENU_COMMANDS = Object.freeze(Object.fromEntries(definitions.map(item => [item.key, Object.freeze({
  ...item, id: `omniflow.node.${item.key}`, danger: item.key === 'delete', locations: Object.freeze([...item.locations]),
})])) as Record<DirectoryMenuCommandKey, { readonly key: DirectoryMenuCommandKey; readonly id: string; readonly titleKey: MessageKey; readonly danger: boolean; readonly locations: readonly DirectoryCommandLocation[] }>);

export interface DirectoryCommandContext {
  readonly location: DirectoryCommandLocation;
  readonly isMediaFile: boolean;
  readonly dispatch: (action: DirectoryMenuCommandKey) => Promise<void>;
}
const organizeCommands = ['copy-path', 'copy-library-path', 'copy-to', 'move-to'] as const;
// Stable host-owned insertion slots. Dividers and mode-specific nested menus stay in the host.
export const DIRECTORY_MENU_LAYOUT = Object.freeze({
  'root.create': ['new-file', 'new-folder', 'new-label'],
  'root.upload': ['upload-file', 'upload-folder'],
  'root.refresh': ['refresh'],
  'folder.create': ['new-file', 'new-folder'],
  'file.basic': ['rename', 'props'],
  'file.organize': organizeCommands,
  'file.open': ['open-in-browser', 'open-media-tool'],
  'file.download': ['download'],
  'folder.info': ['rename', 'props'],
  'folder.organize': organizeCommands,
  'folder.upload': ['upload-file', 'upload-folder'],
  'folder.download': ['download'],
  'folder.refresh': ['refresh'],
  'common.labels': ['file-labels'],
  'common.migrate': ['migrate-storage'],
  'common.delete': ['delete'],
} as const);
export type DirectoryMenuSlot = keyof typeof DIRECTORY_MENU_LAYOUT;
export function getDirectoryMenuCommands(slot: DirectoryMenuSlot, context: Pick<DirectoryCommandContext, 'location' | 'isMediaFile'>) {
  return DIRECTORY_MENU_LAYOUT[slot].map(key => DIRECTORY_MENU_COMMANDS[key]).filter(item =>
    item.locations.includes(context.location) && (item.key !== 'open-media-tool' || context.isMediaFile));
}
export const directoryCommands = new HostCommandRegistry<DirectoryCommandContext>();
directoryCommands.registerBatch('omniflow', Object.values(DIRECTORY_MENU_COMMANDS).map(item => ({
  id: item.id, title: getTranslator(DEFAULT_LOCALE)(item.titleKey), argumentSchema: 'none', exposure: 'host-only',
  isEnabled: context => item.locations.includes(context.location) && (item.key !== 'open-media-tool' || context.isMediaFile),
  run: context => context.dispatch(item.key),
})));

function normalizeExt(ext?: string | null): string {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

export function isDirectoryMediaFile(node: any): boolean {
  const mimeType = String(node?.mimeType || '').toLowerCase();
  if (mimeType.startsWith('audio/') || mimeType.startsWith('video/')) {
    return true;
  }
  const ext = normalizeExt(node?.ext || node?.data?.rawExt);
  return [
    'aac',
    'aiff',
    'avi',
    'flac',
    'flv',
    'm4a',
    'm4v',
    'mkv',
    'mov',
    'mp3',
    'mp4',
    'ogg',
    'opus',
    'ts',
    'wav',
    'weba',
    'webm',
    'wma',
    'wmv',
  ].includes(ext);
}
