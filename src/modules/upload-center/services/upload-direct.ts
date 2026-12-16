import { captureLibraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import {
  abortUploadSession,
  completeUploadSession,
  initUploadSession,
  reconcileUploadCompletion,
  renewUploadSession,
  UploadSessionExpiredError,
  UploadSessionRequestError,
  UploadSessionNotFoundError,
} from './upload-session.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import { captureUploadOwner } from './upload-owner';
import { filePartSender, transferStreamParts, transferUploadParts, type UploadPartBatchSender, type UploadStreamPartSender } from './upload-parts';

export type { UploadPartBatchSender, UploadStreamPartSender } from './upload-parts';

// 心跳间隔从 init 返回的 expiresAt 反推（lease 周期 / 3），避免后端调短 TTL 时前端过期；
// 下界 1min（防 lease 异常短时心跳风暴），上界 8h（防 lease 异常长时心跳缺失被代理/路由 idle kill）。
const HEARTBEAT_MIN_INTERVAL_MS = 60 * 1000;
const HEARTBEAT_MAX_INTERVAL_MS = 8 * 60 * 60 * 1000;
const HEARTBEAT_FALLBACK_INTERVAL_MS = 8 * 60 * 60 * 1000;

function computeHeartbeatIntervalMs(expiresAtIso: string): number {
  const expiresAtMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresAtMs)) return HEARTBEAT_FALLBACK_INTERVAL_MS;
  const remaining = expiresAtMs - Date.now();
  if (remaining <= 0) return HEARTBEAT_MIN_INTERVAL_MS;
  const interval = Math.floor(remaining / 3);
  return Math.min(Math.max(interval, HEARTBEAT_MIN_INTERVAL_MS), HEARTBEAT_MAX_INTERVAL_MS);
}

export interface DirectUploadInput {
  beforeCommit?: () => Promise<void>;
  filePath?: string;
  sendPartBatch?: UploadPartBatchSender;
  sendStreamPart?: UploadStreamPartSender;
  fileName: string;
  fileSize: number;
  contentType?: string;
  libraryId: number;
  parentId: number;
  strictParent?: boolean;
  storageProvider?: string;
  conflictPolicy?: 'error' | 'auto_rename' | 'replace';
  onProgress?: (uploadedBytes: number, totalBytes?: number) => void;
  setAbort?: (aborter: () => Promise<void>) => void;
}

/** Only init can signal this fallback. No bytes have been consumed or committed. */
export class UploadStreamUnsupportedError extends Error {
  readonly retryable = false;
  constructor() {
    super(getTranslator(getCurrentAppLanguage())('upload.feedback.streamUnsupported'));
    this.name = 'UploadStreamUnsupportedError';
  }
}

function isLegacySizeRejection(error: unknown) {
  // Older Go servers require a positive FileSize at JSON binding. Other 400s
  // (invalid destination, storage, etc.) must not trigger a second upload.
  return error instanceof UploadSessionRequestError && error.status === 400
    && /'initUploadRequest\.FileSize'.*failed on the '(?:required|min)' tag/.test(error.apiDetails?.message ?? error.message);
}

export class UploadCommitUnknownError extends Error {
  readonly retryable = false;
  readonly uploadId: string;
  readonly clientOperationId: string;
  readonly cause: unknown;

  constructor(uploadId: string, clientOperationId: string, cause: unknown) {
    super(`上传提交结果暂时无法确认 (operation: ${clientOperationId})`);
    this.name = 'UploadCommitUnknownError';
    this.uploadId = uploadId;
    this.clientOperationId = clientOperationId;
    this.cause = cause;
  }
}

export class UploadReceiptError extends Error {
  readonly retryable = false;
  constructor() { super('上传已返回，但节点回执无效，需要核对提交结果'); }
}

