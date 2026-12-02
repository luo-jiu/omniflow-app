import { getNumberFormatter, type AppLocale } from '@/shared/i18n';

export function formatMigrationBytes(bytes: number, locale: AppLocale): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const digits = value >= 100 || i === 0 ? 0 : 1;
  return `${getNumberFormatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)} ${units[i]}`;
}
