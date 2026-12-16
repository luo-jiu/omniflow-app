import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import type { UploadPartBatchSender, UploadStreamPartSender } from '@/modules/upload-center/services/upload-direct';
import { uploadManager } from '@/utils/uploadManager';
import { UploadCommitUnknownError, UploadReceiptError, UploadStreamUnsupportedError } from '@/modules/upload-center/services/upload-direct';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import {
  createUploadTaskInput,
  freezeUploadDeliveryTarget,
} from '@/modules/upload-center/services/upload-delivery-adapter';
import type { BrowserDownloadItem, BrowserDownloadTarget, EmbeddedBrowserDownloadEvent } from '../types';

export type BrowserDownloadUploadResult = {
  status: 'imported' | 'unknown' | 'import-failed';
  nodeId?: number;
  byteLength?: number;
  stageInstead?: boolean;
  error?: string;
  errorReason?: BrowserDownloadItem['errorReason'];
};

class StageRemuxError extends Error {}

async function sendCapture<T>(
  downloadId: string, signal: AbortSignal, send: (host: Window['electronEmbeddedBrowser']) => Promise<T>,
) {
  signal.throwIfAborted();
  const host = window.electronEmbeddedBrowser;
  const cancel = () => { void host.cancelDownload(downloadId).catch(() => false); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await send(host);
  } catch {
    throw new Error(getTranslator(getCurrentAppLanguage())('capture.panel.downloadFailed'));
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

function streamOutput(downloadId: string, received: (size: number) => void): UploadStreamPartSender {
  return async ({ signal, ...ticket }) => {
    const receipt = await sendCapture(downloadId, signal, host => host.sendCaptureStreamPart({ downloadId, ...ticket }));
    if ('stage' in receipt) throw new StageRemuxError(getTranslator(getCurrentAppLanguage())('capture.panel.downloadFailed'));
    received(receipt.byteLength);
    return receipt;
  };
}

function streamParts(downloadId: string): UploadPartBatchSender {
  return ({ uploadId, parts, signal }) => sendCapture(downloadId, signal, host =>
    host.sendCaptureUploadParts({ downloadId, uploadId, parts }));
}

/** The queue owns delivery and reconciliation for both staged files and live bodies. */
export function startBrowserDownloadUpload(
  download: EmbeddedBrowserDownloadEvent,
  directory: BrowserDownloadTarget,
  onProgress: (percent: number, committing?: boolean) => void,
) {
  const file = {
    name: download.fileName,
    path: download.tempPath,
    // Chunked responses can finish with no Content-Length.
    size: download.streamReady ? download.totalBytes : download.receivedBytes || download.totalBytes,
    type: download.mimeType || '',
  } as unknown as File;
  const target = freezeUploadDeliveryTarget({
    fileName: file.name,
    libraryId: directory.libraryId,
    parentId: directory.id,
  });
  const owner = captureUploadOwner();
  const unmeasured = download.streamReady && download.totalBytes === 0;
  let byteLength = 0;
  const sender = unmeasured
    ? { sendStreamPart: streamOutput(download.downloadId, size => { byteLength += size; }) }
    : download.streamReady ? { sendPartBatch: streamParts(download.downloadId) } : undefined;
  // Staged captures keep their original ID through fallback, recovery and retry.
  const capture = !!sender || download.downloadId.startsWith('hls-save-') || download.downloadId.startsWith('capture-save-');
  let queueTimer: ReturnType<typeof setInterval> | undefined;
  let commitStarted = false;
  const batch = uploadManager.createBatch([{
    ...createUploadTaskInput(file, target),
    storageProvider: directory.storageProvider,
    beforeStart: owner.assert,
    ...sender,
    ...(capture && { strictParent: true }),
    conflictPolicy: 'auto_rename',
    retryInUploadCenter: false,
    beforeCommit: async () => {
      commitStarted = true;
      if (download.streamReady) onProgress(100, true);
    },
  }], {
    onEvent: (event) => {
      if (download.streamReady && event.type === 'task' && event.reason === 'ENQUEUE') {
        // Only the original renderer can confirm this offer is still in its queue.
        queueTimer = setInterval(() => {
          if (!owner.current()) return clearInterval(queueTimer);
          void window.electronEmbeddedBrowser.keepCaptureUploadQueued(download.downloadId)
            .then(waiting => { if (!waiting) clearInterval(queueTimer); })
            .catch(() => clearInterval(queueTimer));
        }, 60_000);
      } else {
        clearInterval(queueTimer);
      }
      if (event.type === 'task') onProgress(event.task.progress.percentage);
    },
  });
  const result = batch.done.then(([outcome]): BrowserDownloadUploadResult => {
    const receipt = outcome?.value as { id?: unknown; data?: { id?: unknown } } | undefined;
    const nodeId = Number(receipt?.data?.id ?? receipt?.id);
    if (outcome?.taskStatus === 'success' && Number.isSafeInteger(nodeId) && nodeId > 0) {
      return { status: 'imported', nodeId, ...(unmeasured && { byteLength }) };
    }
    const reason = outcome?.reason;
    if (unmeasured && !commitStarted && outcome?.taskStatus === 'failed' && owner.current()
        && (reason instanceof StageRemuxError || reason instanceof UploadStreamUnsupportedError)) {
      uploadManager.clearTaskRecords(batch.taskIds);
      return { status: 'import-failed', stageInstead: true };
    }
    if (!outcome || outcome.taskStatus === 'success' || reason instanceof UploadCommitUnknownError
      || reason instanceof UploadReceiptError || (outcome.taskStatus === 'canceled' && commitStarted)) {
      return { status: 'unknown', error: '请先到目标目录核对存入结果' };
    }
    if (outcome.taskStatus === 'canceled') return { status: 'import-failed', errorReason: 'import-cancelled' };
    return { status: 'import-failed', error: reason instanceof Error ? reason.message : '存入失败，可重试' };
  });
  return { cancel: batch.cancelAll, result };
}
