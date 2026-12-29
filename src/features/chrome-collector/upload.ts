import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';
import { createUploadTaskInput, freezeUploadDeliveryTarget } from '@/modules/upload-center/services/upload-delivery-adapter';
import { recheckDirectUpload, UploadCommitUnknownError, UploadReceiptError } from '@/modules/upload-center/services/upload-direct';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { UploadSessionRequestError } from '@/modules/upload-center/services/upload-session.api';
import {
  CollectorFailure, type CollectorProof, type CollectorTarget, type CollectorUploadResult, type StagedImage,
} from '@/shared/chrome-collector';
import { auth } from '@/utils/auth';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { uploadManager } from '@/utils/uploadManager';

const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const hasText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const validTarget = ({ libraryId, parentId }: CollectorTarget) => positive(libraryId) && positive(parentId);
const validOperation = (id: string) => hasText(id) && id.trim() === id && new TextEncoder().encode(id).length <= 128;
const currentAccount = () => createUserViewerAccountScope(Number(auth.getUserInfo()?.id));

function captureOwner() {
  const owner = captureUploadOwner();
  const accountScope = currentAccount();
  const backendScope = API_CONFIG.BASE_URL;
  const current = () => !!accountScope && owner.current() && !!auth.getToken() && currentAccount() === accountScope;
  const assert = () => {
    if (!current()) throw new CollectorFailure('sessionChanged');
  };

  // 直传和核对均已比对初始化的对象键。回执是提交时的快照，只通知本窗重读原目录。
  function saved(receipt: unknown, target: CollectorTarget, fileSize: number): CollectorUploadResult {
    const node = receipt as { id: number; name: string; ext?: string; libraryId: number; parentId: number; type: string; fileSize: number } | null;
    if (!accountScope || !current() || !node || !positive(node.id) || node.id === target.parentId
      || node.type !== 'file' || node.libraryId !== target.libraryId || node.parentId !== target.parentId
      || node.fileSize !== fileSize || !hasText(node.name)) return { state: 'unknown' };
    notifyLibraryNodesMutated({ accountScope, backendScope, libraryId: target.libraryId, affectedParentIds: [target.parentId] });
    return { state: 'saved', nodeId: node.id, fileName: buildFileFullName(node.name, typeof node.ext === 'string' ? node.ext : undefined) };
  }
  return { assert, current, saved };
}

function failure(reason: unknown): CollectorUploadResult {
  if (reason instanceof CollectorFailure) {
    return reason.code === 'cancelled' ? { state: 'cancelled' } : { state: 'failed', error: reason.code };
  }
  if (reason instanceof UploadSessionRequestError) {
    if (reason.status === 401) return { state: 'failed', error: 'sessionChanged' };
    if (reason.status === 403 || reason.status === 423) return { state: 'failed', error: 'accessDenied' };
  }
  return { state: 'failed', error: 'uploadFailed' };
}

export async function uploadCollectedImage({
  image, target, operationId, signal, checkTarget, onProgress,
}: {
  image: StagedImage;
  target: CollectorTarget;
  operationId: string;
  signal: AbortSignal;
  checkTarget: () => Promise<void>;
  onProgress: (percent: number) => void;
}): Promise<CollectorUploadResult> {
  if (signal.aborted) return { state: 'cancelled' };
  if (!validTarget(target)) return { state: 'failed', error: 'targetInvalid' };
  if (!validOperation(operationId) || !hasText(image.filePath) || !positive(image.size)
    || !image.mimeType.startsWith('image/') || !hasText(image.fileName) || /[\\/]/u.test(image.fileName)) {
    return { state: 'failed', error: 'uploadFailed' };
  }
  const destination = freezeUploadDeliveryTarget({ ...target, fileName: image.fileName });
  const file = { path: image.filePath, name: destination.fileName, type: image.mimeType, size: image.size } as File & { path: string };
  const owner = captureOwner();
  const beforeStart = () => {
    signal.throwIfAborted();
    owner.assert();
  };
  const verifyTarget = async () => {
    beforeStart();
    await checkTarget();
    beforeStart();
  };
  try {
    await verifyTarget();
    beforeStart();
  } catch (error) {
    return signal.aborted ? { state: 'cancelled' } : failure(error);
  }
  const batch = uploadManager.createBatch([{
    ...createUploadTaskInput(file, destination),
    clientOperationId: operationId, verifyDestination: true, strictParent: true,
    conflictPolicy: 'auto_rename', retryInUploadCenter: false, beforeStart, beforeCommit: verifyTarget,
  }], {
    onEvent(event) {
      if (event.type !== 'task' || !owner.current()) return;
      if (event.reason === 'PROGRESS') onProgress(Math.min(99, event.task.progress.percentage));
      if (event.reason === 'SUCCESS') onProgress(100);
    },
  });

  signal.addEventListener('abort', batch.cancelAll, { once: true });
  if (signal.aborted) batch.cancelAll();
  try {
    // 一旦发出 complete，队列将拒绝取消。此后只按原任务的回执结算。
    const [terminal, results] = await Promise.all([batch.terminal, batch.done]);
    const [result] = results;
    if (results.length !== 1 || !result || terminal === 'unknown') return { state: 'unknown' };
    if (terminal === 'completed') return owner.saved(result.value, destination, file.size);
    if (terminal === 'cancelled') return { state: 'cancelled' };
    const { reason } = result;
    if (reason instanceof UploadCommitUnknownError) {
      const proof = reason.destination;
      if (reason.clientOperationId !== operationId || !hasText(reason.uploadId) || !hasText(proof?.storageKey)
        || proof.libraryId !== destination.libraryId
        || proof.parentId !== destination.parentId || proof.fileSize !== file.size) return { state: 'unknown' };
      return { state: 'unknown', proof: { uploadId: reason.uploadId, storageKey: proof.storageKey, fileSize: proof.fileSize } };
    }
    if (reason instanceof UploadReceiptError) return { state: 'unknown' };
    return owner.current() ? failure(reason) : { state: 'failed', error: 'sessionChanged' };
  } finally {
    signal.removeEventListener('abort', batch.cancelAll);
  }
}

export async function reconcileCollectedImage(
  target: CollectorTarget, operationId: string, proof: CollectorProof,
): Promise<CollectorUploadResult> {
  if (!validTarget(target) || !validOperation(operationId) || !hasText(proof?.uploadId)
    || !hasText(proof.storageKey) || !positive(proof.fileSize)) return { state: 'unknown' };
  const owner = captureOwner();
  const { uploadId, storageKey, fileSize } = proof;
  const destination = { libraryId: target.libraryId, parentId: target.parentId, storageKey, fileSize };
  const pending = new UploadCommitUnknownError(uploadId, operationId, undefined, destination);
  const unknown: CollectorUploadResult = { state: 'unknown', proof: { uploadId, storageKey, fileSize } };
  try {
    const receipt = await recheckDirectUpload(pending, owner.assert);
    const result = owner.saved(receipt, destination, fileSize);
    return result.state === 'saved' ? result : unknown;
  } catch {
    return unknown;
  }
}
