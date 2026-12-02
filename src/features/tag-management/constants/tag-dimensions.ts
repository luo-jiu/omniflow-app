import type { MessageKey, Translate } from '@/shared/i18n';

const TAG_DIMENSIONS = [
  { value: 'custom', label: 'tags.dimension.custom' },
  { value: 'genre', label: 'tags.dimension.genre' },
  { value: 'creator', label: 'tags.dimension.creator' },
  { value: 'character', label: 'tags.dimension.character' },
  { value: 'series', label: 'tags.dimension.series' },
  { value: 'source', label: 'tags.dimension.source' },
  { value: 'language', label: 'tags.dimension.language' },
  { value: 'region', label: 'tags.dimension.region' },
  { value: 'technical', label: 'tags.dimension.technical' },
  { value: 'status', label: 'tags.dimension.status' },
] satisfies ReadonlyArray<{ value: string; label: MessageKey }>;

export function tagDimensionOptions(t: Translate) {
  return TAG_DIMENSIONS.map(({ value, label }) => ({ value, label: t(label) }));
}

export function tagDimensionLabel(t: Translate, dimension = 'custom'): string {
  const key = TAG_DIMENSIONS.find(option => option.value === (dimension || 'custom'))?.label;
  return key ? t(key) : dimension;
}
