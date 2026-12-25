import type { MessageKey } from '@/shared/i18n';
import { fetchNodeDetailById, getFileLink, updateNodeFileContent } from '@/features/file-explorer/services/file.api';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { readTextResource } from '@/service/request/read-text-resource';
import { createTextContentRevision } from './text-viewer-session';

export const textSaveErrorMessage = {
  conflict: 'viewer.text.writeConflict',
  'context-changed': 'viewer.text.writeContextChanged',
  'identity-changed': 'viewer.text.writeIdentityChanged',
  'missing-revision': 'viewer.text.writeRevisionMissing',
} satisfies Record<string, MessageKey>;

export class TextFileSaveError extends Error {
  constructor(readonly reason: keyof typeof textSaveErrorMessage) { super(reason); }
}

export class TextFileConflictError extends TextFileSaveError {
  constructor() { super('conflict'); }
}

export async function saveTextWithRevision(input: {
  nodeId: number; libraryId: number; content: string; baseRevision: string | null; assertCurrent: () => void;
  validationSignal?: AbortSignal;
}, deps = {
  detail: fetchNodeDetailById, link: getFileLink, update: updateNodeFileContent,
  read: readTextResource,
}) {
  const { validationSignal, assertCurrent, nodeId, libraryId, baseRevision, content } = input;
  const checkValidation = () => {
    validationSignal?.throwIfAborted();
    assertCurrent();
  };
  validationSignal?.throwIfAborted();
  if (!baseRevision) throw new TextFileSaveError('missing-revision');
  if (!Number.isSafeInteger(nodeId) || nodeId <= 0 || !Number.isSafeInteger(libraryId) || libraryId <= 0) {
    throw new TextFileSaveError('identity-changed');
  }
  assertCurrent();
  const detail = await deps.detail(nodeId);
  checkValidation();
  if (detail.libraryId !== libraryId || detail.id !== nodeId || detail.type !== 'file') throw new TextFileSaveError('identity-changed');
  let remote = '';
  if (detail.storageKey || Number(detail.fileSize) !== 0) {
    const url = await deps.link(nodeId, libraryId);
    checkValidation();
    remote = await deps.read(url, validationSignal);
    checkValidation();
  }
  const remoteRevision = await createTextContentRevision(remote);
  checkValidation();
  if (remoteRevision !== baseRevision) throw new TextFileConflictError();
  // Once submitted, the conditional write must settle even if the viewer closes.
  try {
    const savedNode = await deps.update({ nodeId, libraryId, content, verifyTextSave: true,
      contentType: detail.mimeType || 'text/plain; charset=utf-8', expectedStorageKey: detail.storageKey || '' });
    return { detail, savedNode };
  } catch (error) {
    if (error instanceof IpcRequestError && error.status === 409) throw new TextFileConflictError();
    throw error;
  }
}

export interface TextSaveFeedback {
  level: 'success' | 'warning';
  messageKey: MessageKey;
}

export function resolveTextSaveFeedback(options: {
  draftCleanupFailed: boolean;
  editedDuringSave: boolean;
  followUpDraftPersisted: boolean;
}): TextSaveFeedback {
  if (options.editedDuringSave && !options.followUpDraftPersisted) {
    return {
      level: 'warning',
      messageKey: 'viewer.text.followUpDraftFailed',
    };
  }
  if (options.draftCleanupFailed) {
    return {
      level: 'warning',
      messageKey: 'viewer.text.draftCleanupFailed',
    };
  }
  return {
    level: 'success',
    messageKey: options.editedDuringSave ? 'viewer.text.savedWithDraft' : 'viewer.text.saved',
  };
}
