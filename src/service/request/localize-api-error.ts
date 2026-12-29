import type { MessageKey, Translate } from '@/shared/i18n';
import { ApiResponseError, resolveApiFailureKind } from './api-error';

const failureMessages = {
  'node-name-conflict': 'request.error.nameConflict',
  'retired-tag-transfer': 'tags.results.retiredTransfer',
  'invalid-file-label': 'tags.results.invalidFilter',
  'library-locked': 'request.error.libraryLocked',
} satisfies Record<NonNullable<ReturnType<typeof resolveApiFailureKind>>, MessageKey>;

export function getApiFailureMessageKey(error: ApiResponseError): MessageKey | undefined {
  const kind = resolveApiFailureKind(error);
  return kind ? failureMessages[kind] : undefined;
}

export function localizeApiError(error: unknown, t: Translate, fallback: string): string {
  if (!(error instanceof ApiResponseError)) return fallback;
  const key = getApiFailureMessageKey(error);
  const message = key ? t(key) : fallback;
  const requestId = error.apiDetails?.requestId;
  return requestId ? t('request.error.reference', { message, requestId }) : message;
}
