import type { ActivityKind, ActivitySummary } from '@/features/personal-activity';
import { activityDate, formatActivity, formatActivityAnchor, formatMediaProgress } from '@/features/personal-activity/format';
import type { AppLocale, Translate } from '@/shared/i18n';
import type { ArchiveViewMode } from '../session/archive-card-session';

export type ArchiveSummary = ReturnType<typeof formatActivity> & {
  /** Preserve the exact position even when a long nested work name needs truncation. */
  source?: string;
  position?: string;
};

export function formatArchiveActivity(summary: ActivitySummary | undefined, kind: ActivityKind,
  t: Translate, locale: AppLocale, mode: ArchiveViewMode = 'grid'): ArchiveSummary {
  const list = mode === 'list';
  const anchor = summary?.anchor;
  // A book's page count is in its facts, a chapter's in the grid position.
  const row = summary && anchor?.kind === 'comic' && anchor.totalPages
    ? { ...summary, anchor: { ...anchor, totalPages: undefined } } : summary;
  const activity = list ? formatMediaProgress(row, kind, t, locale) : formatActivity(row, kind, t, locale);
  // ASMR includes verified queue progress in the facts line alongside the
  // duration. Keep only the date here so the counts do not appear twice.
  if (!list && kind === 'audio' && summary?.totalItems && summary.totalItems > 1
    && (activity.status === 'completed' || activity.status === 'resume' || activity.status === 'trial')) {
    return { ...activity, secondary: activityDate(summary.lastUsedAt, locale) };
  }
  if (!summary) return activity;
  const source = summary.sourceWorkId && !(anchor?.kind === 'comic' && anchor.index) && summary.sourceWorkName?.trim();
  if (source && activity.status === 'used') {
    return { ...activity, source, position: activity.primary, primary: source + ' · ' + activity.primary };
  }
  if (activity.status !== 'resume' || !anchor) return activity;
  let position = activity.primary;
  if (kind === 'image' && anchor.kind === 'video') {
    // The index is in the mixed image/video sequence, not a season of episodes.
    const time = formatActivityAnchor({ ...anchor, index: undefined }, t);
    position = anchor.index ? t('activity-cards.galleryItem', { index: anchor.index }) + ' · ' + time : time;
  } else if (anchor.kind === 'comic' && mode === 'grid' && (anchor.index || summary.chapterId)
    && anchor.page && anchor.totalPages && Number.isSafeInteger(anchor.totalPages) && anchor.totalPages >= anchor.page) {
    // Keep the page total with its own chapter, leaving the facts row for the series.
    const pages = t('activity.pages', { page: anchor.page, totalPages: anchor.totalPages });
    position = anchor.index ? t('activity.chapter', { index: anchor.index }) + ' · ' + pages : pages;
  } else if (anchor.kind === 'comic' && anchor.index) {
    position = formatActivityAnchor(anchor, t);
  } else if (!source && !list && (!anchor.index || summary.totalItems === 1)) {
    const key = anchor.kind === 'video' ? 'archive.video.resume'
      : anchor.kind === 'comic' ? 'activity-cards.readTo'
        : anchor.kind === 'image' ? 'activity-cards.seenTo' : null;
    if (key) position = t(key, { position });
  }
  return source ? { ...activity, source, position, primary: source + ' · ' + position } : { ...activity, primary: position };
}

/** Work facts come from the archive page independently of personal history. */
export function asmrWorkDetails({ trackCount, durationSeconds }: { trackCount?: number; durationSeconds?: number },
  t: Translate, summary?: ActivitySummary) {
  const details: string[] = [];
  const count = trackCount ?? summary?.totalItems;
  if (count && Number.isSafeInteger(count) && count > 0) {
    if (count > 1 && summary?.totalItems === count && summary.completed && summary.completedItems === count) {
      details.push(t('activity.completedTracks', { completedItems: count, totalItems: count }));
    } else if (count > 1 && summary?.totalItems === count && summary.touched && summary.touched <= count
      && (summary.anchor || (summary.trialSeconds ?? 0) >= 3)) {
      details.push(t('activity.tracks', { touched: summary.touched, totalItems: count }));
    } else {
      details.push(t('activity-cards.tracks', { count }));
    }
  }
  if (durationSeconds && Number.isFinite(durationSeconds) && durationSeconds > 0) {
    details.push(durationSeconds < 60
      ? t('activity-cards.lengthSeconds', { count: Math.max(1, Math.round(durationSeconds)) })
      : t('activity-cards.lengthMinutes', { count: Math.round(durationSeconds / 60) }));
  }
  return details.join(' · ');
}
