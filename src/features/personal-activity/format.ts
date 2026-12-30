import { getDateTimeFormatter, getRelativeTimeFormatter, type AppLocale, type Translate } from '@/shared/i18n';
import type { ActivityAnchor, ActivityKind, ActivitySummary } from './types';

function time(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const s = Math.floor(seconds);
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}

export function formatActivityAnchor(anchor: ActivityAnchor, t: Translate): string {
  const { kind, seconds, endSeconds, index, page, totalPages, line, label, cell } = anchor;
  const join = (prefix: string, position: string) => [prefix, position].filter(Boolean).join(' · ');
  if (kind === 'audio' || kind === 'video') {
    if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
    const prefix = index ? t(kind === 'audio' ? 'activity.track' : 'activity.episode', { index }) : '';
    return join(prefix, time(seconds) + (endSeconds !== undefined && endSeconds > seconds ? '–' + time(endSeconds) : ''));
  }
  if (kind === 'image') return page ? t('activity.image', { page }) : t('activity.viewed');
  if (kind === 'text') return label || (line ? t('activity.line', { line }) : '');
  if (kind === 'sheet') return cell ? join(label || '', cell) : '';
  if (!page) return '';
  if (kind === 'comic' && index) return join(t('activity.chapter', { index }), t('activity.page', { page }));
  return totalPages && kind === 'pdf' ? t('activity.pages', { page, totalPages }) : t('activity.page', { page });
}

export function activityDate(iso: string | undefined, locale: AppLocale) {
  const date = new Date(iso ?? '');
  if (!Number.isFinite(date.getTime())) return '';
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = (day(date) - day(new Date())) / 86_400_000;
  if (days <= 0 && days > -7) return getRelativeTimeFormatter(locale, { numeric: 'auto' }).format(days, 'day');
  return getDateTimeFormatter(locale, { month: 'short', day: 'numeric' }).format(date);
}

type FormattedActivity = {
  primary: string;
  secondary: string;
  status: 'resume' | 'completed' | 'used' | 'none';
};
const none: FormattedActivity = { primary: '', secondary: '', status: 'none' };

function usedLabel(kind: ActivityKind, t: Translate) {
  return t(kind === 'audio' ? 'activity.heard' : kind === 'video' ? 'activity.seen' : 'activity.viewed');
}

export function formatActivity(summary: ActivitySummary | undefined, kind: ActivityKind, t: Translate, locale: AppLocale): FormattedActivity {
  if (!summary) return none;
  const { anchor, touched, totalItems, completedItems, completed, plays, trialSeconds } = summary;
  const media = kind === 'audio' || kind === 'video';
  const audio = kind === 'audio';
  const position = anchor && formatActivityAnchor(totalItems === 1 ? { ...anchor, index: undefined } : anchor, t);
  const counts = media && touched && totalItems && totalItems > 1
    ? t(audio ? 'activity.tracks' : 'activity.episodes', { touched, totalItems }) : '';
  let detail = counts;
  let primary: string;
  let status: FormattedActivity['status'];
  if (position) {
    primary = position;
    status = 'resume';
    if (anchor?.kind === 'comic' && anchor.totalPages) detail = t('activity.chapterPages', { count: anchor.totalPages });
    if (anchor?.kind === 'image' && !anchor.page) status = 'used';
  } else if (completed) {
    status = 'completed';
    primary = t(audio ? 'activity.listened' : kind === 'video' ? 'activity.watched' : 'activity.finished');
    if (media) {
      // Older servers summed per-track plays. Only a verified single-item
      // queue can label those as play counts for the whole work.
      detail = '';
      if (totalItems === 1 && plays && plays > 0) detail = t('activity.plays', { count: plays });
      else if (totalItems && totalItems > 1 && completedItems === totalItems) {
        detail = t(audio ? 'activity.completedTracks' : 'activity.completedEpisodes', { completedItems, totalItems });
      }
    }
  } else if (touched || summary.lastUsedAt || plays || (media && (trialSeconds ?? 0) >= 3)) {
    // Legacy summaries may only give elapsed playback, never a seek target.
    status = 'used';
    primary = counts || usedLabel(kind, t);
    detail = '';
  } else return none;
  return { primary, status, secondary: [activityDate(summary.lastUsedAt, locale), detail].filter(Boolean).join(' · ') };
}

/** Dedicated media lists reserve one short cell for a location or a verified state. */
export function formatMediaProgress(summary: ActivitySummary | undefined, kind: ActivityKind, t: Translate, locale: AppLocale): FormattedActivity {
  const { status, primary } = formatActivity(summary, kind, t, locale);
  return { primary: status === 'used' ? usedLabel(kind, t) : primary, status, secondary: '' };
}
