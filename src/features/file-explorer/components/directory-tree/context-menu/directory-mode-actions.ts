import { DIRECTORY_MENU_FOLDER_ICONS, type DirectoryMenuIcon } from '@/shared/directory-menu';

import type { MessageKey } from '@/shared/i18n';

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
