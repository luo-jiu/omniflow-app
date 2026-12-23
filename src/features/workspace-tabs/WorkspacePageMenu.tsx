import type { MouseEvent, ReactNode } from 'react';
import { ViewerContextMenu, useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { useI18n } from '@/shared/i18n/react';
import { isPageBackground, workspacePageActions } from './workspace-page-actions';

export function WorkspacePageMenu({ active, id, libraryId, onOpenLocal, onRefresh, children }: {
  active: boolean;
  id: string;
  libraryId: number;
  onOpenLocal: () => void;
  onRefresh: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, id, libraryId);
  function handleMenu(event: MouseEvent<HTMLDivElement>) {
    if (!active || !isPageBackground(event)) return;
    openMenu(event, workspacePageActions(t, onOpenLocal, onRefresh));
  }
  return <div style={{ display: 'contents' }} onContextMenu={handleMenu}>
    {children}
    <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('shell.workspace.pageMenu')} />
  </div>;
}
