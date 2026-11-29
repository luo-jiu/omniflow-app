import { useCallback } from 'react';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';

function isFileLabelTarget(nodeId: number | null | undefined): nodeId is number {
  return typeof nodeId === 'number' && Number.isSafeInteger(nodeId) && nodeId > 0;
}

export function usePrefetchFileLabelMenu(libraryId: number | null | undefined) {
  const { fileLabelPicker } = useLibraryWorkspaceControls();
  return useCallback((nodeId: number) => {
    if (fileLabelPicker && fileLabelPicker.libraryId === libraryId && isFileLabelTarget(nodeId)) fileLabelPicker.prefetch?.(nodeId);
  }, [fileLabelPicker, libraryId]);
}

export function useFileLabelMenuItems() {
  const { fileLabelPicker } = useLibraryWorkspaceControls();
  return useCallback((
    libraryId: number | null | undefined,
    nodeId: number | null | undefined,
    targetName?: string,
  ): ViewerMenuItem[] => {
    if (!fileLabelPicker || fileLabelPicker.libraryId !== libraryId || !isFileLabelTarget(nodeId)) return [];
    const { getCheckedPresets, open, prefetch, togglePreset } = fileLabelPicker;
    prefetch?.(nodeId);
    const items: ViewerMenuItem[] = [];
    if (togglePreset) items.push(
      { key: 'divider-file-labels', type: 'divider' },
      {
        key: 'quick-file-label-colors',
        type: 'file-label-palette',
        checkedPresets: getCheckedPresets?.(nodeId) ?? [],
        onSelect: presetKey => togglePreset(nodeId, presetKey),
      },
    );
    items.push({
      key: 'file-labels',
      label: '标签…',
      actionIcon: 'file-labels',
      onClick: () => open(nodeId, targetName),
    });
    return items;
  }, [fileLabelPicker]);
}