function createCompletionOperationId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  return `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isDefinitiveCompletionFailure(error: unknown): boolean {
  if (error instanceof UploadSessionExpiredError) return true;
  if (error instanceof UploadSessionNotFoundError) return true;
  if (error instanceof UploadSessionRequestError) {
    return error.status >= 400
      && error.status < 500
      && error.status !== 408
      && error.status !== 429;
  }
  return false;
}

function hasReceipt(result: unknown) {
  const payload = result as { id?: unknown; data?: { id?: unknown } } | null;
  const id = payload?.id ?? payload?.data?.id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
}

async function completeWithReconciliation(
  request: Parameters<typeof completeUploadSession>[0],
  assertOwner: () => void,
): Promise<unknown> {
  try {
    const node = await completeUploadSession(request);
    if (!hasReceipt(node)) throw new UploadReceiptError();
    return node;
  } catch (error) {
    if (isDefinitiveCompletionFailure(error)) throw error;
    try {
      assertOwner();
      const status = await reconcileUploadCompletion(request.clientOperationId);
      if (status?.state === 'committed' && hasReceipt(status.node)) return status.node;
    } catch (reconcileError) {
      runtimeLogger.warn('upload completion reconciliation failed', reconcileError);
    }
    throw new UploadCommitUnknownError(request.uploadId, request.clientOperationId, error);
  }
}

function selectUploadSource(input: DirectUploadInput) {
  if (input.sendStreamPart) {
    if (input.fileSize !== 0 || input.sendPartBatch || input.filePath || !input.storageProvider?.trim()
        || !Number.isSafeInteger(input.parentId) || input.parentId <= 0) {
      throw new Error(getTranslator(getCurrentAppLanguage())('upload.feedback.invalidParts'));
    }
    return { stream: input.sendStreamPart };
  }
  if (input.sendPartBatch) return { batch: input.sendPartBatch };
  if (input.filePath) return { batch: filePartSender(input.filePath, input.fileSize, input.contentType) };
  throw new Error(getTranslator(getCurrentAppLanguage())('upload.feedback.readFailed'));
}

export async function runDirectUpload(input: DirectUploadInput): Promise<unknown> {
  const source = selectUploadSource(input);
  const owner = captureUploadOwner();
  const windowScope = captureLibraryWindowScope(input.libraryId);
  const session = await initUploadSession({
    libraryId: input.libraryId,
    parentId: input.parentId,
    strictParent: source.stream ? true : input.strictParent,
    ...(source.stream && { streaming: true }),
    fileName: input.fileName,
    fileSize: input.fileSize,
    contentType: input.contentType || undefined,
    storageProvider: input.storageProvider,
  }).catch(error => {
    if (source.stream && isLegacySizeRejection(error)) {
      owner.assert();
      throw new UploadStreamUnsupportedError();
    }
    throw error;
  });
  const uploadId = session?.uploadId;
  if (typeof uploadId !== 'string' || !uploadId.trim()) {
    throw new Error(getTranslator(getCurrentAppLanguage())('upload.feedback.invalidParts'));
  }

  const controller = new AbortController();
  const { signal } = controller;
  let settling = false;
  let finished = false;
  let cleanup: Promise<void> | undefined;
  let sending: Promise<unknown> | undefined;
  function startSend<T>(send: () => Promise<T>) {
    const pending = Promise.resolve().then(() => {
      signal.throwIfAborted();
      owner.assert();
      return send();
    });
    sending = pending;
    return pending;
  }
  async function stopTransfer() {
    controller.abort(new Error('upload canceled'));
    if (input.sendPartBatch || source.stream) {
      // The stream owner drains in-flight PUTs before its sender settles. Never wait on signing here.
      await sending?.catch(() => undefined);
    } else {
      try { await window.electronAPI.uploadAbort(uploadId); }
      catch (error) { runtimeLogger.warn('uploadAbort failed', error); }
    }
    if (owner.current()) {
      try { await abortUploadSession(uploadId); }
      catch (error) { runtimeLogger.warn('abortUploadSession failed', error); }
    }
  }

  const heartbeat = setInterval(() => {
    if (signal.aborted || settling || !owner.current()) return;
    void renewUploadSession(uploadId).catch(error => runtimeLogger.warn('upload session heartbeat renew failed', error));
  }, computeHeartbeatIntervalMs(session.expiresAt));

  try {
    input.setAbort?.(async () => {
      if (!finished && !settling) await (cleanup ??= stopTransfer());
    });
    signal.throwIfAborted();
    owner.assert();
    if (source.stream && (session.streaming === undefined || session.streaming === false)) {
      throw new UploadStreamUnsupportedError();
    }
    const common = { session, signal, assertOwner: owner.assert, onProgress: input.onProgress };
    const transfer = source.stream
      ? await transferStreamParts({ ...common, send: part => startSend(() => source.stream(part)) })
      : { parts: await transferUploadParts({
        ...common, fileSize: input.fileSize, trackFileProgress: !input.sendPartBatch,
        send: parts => startSend(() => source.batch(parts)),
      }) };
    signal.throwIfAborted();
    owner.assert();
    await input.beforeCommit?.();
    signal.throwIfAborted();
    owner.assert();
    // Past this point cancellation must not race complete, including during reconciliation.
    settling = true;
    const node = await completeWithReconciliation({
      uploadId,
      clientOperationId: createCompletionOperationId(),
      ...transfer,
      conflictPolicy: input.conflictPolicy,
    }, owner.assert);
    publishLibraryWindowChange(windowScope, { kind: 'tree' });
    return node;
  } catch (error) {
    if (!settling || isDefinitiveCompletionFailure(error)) await (cleanup ??= stopTransfer());
    throw error;
  } finally {
    finished = true;
    clearInterval(heartbeat);
  }
}
