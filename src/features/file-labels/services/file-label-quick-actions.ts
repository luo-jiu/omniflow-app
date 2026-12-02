import { FILE_LABEL_PALETTE_LIMIT, type FileLabelPaletteEntry } from '@/shared/directory-menu';
import { getFileLabelPresetAction, type FileLabelPresetKey } from '@/shared/file-label-presets';
import { getFileLabelSwatchColors } from '@/shared/file-label-swatch';
import type { TagItem } from '@/features/tag-management/services/tag.api';

export const QUICK_FILE_LABEL_COUNT = FILE_LABEL_PALETTE_LIMIT;
export type FileLabelOrderKey = FileLabelPresetKey | number;

export function getFileLabelOrderKey(tag: TagItem): FileLabelOrderKey {
  return tag.presetKey ?? tag.id;
}

export function getQuickFileLabelAction(tag: TagItem): string {
  return tag.presetKey ? getFileLabelPresetAction(tag.presetKey) : `file-label-custom:${tag.id}`;
}

export function buildQuickFileLabelEntries(labels: readonly TagItem[], isChecked: (tag: TagItem) => boolean): FileLabelPaletteEntry[] {
  return labels.slice(0, QUICK_FILE_LABEL_COUNT).map(tag => ({
    key: getQuickFileLabelAction(tag),
    name: tag.name,
    color: getFileLabelSwatchColors(tag.color, tag.presetKey).fill,
    ...(tag.presetKey && { presetKey: tag.presetKey }),
    ...(tag.presetKey && tag.id < 0 && { nameFromPreset: true as const }),
    checked: isChecked(tag),
  }));
}
