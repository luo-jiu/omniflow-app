import type { NodePropertyText } from '@/service/overlay/types';
import { getDateTimeFormatter, getNumberFormatter, type AppLocale, type MessageKey, type Translate } from '@/shared/i18n';

export function propertyMessage(key: MessageKey, values?: Record<string, NodePropertyText | number>): NodePropertyText {
  return { kind: 'message', key, ...(values && { values }) };
}

export function nodePropertyKey(text: NodePropertyText) {
  return typeof text === 'string' ? text : text.kind === 'message' ? text.key : String(text.value);
}

function formatBytes(bytes: number, locale: AppLocale) {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1));
  const precision = index <= 1 ? 0 : 2;
  const number = getNumberFormatter(locale, { minimumFractionDigits: precision, maximumFractionDigits: precision });
  return `${number.format(bytes / 1024 ** index)} ${units[index]}`;
}

export function formatNodePropertyText(text: NodePropertyText, locale: AppLocale, t: Translate): string {
  if (typeof text === 'string') return text;
  if (text.kind === 'bytes') return formatBytes(text.value, locale);
  if (text.kind === 'date') {
    const timestamp = Date.parse(text.value);
    return Number.isFinite(timestamp)
      ? getDateTimeFormatter(locale, { dateStyle: 'long', timeStyle: 'medium' }).format(timestamp) : '-';
  }
  const values = Object.fromEntries(Object.entries(text.values ?? {}).map(([name, value]) => (
    [name, typeof value === 'number' ? value : formatNodePropertyText(value, locale, t)]
  )));
  return t(text.key, values);
}
