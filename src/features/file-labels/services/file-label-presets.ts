import { queryLibraryTags, type TagItem } from '@/features/tag-management/services/tag.api';
import { FILE_LABEL_PRESETS } from '@/shared/file-label-presets';

export { FILE_LABEL_PRESETS } from '@/shared/file-label-presets';

export function resolveFileLabelPresets(libraryId: number, tags: readonly TagItem[] = []): TagItem[] {
  return FILE_LABEL_PRESETS.map((preset, index) => (
    tags.find(tag => tag.presetKey === preset.presetKey) ?? {
      presetKey: preset.presetKey,
      name: preset.name,
      color: preset.color,
      id: -(index + 1),
      libraryId,
      usage: 'file_label',
      sortOrder: index,
      enabled: 1,
    }
  ));
}

export async function readFileLabelPresets(libraryId: number): Promise<TagItem[]> {
  const page = await queryLibraryTags({ libraryId, usage: 'file_label', presetsOnly: true, limit: FILE_LABEL_PRESETS.length });
  return resolveFileLabelPresets(libraryId, page.entries);
}
