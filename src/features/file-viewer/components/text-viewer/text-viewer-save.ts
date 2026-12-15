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
  const { validationSignal } = input;
  validationSignal?.throwIfAborted();
  if (!input.baseRevision) throw new TextFileSaveError('missing-revision');
  input.assertCurrent();
  const detail = await deps.detail(input.nodeId);
  validationSignal?.throwIfAborted();
  if (detail.libraryId !== input.libraryId || detail.id !== input.nodeId || detail.type !== 'file') throw new TextFileSaveError('identity-changed');
  let remote = '';
  if (detail.storageKey || Number(detail.fileSize) !== 0) {
    const url = await deps.link(input.nodeId, input.libraryId);
    validationSignal?.throwIfAborted();
    remote = await deps.read(url, validationSignal);
  }
  const remoteRevision = await createTextContentRevision(remote);
  validationSignal?.throwIfAborted();
  if (remoteRevision !== input.baseRevision) throw new TextFileConflictError();
  input.assertCurrent();
  // Once submitted, the conditional write must settle even if the viewer closes.
  try {
    const savedNode = await deps.update({ nodeId: input.nodeId, libraryId: input.libraryId, content: input.content,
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
