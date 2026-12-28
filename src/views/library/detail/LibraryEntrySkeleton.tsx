import { type CSSProperties, type ReactNode, useState } from 'react';
import { useParams } from 'react-router-dom';
import styled from 'styled-components';
import { API_CONFIG } from '@/config/api';
import { DirectoryTitleSkeleton, DirectoryTreeSkeleton } from '@/features/file-explorer/components/directory-tree/DirectoryTreeSkeleton';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { RecentFilesSkeleton } from '@/features/library-workspace/RecentFilesSkeleton';
import { recentFilesViewKey, useRecentFilesLayout } from '@/features/library-workspace/recent-files-layout';
import { useI18n } from '@/shared/i18n/react';
import { ContentArea, DetailWrapper, SidePanel, SidePanelTree } from './frame-styles';
import { loadSidePanelWidth } from './layout-constants';

const Toolbar = styled.div`
  flex: none;
  height: var(--workspace-toolbar-height);
  padding: var(--workspace-toolbar-inset) 18px 0;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 16px;
  -webkit-app-region: drag;

  i {
    width: 15px;
    height: 15px;
    background: var(--app-fill-strong);
    border-radius: var(--app-radius-small);
  }
  [data-shell-part="sidebar"] & { justify-content: flex-end; }
`;

// No workspace providers, cached names, interactive controls or data requests while access is pending.
export function LibraryEntrySkeleton({ width, children }: { width?: number; children?: ReactNode }) {
  const { t } = useI18n();
  return <DetailWrapper data-shell-part="frame" data-library-entry="" role="status"
    aria-busy="true" aria-label={t('common.loadingView')}
    style={width ? { '--side-panel-visual-width': `${width}px` } as CSSProperties : undefined}>
    <div className="workspace-backdrop" style={{ position: 'absolute', inset: 0 }} />
    <SidePanel data-shell-part="sidebar" aria-hidden="true">
      <Toolbar><i /><i /><i /><i /></Toolbar>
      <SidePanelTree data-shell-part="tree">
        <div style={{ paddingTop: 3 }}>
          <DirectoryTitleSkeleton />
          <div style={{ paddingInline: '1px 6px' }}><DirectoryTreeSkeleton /></div>
        </div>
      </SidePanelTree>
    </SidePanel>
    <ContentArea data-shell-part="content" aria-hidden="true">
      <Toolbar><i /><i /><i /><i /></Toolbar>
      {children ?? <RecentFilesSkeleton />}
    </ContentArea>
  </DetailWrapper>;
}

// Only after unlock, match the actual sidebar and recent layout during the cold module import.
export function LoadingLibraryDetail() {
  const libraryId = Number(useParams().id);
  const account = useViewerAccountScope();
  const [width] = useState(() => loadSidePanelWidth(libraryId));
  const { mode, gridSize } = useRecentFilesLayout(recentFilesViewKey(API_CONFIG.BASE_URL, account, libraryId));
  return <LibraryEntrySkeleton width={width}>
    <RecentFilesSkeleton mode={mode} style={gridSize.style} />
  </LibraryEntrySkeleton>;
}
