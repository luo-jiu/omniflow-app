import { createLocalChoicePreference } from '@/hooks/createLocalChoicePreference';
import { DEFAULT_DOWNLOAD_CONCURRENCY, DOWNLOAD_CONCURRENCY_OPTIONS, LibraryDownloadQueue } from '@/shared/library-download-concurrency';
import { runtimeLogger } from '@/utils/runtimeLogger';

export const downloadPreference = createLocalChoicePreference(
  'app-library-download-concurrency',
  String(DEFAULT_DOWNLOAD_CONCURRENCY),
  DOWNLOAD_CONCURRENCY_OPTIONS.map(String),
);

// Keep link requests bounded in this renderer. The host also caps file transfers across windows.
const queue = new LibraryDownloadQueue();
let batches = 0;
let unsubscribe: (() => void) | undefined;

function syncLimit() {
  const limit = Number(downloadPreference.getSnapshot());
  void globalThis.window?.electronAPI?.setDownloadConcurrency?.(limit).catch(error => {
    runtimeLogger.warn('Could not update the desktop download limit', error);
  });
  queue.setLimit(limit);
}

export async function runLibraryDownloads<T>(files: readonly T[], save: (file: T) => Promise<void>) {
  if (!files.length) return;
  if (!batches) {
    syncLimit();
    unsubscribe = downloadPreference.subscribe(syncLimit);
  }
  batches++;
  try {
    await queue.run(files, save);
  } finally {
    batches--;
    if (!batches) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  }
}
