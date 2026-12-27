import { Toast } from '@douyinfe/semi-ui';
import { getTranslator, getDateTimeFormatter, getNumberFormatter, type AppLocale, type MessageKey, type Translate } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { RecycleBinItem, RecycleStorageLocation } from './services/file.api';

export function getTrashTranslator() {
  return getTranslator(getCurrentAppLanguage());
}

export function showTrashError(error: unknown, key: MessageKey) {
  const t = getTrashTranslator();
  runtimeLogger.warn(key, error);
  Toast.error(localizeApiError(error, t, t(key)));
}

export function getRecycleItemName(item: RecycleBinItem) {
  return item.type === 'file' ? buildFileFullName(item.name, item.ext) : item.name;
}

export function formatBytes(locale: AppLocale, size?: number): string {
  if (size == null || size < 0 || !Number.isFinite(size)) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = size;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = value >= 10 || idx === 0 ? 0 : 1;
  return `${getNumberFormatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)} ${units[idx]}`;
}

export function getRecycleStorageLocations(item: RecycleBinItem): RecycleStorageLocation[] {
  if (item.storageLocations && item.storageLocations.length > 0) {
    return item.storageLocations;
  }
  if (!item.storageProvider && !item.storageBucket) {
    return [];
  }
  return [{
    storageProvider: item.storageProvider,
    storageProviderType: item.storageProviderType,
    storageProviderLabel: item.storageProviderLabel,
    storageEndpoint: item.storageEndpoint,
    storageBucket: item.storageBucket,
    fileCount: item.type === 'file' ? 1 : undefined,
  }];
}

export function formatStorageLocation(t: Translate, location: RecycleStorageLocation): string {
  const provider = location.storageProviderLabel && location.storageProvider
    ? t('trash.storage.provider', { label: location.storageProviderLabel, provider: location.storageProvider })
    : location.storageProviderLabel || location.storageProvider || '';
  const parts = [
    provider,
    location.storageBucket ? t('trash.storage.bucket', { bucket: location.storageBucket }) : '',
  ].filter(Boolean);
  const text = parts.length > 0 ? parts.join(' · ') : t('trash.storage.unknown');
  return location.fileCount && location.fileCount > 1 ? t('trash.storage.fileCount', { location: text, count: location.fileCount }) : text;
}

export function formatStorageLocationTitle(t: Translate, item: RecycleBinItem): string {
  const locations = getRecycleStorageLocations(item);
  if (locations.length === 0) {
    return t('trash.storage.unknown');
  }
  const lines = locations.map((location) => [
    formatStorageLocation(t, location),
    location.storageEndpoint ? t('trash.storage.endpoint', { endpoint: location.storageEndpoint }) : '',
  ].filter(Boolean).join(' · '));
  if (item.storageKey) {
    lines.push(t('trash.storage.key', { key: item.storageKey }));
  }
  return lines.join('\n');
}

export function formatDeletedAt(locale: AppLocale, value: string): string {
  if (!value) return '--';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
