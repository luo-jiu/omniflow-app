import React from 'react';
import { loadLibraryDetailWorkspaceState } from '@/features/library-workspace/workspace-state';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { capturedOutputWorkflowCoordinator as downloads } from '../../workflows/captured-output-workflow-coordinator';
import { downloadBelongsToLibrary, type BrowserDownloadTarget, type EmbeddedBrowserDownloadEvent, type LibraryFolderEntry } from '../types';

interface Options {
  onImportSuccess?: (payload: {
    download: EmbeddedBrowserDownloadEvent;
    targetFolder: LibraryFolderEntry;
  }) => void | Promise<void>;
}

export function useEmbeddedBrowserDownloadImport(libraryId: number, options?: Options) {
  const allItems = React.useSyncExternalStore(downloads.subscribe, downloads.getSnapshot, downloads.getSnapshot);
  const tabIds = React.useMemo(() => new Set(loadLibraryDetailWorkspaceState(`library:${libraryId}`).browserTabs.map(tab => tab.id)), [libraryId]);
  const items = React.useMemo(() => allItems.filter(row => downloadBelongsToLibrary(row, libraryId, tabIds)), [allItems, libraryId, tabIds]);
  const onImportSuccess = options?.onImportSuccess;
  React.useEffect(() => downloads.subscribeImports(row => {
    if (row.target?.libraryId !== libraryId || !onImportSuccess) return;
    const targetFolder = row.target;
    void Promise.resolve().then(() => onImportSuccess({ download: row.download, targetFolder }))
      .catch(error => runtimeLogger.warn('浏览器下载导入后刷新目录失败', error));
  }), [libraryId, onImportSuccess]);

  const chooseTarget = React.useCallback((id: string, folder: Omit<BrowserDownloadTarget, 'libraryId'>) => (
    downloads.chooseTarget(id, { ...folder, libraryId })
  ), [libraryId]);

  return {
    items, chooseTarget, clearTarget: downloads.clearTarget,
    cancelDownload: downloads.cancelDownload,
    discard: downloads.discard,
    retryImport: downloads.retryImport,
    retryCapture: downloads.retryCapture,
    saveToDesktop: downloads.saveToDesktop,
  };
}
