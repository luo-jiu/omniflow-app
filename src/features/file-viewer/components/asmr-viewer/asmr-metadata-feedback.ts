import { getListFormatter, getTranslator, type MessageKey, type AppLocale } from '@/shared/i18n';
import { ApiResponseError } from '@/service/request/api-error';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { AsmrMetadataSaveResult } from './asmr-metadata-editor';

const labels = {
  name: 'media.asmr.name',
  serialNumber: 'media.asmr.sn',
  cover: 'media.asmr.cover',
} satisfies Record<AsmrMetadataSaveResult['savedFields'][number], MessageKey>;

export function describeAsmrMetadataSave(result: AsmrMetadataSaveResult, locale: AppLocale) {
  const t = getTranslator(locale);
  if (result.status === 'saved') return t('media.asmr.saved');
  const { conflict } = result;
  let detail: string;
  if (conflict) {
    const field = t(labels[conflict.field]);
    detail = conflict.latest
      ? t('media.asmr.conflict', { field, value: String(conflict.latest) })
      : t('media.asmr.conflictCleared', { field });
  } else if (result.status === 'unknown') {
    detail = t('media.asmr.uncertain');
  } else {
    const fallback = result.error instanceof ApiResponseError && result.error.status === 409
      ? t('media.asmr.saveConflict') : t('media.asmr.saveFailed');
    detail = localizeApiError(result.error, t, fallback);
  }
  if (!result.savedFields.length) return detail;
  const fields = getListFormatter(locale).format(result.savedFields.map(field => t(labels[field])));
  return t('media.asmr.partial', { fields, detail });
}
