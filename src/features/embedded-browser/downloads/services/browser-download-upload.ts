import { uploadManager } from '@/utils/uploadManager';
import { UploadCommitUnknownError, UploadReceiptError } from '@/modules/upload-center/services/upload-direct';
import {
  createUploadTaskInput,
  freezeUploadDeliveryTarget,
} from '@/modules/upload-center/services/upload-delivery-adapter';
import type { BrowserDownloadItem, BrowserDownloadTarget, EmbeddedBrowserDownloadEvent } from '../types';

export type BrowserDownloadUploadResult = {
  status: 'imported' | 'unknown' | 'import-failed';
  nodeId?: number;
  error?: string;
  errorReason?: BrowserDownloadItem['errorReason'];
};

/** One local staged file goes through the ordinary upload queue and yields its actual node receipt. */
export function startBrowserDownloadUpload(
  download: EmbeddedBrowserDownloadEvent,
  directory: BrowserDownloadTarget,
  onProgress: (percent: number) => void,
) {
  const file = {
    name: download.fileName,
    path: download.tempPath,
    // Chunked responses can finish with no Content-Length.
    size: download.receivedBytes || download.totalBytes,
    type: download.mimeType || '',
  } as unknown as File;
  const target = freezeUploadDeliveryTarget({
    fileName: file.name,
    libraryId: directory.libraryId,
    parentId: directory.id,
  });
  let commitStarted = false;
  const batch = uploadManager.createBatch([{
    ...createUploadTaskInput(file, target),
    storageProvider: directory.storageProvider,
    conflictPolicy: 'auto_rename',
    retryInUploadCenter: false,
    beforeCommit: async () => { commitStarted = true; },
  }], {
    onEvent: (event) => {
      if (event.type === 'task') onProgress(event.task.progress.percentage);
    },
  });
  const result = batch.done.then(([outcome]): BrowserDownloadUploadResult => {
    const receipt = outcome?.value as { id?: unknown; data?: { id?: unknown } } | undefined;
    const nodeId = Number(receipt?.data?.id ?? receipt?.id);
    if (outcome?.taskStatus === 'success' && Number.isSafeInteger(nodeId) && nodeId > 0) {
      return { status: 'imported', nodeId };
    }
    const reason = outcome?.reason;
    if (!outcome || outcome.taskStatus === 'success' || reason instanceof UploadCommitUnknownError
      || reason instanceof UploadReceiptError || (outcome.taskStatus === 'canceled' && commitStarted)) {
      return { status: 'unknown', error: '请先到目标目录核对存入结果' };
    }
    if (outcome.taskStatus === 'canceled') return { status: 'import-failed', errorReason: 'import-cancelled' };
    return { status: 'import-failed', error: reason instanceof Error ? reason.message : '存入失败，可重试' };
  });
  return { cancel: batch.cancelAll, result };
}
