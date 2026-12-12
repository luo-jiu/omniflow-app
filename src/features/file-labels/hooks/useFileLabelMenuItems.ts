import { useCallback } from 'react';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';
import { useI18n } from '@/shared/i18n/react';
import { buildQuickFileLabelEntries, getQuickFileLabelAction } from '../services/file-label-quick-actions';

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
  const { fileLabelPicker, fileLabelBadges } = useLibraryWorkspaceControls();
  const { t } = useI18n();
  return useCallback((
    libraryId: number | null | undefined,
    nodeId: number | null | undefined,
    targetName?: string,
  ): ViewerMenuItem[] => {
    if (!fileLabelPicker || fileLabelPicker.libraryId !== libraryId || !isFileLabelTarget(nodeId)) return [];
    const { open, prefetch, getCheckedPresets, togglePreset, quickLabels, isQuickLabelChecked, toggleQuickLabel } = fileLabelPicker;
    prefetch?.(nodeId);
    const items: ViewerMenuItem[] = [];
    if (quickLabels && toggleQuickLabel) {
      const entries = buildQuickFileLabelEntries(quickLabels, label => isQuickLabelChecked?.(nodeId, label) ?? false);
      if (entries.length) items.push(
        {
          key: 'quick-file-label-colors',
          type: 'file-label-palette',
          entries,
          onSelect: (key: string) => {
            const label = quickLabels.find(label => getQuickFileLabelAction(label) === key);
            if (!label) return;
            const edit = toggleQuickLabel(nodeId, label);
            if (edit && fileLabelBadges?.libraryId === libraryId) return fileLabelBadges.store.trackEdit(nodeId, edit);
            return edit;
          },
        },
      );
    } else if (togglePreset) items.push(
      {
        key: 'quick-file-label-colors',
        type: 'file-label-palette',
        checkedPresets: getCheckedPresets?.(nodeId) ?? [],
        onSelect: (presetKey: FileLabelPresetKey) => togglePreset(nodeId, presetKey),
      },
    );
    items.push({
      key: 'file-labels',
      label: t('files.menu.tags'),
      actionIcon: 'file-labels',
      onClick: () => open(nodeId, targetName),
    });
    return items;
  }, [fileLabelBadges, fileLabelPicker, t]);
}

export function useImageFileLabelMenu(libraryId: number | null) {
  const { fileLabelBadges, fileLabelPicker } = useLibraryWorkspaceControls();
  const labelItems = useFileLabelMenuItems();
  return useCallback((items: ViewerMenuItem[], nodeId: number, name?: string) => {
    if (!fileLabelPicker || fileLabelPicker.libraryId !== libraryId || !isFileLabelTarget(nodeId)) return items;
    const append = (ready: boolean) => {
      const labels = labelItems(libraryId, nodeId, name);
      // On a slow or unavailable connection keep the picker, without guessing any checkmarks.
      const visible = ready ? labels : labels.filter(item => !('type' in item));
      return [...items, { type: 'divider' as const, key: 'divider-file-labels' }, ...visible];
    };
    const waiting = fileLabelBadges?.libraryId === libraryId && fileLabelBadges.store.prepareMenu(nodeId);
    return waiting ? waiting.then(append) : append(true);
  }, [fileLabelBadges, fileLabelPicker, labelItems, libraryId]);
}
