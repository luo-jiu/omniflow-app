import type { FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import type { SystemWorkspaceView } from '@/features/system-workspace/types';
import { findFileLabelPreset } from '@/shared/file-label-presets';

export type LibraryPanelTab = SystemWorkspaceView | FileLabelOrderKey | 'recent' | 'marks';

export function isLabelTab(tab: LibraryPanelTab | null): tab is FileLabelOrderKey {
  return typeof tab === 'number' || Boolean(findFileLabelPreset(tab));
}

export function panelTabId(tab: LibraryPanelTab) {
  return isLabelTab(tab) ? `file-label:${tab}` : `system:${tab}`;
}

export const recentId = panelTabId('recent');
export const marksId = panelTabId('marks');
