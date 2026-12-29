import { runDirectUpload } from '@/modules/upload-center/services/upload-direct';
import {
  UploadBatchHandle,
  UploadBatchOptions,
  UploadManager,
  UploadManagerEvent,
  UploadResult,
  UploadTaskExecutor,
  UploadTaskExecutorPayload,
  UploadTaskInput as UploadTask,
} from '@/modules/upload-center/engine/upload-manager';

const defaultExecutor: UploadTaskExecutor = async (payload: UploadTaskExecutorPayload) => {
  payload.input.beforeStart?.();
  const filePath = (payload.input.file as unknown as { path?: string }).path;
  if (!filePath && !payload.input.sendPartBatch && !payload.input.sendStreamPart) {
    throw new Error('未获取到上传文件的本地路径，无法直传 MinIO');
  }

  const file = payload.input.file;
  return runDirectUpload({
    filePath,
    sendPartBatch: payload.input.sendPartBatch,
    sendStreamPart: payload.input.sendStreamPart,
    fileName: file.name,
    fileSize: file.size,
    contentType: file.type || undefined,
    libraryId: payload.input.libraryId,
    parentId: payload.input.parentId,
    strictParent: payload.input.strictParent,
    storageProvider: payload.input.storageProvider,
    conflictPolicy: payload.input.conflictPolicy,
    ...(payload.input.clientOperationId !== undefined && { clientOperationId: payload.input.clientOperationId }),
    ...(payload.input.verifyDestination !== undefined && { verifyDestination: payload.input.verifyDestination }),
    beforeCommit: payload.input.beforeCommit,
    onProgress: (uploadedBytes, totalBytes) => payload.onProgress(uploadedBytes, undefined, totalBytes),
    setAbort: payload.setAbort,
  });
};

export const uploadManager = new UploadManager(defaultExecutor);
uploadManager.setMaxConcurrent(10);

// The renderer owns its upload batches until they settle, even after its
// workspace window closes. Only queue transitions cross the process boundary.
if (typeof window !== 'undefined' && window.electronWindow?.setUploadActive) {
  let active = false;
  const stop = uploadManager.subscribe(() => {
    const { queued, uploading } = uploadManager.getSummary();
    const next = queued + uploading > 0;
    if (next !== active) {
      active = next;
      window.electronWindow.setUploadActive?.(active);
    }
  });
  import.meta.hot?.dispose(stop);
}

export type {
  UploadBatchHandle,
  UploadBatchOptions,
  UploadManagerEvent,
  UploadResult,
  UploadTask,
};
