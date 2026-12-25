import { fetchNodeDetailById, uploadLocalPathAndCreateNode } from '@/features/file-explorer/services/file.api';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';
import { createCompletionOperationId, recheckDirectUpload, UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import { auth } from '@/utils/auth';
import { TextFileSaveError } from './text-viewer-save';
import { createTextContentRevision } from './text-viewer-session';

export function captureTextWriteOwner(accountScope: string | null, live: () => boolean) {
  if (!accountScope) return () => false;
  const owner = captureUploadOwner();
  return () => live() && owner.current() && !!auth.getToken()
    && accountScope === createUserViewerAccountScope(Number(auth.getUserInfo()?.id));
}

interface PendingCopy {
  name: string;
  revision: string | null;
  parentId: number;
  error: UploadCommitUnknownError;
}

// One dialog owns its outstanding receipts. Keep no staged path or document body for a retry.
export function createTextSaveAs(nodeId: number, libraryId: number, current: () => boolean) {
  const pending: PendingCopy[] = [];
  const assertCurrent = () => {
    if (!current()) throw new TextFileSaveError('context-changed');
  };
  async function submit(name: string, content: string, onSaved: (parentId: number) => void) {
    assertCurrent();
    if (pending.some(item => item.name === name)) {
      const revision = await createTextContentRevision(content);
      assertCurrent();
      const prior = pending.find(item => item.name === name && (!item.revision || item.revision === revision));
      if (prior) {
        // A missing digest cannot prove this is the same request or a different one.
        if (!prior.revision) throw prior.error;
        await recheckDirectUpload(prior.error, assertCurrent);
        if (current()) onSaved(prior.parentId);
        return;
      }
    }

    const clientOperationId = createCompletionOperationId();
    const detail = await fetchNodeDetailById(nodeId);
    assertCurrent();
    const { parentId } = detail;
    if (detail.id !== nodeId || detail.libraryId !== libraryId || detail.type !== 'file'
      || !Number.isSafeInteger(parentId) || parentId <= 0) throw new TextFileSaveError('identity-changed');
    const staged = await window.electronAPI.createStagedTextFile(name, content);
    try {
      assertCurrent();
      await uploadLocalPathAndCreateNode(staged.filePath, parentId, libraryId, {
        assertCurrent, clientOperationId, conflictPolicy: 'auto_rename', strictParent: true,
      });
      if (current()) onSaved(parentId);
    } catch (error) {
      if (error instanceof UploadCommitUnknownError) {
        const revision = await createTextContentRevision(content).catch(() => null);
        pending.push({ name, revision, parentId, error });
      }
      throw error;
    } finally {
      try { await window.electronAPI.cleanupStagedTextFile(staged.filePath); }
      catch { /* Cleanup failure cannot reverse an upload or its receipt. */ }
    }
  }
  return { current, submit };
}
