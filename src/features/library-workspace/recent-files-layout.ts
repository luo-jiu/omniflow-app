import { useListGridMode } from '@/components/ui/use-list-grid-mode';
import { useFileLabelGridSize } from '@/features/file-labels/hooks/useFileLabelGridSize';

export function recentFilesViewKey(backendScope: string, accountScope: string | null, libraryId: number) {
  return 'recent-files-view:' + JSON.stringify([backendScope, accountScope, libraryId]);
}

export function useRecentFilesLayout(storageKey: string) {
  const { mode, changeView } = useListGridMode(storageKey, 'grid');
  const gridSize = useFileLabelGridSize('omniflow:recent-grid-size:v1', 128);
  return { mode, changeView, gridSize };
}
