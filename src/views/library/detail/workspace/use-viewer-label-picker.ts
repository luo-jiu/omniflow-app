import React from 'react';
import type { WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import { useFileLabelPicker } from '@/features/file-labels/hooks/useFileLabelPicker';
import type { useWorkspaceFileLabelBadges } from '@/features/file-labels/hooks/useWorkspaceFileLabelBadges';
import { getFileLabelOrderKey, type FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type { useLibraryFileLabels } from '../useLibraryFileLabels';

type Labels = ReturnType<typeof useLibraryFileLabels>;

export function useViewerLabelPicker(
  libraryId: number,
  fileLabels: Pick<Labels, 'accountScope' | 'scopeKey' | 'rememberLabel' | 'onChanged' | 'onCreated' | 'quickLabels'>,
  fileLabelBadges: ReturnType<typeof useWorkspaceFileLabelBadges>,
  openPanelTab: (key: FileLabelOrderKey) => void, isFileWorkspaceActive: boolean, windowCount: number,
) {
  const openFileLabelResults = (tag: TagItem) => {
    if (tag.libraryId !== libraryId) return;
    fileLabels.rememberLabel(tag);
    openPanelTab(getFileLabelOrderKey(tag));
  };
  const { openFileLabelPicker, toggleQuickFileLabel, fileLabelPickerFallback } = useFileLabelPicker({
    libraryId,
    scopeKey: fileLabels.scopeKey,
    onChanged: fileLabels.onChanged,
    onCreated: fileLabels.onCreated,
    onSelect: openFileLabelResults,
  });
  const createFileLabel = React.useCallback(() => openFileLabelPicker({ nodeIds: [], startCreating: true }), [openFileLabelPicker]);
  const viewerFileLabelScope = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    viewerFileLabelScope.current = fileLabels.accountScope && (isFileWorkspaceActive || windowCount > 0)
      ? fileLabels.scopeKey : null;
    return () => { viewerFileLabelScope.current = null; };
  }, [fileLabels.accountScope, fileLabels.scopeKey, isFileWorkspaceActive, windowCount]);
  const viewerFileLabelPicker = React.useMemo<WorkspaceFileLabelPicker | undefined>(() => {
    if (!fileLabelBadges) return undefined;
    const { store } = fileLabelBadges;
    const isActive = () => viewerFileLabelScope.current === fileLabels.scopeKey;
    return {
      libraryId,
      quickLabels: fileLabels.quickLabels,
      isQuickLabelChecked(nodeId, label) {
        return isActive() && Boolean(store.badgesByNode.get(nodeId)?.some(tag => label.presetKey
          ? tag.presetKey === label.presetKey : tag.id === label.id));
      },
      async toggleQuickLabel(nodeId, label) {
        if (!isActive()) return;
        await toggleQuickFileLabel({ nodeIds: [nodeId], label });
        if (isActive()) store.ensure([nodeId]);
      },
      prefetch(nodeId) {
        if (isActive()) store.ensure([nodeId]);
      },
      open(target, targetName) {
        if (!isActive()) return;
        return openFileLabelPicker({ nodeIds: typeof target === 'number' ? [target] : target, targetName });
      },
    };
  }, [fileLabelBadges, fileLabels.quickLabels, fileLabels.scopeKey, libraryId, openFileLabelPicker, toggleQuickFileLabel]);
  return { openFileLabelResults, openFileLabelPicker, toggleQuickFileLabel,
    fileLabelPickerFallback, createFileLabel, viewerFileLabelPicker };
}
