import React from 'react';
import { useFileLabelManagementDialogs } from '@/features/file-labels/hooks/useFileLabelManagementDialogs';
import type { useLibraryFileLabels } from '../useLibraryFileLabels';

type Labels = ReturnType<typeof useLibraryFileLabels>;

export function usePanelLabelManagement(
  libraryTitle: string | undefined,
  fileLabels: Pick<Labels, 'scopeKey' | 'refreshFromServer' | 'renameLabel' | 'deleteLabel'>,
  closePanelTabs: (ids: readonly number[]) => void,
) {
  // Catalog changes may settle after the user has switched tabs or left the library.
  const livePanelCloser = React.useRef<{ scope: string; close: typeof closePanelTabs }>();
  React.useLayoutEffect(() => {
    livePanelCloser.current = { scope: fileLabels.scopeKey, close: closePanelTabs };
    return () => { livePanelCloser.current = undefined; };
  }, [fileLabels.scopeKey, closePanelTabs]);
  const { scopeKey: labelScopeKey, refreshFromServer } = fileLabels;
  const closeDeletedLabels = React.useCallback((ids: readonly number[]) => {
    const live = livePanelCloser.current;
    if (live?.scope === labelScopeKey) live.close(ids);
  }, [labelScopeKey]);
  const refreshFileLabels = React.useCallback(async () => {
    const removed = await refreshFromServer();
    if (removed?.length) closeDeletedLabels(removed);
  }, [closeDeletedLabels, refreshFromServer]);
  const dialogs = useFileLabelManagementDialogs({
    scopeKey: fileLabels.scopeKey,
    libraryTitle,
    onRename: fileLabels.renameLabel,
    onDelete: async tag => {
      if (await fileLabels.deleteLabel(tag)) closeDeletedLabels([tag.id]);
    },
  });
  return { refreshFileLabels, ...dialogs };
}
