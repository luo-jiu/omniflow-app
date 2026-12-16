import { uploadManager } from '@/utils/uploadManager';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { captureUploadOwner } from '@/modules/upload-center/services/upload-owner';
import {
  AUTO_IMPORT_MAX_FILES_PER_BATCH,
  getAutoImportEnabled,
  getAutoImportWatchDirectory,
} from './settings';
import {
  claimAutoImportFilesFromDesktop,
  cleanupAutoImportStagedFile,
} from '../services/desktop-auto-import.api';

export interface AutoImportTickParams {
  libraryId: number;
  rootNodeId: number;
  onNodeCreated?: (newNode: unknown) => void;
}

function buildAutoImportGroupId(): string {
  return `auto-import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function runAutoImportTick(params: AutoImportTickParams): Promise<void> {
  if (!getAutoImportEnabled()) {
    return;
  }

  const watchDirectory = getAutoImportWatchDirectory();

  // Claiming moves the original file into staging and may outlive the initiating session.
  const owner = captureUploadOwner();
  const files = await claimAutoImportFilesFromDesktop(
    watchDirectory,
    AUTO_IMPORT_MAX_FILES_PER_BATCH,
  );
  if (!files.length) {
    return;
  }

  const groupId = buildAutoImportGroupId();
  const tasks = files.map((item) => ({
    file: item.file,
    beforeStart: owner.assert,
    afterCommit: (node: unknown) => {
      void cleanupAutoImportStagedFile(item.file.path).catch(error => {
        runtimeLogger.warn('cleanup auto-import staged file failed', error);
      });
      if (owner.current()) params.onNodeCreated?.(node);
    },
    parentId: params.rootNodeId,
    libraryId: params.libraryId,
    relativePath: item.relativePath,
    folderGroupId: groupId,
  }));

  uploadManager.createBatch(tasks);
}
