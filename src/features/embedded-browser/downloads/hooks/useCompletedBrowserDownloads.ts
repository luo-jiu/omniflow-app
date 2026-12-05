import React from 'react';
import { capturedOutputWorkflowCoordinator as downloads } from '../../workflows/captured-output-workflow-coordinator';
import { downloadBelongsToLibrary, isDeliveredDownload } from '../types';

export function useCompletedBrowserDownloads(libraryId: number, tabIds: readonly string[]) {
  const tabs = React.useMemo(() => new Set(tabIds), [tabIds]);
  const count = React.useCallback(() => downloads.getSnapshot().filter(row =>
    isDeliveredDownload(row) && downloadBelongsToLibrary(row, libraryId, tabs)).length, [libraryId, tabs]);
  const doneCount = React.useSyncExternalStore(downloads.subscribe, count, count);
  const clearCompleted = React.useCallback(() => downloads.clearCompleted(libraryId, tabs), [libraryId, tabs]);
  return { doneCount, clearCompleted };
}
