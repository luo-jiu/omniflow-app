import { getNumberFormatter, type AppLocale } from '@/shared/i18n';

export function formatSize(bytes: number, locale?: AppLocale): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const value = Number((bytes / (k ** i)).toFixed(2));
  const formatted = locale ? getNumberFormatter(locale, { maximumFractionDigits: 2 }).format(value) : String(value);
  return `${formatted} ${sizes[i]}`;
}
