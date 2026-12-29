import type { Translate } from '@/shared/i18n';
import type { FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { formatActivityAnchor } from './format';
import type { ActivitySummary } from './types';

// A video unit opens the media node. A collection keeps its own identity
// even when its preview uses the first episode.
export function fileWorkId(file: FileLabelResult) {
  return file.type === 'dir' && file.builtInType === 'VIDEO' && file.archiveMode === 0
    ? file.previewVideoNodeId ?? file.id : file.id;
}

export function filePosition(summary: ActivitySummary | undefined, t: Translate) {
  const anchor = summary?.anchor;
  if (!anchor || (anchor.kind === 'image' && !anchor.page)) return '';
  if (anchor.kind === 'text' && anchor.label) return t('activity-cards.heading', { title: anchor.label });
  return formatActivityAnchor(summary.totalItems === 1 ? { ...anchor, index: undefined } : anchor, t);
}
