import { DIRECTORY_MENU_FOLDER_ICONS, type DirectoryMenuIcon } from '@/shared/directory-menu';
import type { DirectoryMenuBulkSelection } from '@/service/overlay/types';
import type { MessageKey } from '@/shared/i18n';
import { resolveNodeType } from '../utils/tree-node';

export function getDirectoryMenuBulkSelection(
  nodes: readonly { type?: unknown; isLeaf?: boolean; builtInType?: string }[],
  canSort?: boolean,
): DirectoryMenuBulkSelection | undefined {
  if (nodes.length < 2) return undefined;
  const fileCount = nodes.filter(node => resolveNodeType(node) === 'file').length;
  const firstType = (nodes[0].builtInType || 'DEF').toUpperCase();
  return {
    canSort,
    kind: fileCount === 0 ? 'folders' : fileCount === nodes.length ? 'files' : 'mixed',
    commonBuiltInType: nodes.every(node => (node.builtInType || 'DEF').toUpperCase() === firstType) ? firstType : undefined,
  };
}

export const FILE_BUILT_IN_TYPES: readonly DirectoryMenuIcon[] = ['DEF', 'COMIC', 'ASMR'];

export const BUILT_IN_TYPE_LABELS = {
  DEF: 'files.type.default',
  COMIC: 'files.type.comic',
  ASMR: 'files.type.asmr',
  VIDEO: 'files.type.video',
  AUDIO: 'files.type.audio',
  GALLERY: 'files.type.gallery',
} as const satisfies Record<DirectoryMenuIcon, MessageKey>;

const SET_BUILT_IN_TYPE_PREFIX = 'set-built-in-type:';

export function getSetBuiltInTypeAction(type: DirectoryMenuIcon): string {
  return SET_BUILT_IN_TYPE_PREFIX + type;
}

export function parseSetBuiltInTypeAction(action: string): DirectoryMenuIcon | undefined {
  if (!action.startsWith(SET_BUILT_IN_TYPE_PREFIX)) return undefined;
  const type = action.slice(SET_BUILT_IN_TYPE_PREFIX.length);
  return DIRECTORY_MENU_FOLDER_ICONS.find(candidate => candidate === type);
}
