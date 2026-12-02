import { getListFormatter, getTranslator, type MessageKey, type AppLocale } from '@/shared/i18n';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { AsmrMetadataSaveResult } from './asmr-metadata-editor';

const labels = {
  name: 'media.asmr.name',
  serialNumber: 'media.asmr.sn',
  cover: 'media.asmr.cover',
  tags: 'media.asmr.tags',
} satisfies Record<AsmrMetadataSaveResult['savedFields'][number], MessageKey>;

export function describeAsmrMetadataSave(result: AsmrMetadataSaveResult, locale: AppLocale) {
  const t = getTranslator(locale);
  if (result.status === 'saved') return t('media.asmr.saved');
  const detail = result.status === 'unknown'
    ? t('media.asmr.uncertain')
    : localizeApiError(result.error, t, t('media.asmr.saveFailed'));
  if (!result.savedFields.length) return detail;
  const fields = getListFormatter(locale).format(result.savedFields.map(field => t(labels[field])));
  return t('media.asmr.partial', { fields, detail });
}
