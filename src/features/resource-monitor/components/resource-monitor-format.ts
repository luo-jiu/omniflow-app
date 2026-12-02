import { getDateTimeFormatter, getNumberFormatter, type AppLocale } from '@/shared/i18n';

export function formatMonitorBytes(bytes: number, locale: AppLocale): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = value >= 100 || index === 0 ? 0 : 1;
  const number = getNumberFormatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${number.format(value)} ${units[index]}`;
}

export function formatMonitorTime(value: string, locale: AppLocale): string | undefined {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return undefined;
  return getDateTimeFormatter(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(date);
}

export function formatMonitorPercentage(percent: number, locale: AppLocale, digits = 1): string {
  return getNumberFormatter(locale, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits })
    .format(percent / 100);
}
