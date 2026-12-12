import { isDownloadConcurrency } from '@/shared/library-download-concurrency';
import { downloadPreference } from '../services/download-preference';

export { DOWNLOAD_CONCURRENCY_OPTIONS } from '@/shared/library-download-concurrency';

export function useDownloadConcurrency() {
  return Number(downloadPreference.useValue());
}

export function setDownloadConcurrency(value: number) {
  if (isDownloadConcurrency(value)) downloadPreference.setValue(String(value));
}
