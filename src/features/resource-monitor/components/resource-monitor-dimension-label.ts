import type { MessageKey, Translate } from '@/shared/i18n';

const labels = new Map<string, MessageKey>([
  ['DEF', 'monitor.dimension.default'],
  ['COMIC', 'files.type.comic'],
  ['ASMR', 'files.type.asmr'],
  ['VIDEO', 'files.type.video'],
  ['AUDIO', 'files.type.audio'],
  ['GALLERY', 'files.type.gallery'],
  ['UNCLASSIFIED', 'monitor.dimension.unclassified'],
  ['UNKNOWN', 'monitor.dimension.unknown'],
  ['video', 'files.type.video'],
  ['image', 'monitor.dimension.image'],
  ['audio', 'files.type.audio'],
  ['text', 'monitor.dimension.text'],
  ['archive', 'monitor.dimension.archive'],
  ['unknown', 'monitor.dimension.unknown'],
  ['visible', 'monitor.dimension.visible'],
  ['recycle', 'monitor.dimension.recycle'],
  ['orphan', 'monitor.dimension.orphan'],
  ['top-recycle-library', 'monitor.diagnostic.topRecycle'],
  ['top-orphan-library', 'monitor.diagnostic.topOrphan'],
  ['top-multi-ref-library', 'monitor.diagnostic.topMultiRef'],
]);

export function resourceDimensionLabel(t: Translate, key: string, fallback: string): string {
  const message = labels.get(key);
  return message ? t(message) : fallback;
}
