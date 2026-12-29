import { useCallback, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { ListGridSwitch } from '@/components/ui/list-grid-switch';
import { WorkspaceToolbarCount } from '@/components/ui/workspace-view-mode-controls';
import { useFileLabelGridZoom } from '@/features/file-labels/hooks/useFileLabelGridSize';
import { useFileListPreviews } from '@/features/file-labels/hooks/useFileListPreviews';
import { FileResults } from '@/features/file-labels/components/FileResults';
import type { FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { useFileResultTree, type NodeRow } from '@/features/file-labels/hooks/useFileResultTree';
import { createLabelPages } from '@/features/file-labels/services/file-label-pages';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentMetadataChange } from '@/features/file-viewer/services/recent-files';
import { isMediaDirectoryType } from '@/shared/file-viewer-types';
import { useI18n } from '@/shared/i18n/react';
import { recentFilesViewKey, useRecentFilesLayout } from './recent-files-layout';
import { RecentFilesSkeleton } from './RecentFilesSkeleton';
import { RecentFeedback, RecentFrame, RecentScroll } from './recent-files-page.styles';

interface RecentFilesPageProps {
  libraryId: number;
  accountScope: string | null;
  backendScope: string;
  active: boolean;
  retainPreviews?: boolean;
  renderToolbar?: (controls: ReactNode) => ReactNode;
  onOpen: (nodeId: number) => void;
  onReveal?: (node: FileLabelResult) => void;
}

export default function RecentFilesPage(props: RecentFilesPageProps) {
  const scope = recentFilesViewKey(props.backendScope, props.accountScope, props.libraryId);
  return <RecentFilesList key={scope} storageKey={scope} {...props} />;
}

function RecentFilesList({ libraryId, accountScope, backendScope, active, retainPreviews = active, onOpen, onReveal, renderToolbar, storageKey }:
  RecentFilesPageProps & { storageKey: string }) {
  const { t } = useI18n();
  const { mode, changeView, gridSize } = useRecentFilesLayout(storageKey);
  const isGrid = mode === 'grid';
  useFileLabelGridZoom(active && isGrid, gridSize.changeSize);
  const [revision, reloadPreviews] = useReducer((value: number) => value + 1, 0);
  const pages = useMemo(() => createLabelPages(libraryId, 0), [libraryId]);
  const invalidate = useCallback((change: RecentMetadataChange) => {
    pages.invalidateChildren();
    if (change === 'refresh') reloadPreviews();
  }, [pages]);
  const { entries, loading, error, remove, refresh } = useRecentFiles(accountScope, backendScope, libraryId, active, invalidate);
  const initialLoading = loading && entries.length === 0 && !error;
  const visits = useMemo(() => new Map(entries.map(entry => [entry.id, entry])), [entries]);
  const viewport = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    containerRef(element);
  }, [containerRef]);
  const tree = useFileResultTree({
    pages, rootEntries: entries, viewport, visible: active, isGrid, scope: storageKey,
  });
  const { selection, previewNodes } = tree;
  const previews = useFileListPreviews({
    viewportRef: viewport, nodes: previewNodes, libraryId, accountScope, folderNodeId: libraryId,
    reloadToken: revision, active, retainPreviews, layout: mode,
  });
  const [removeFailed, setRemoveFailed] = useState(false);

  function activate(row: NodeRow) {
    if (row.node.type === 'dir' && !isMediaDirectoryType(row.node.builtInType?.toUpperCase())) {
      if (isGrid) changeView('list');
      tree.toggle(row);
    } else onOpen(row.node.id);
  }

  async function removeEntries(targets: NodeRow[]) {
    try {
      const records = targets.flatMap(({ node }) => visits.get(node.id) ?? []);
      await remove(records);
      setRemoveFailed(false);
      return records.map(record => record.id);
    } catch {
      setRemoveFailed(true);
      return [];
    }
  }

  return (
    <RecentFrame aria-label={t('recent.title')} hidden={!active}>
      {active && renderToolbar?.(<>
        {(entries.length > 0 || (!loading && !error)) && (
          <WorkspaceToolbarCount data-recent-count="">{t('recent.itemCount', { count: entries.length })}</WorkspaceToolbarCount>
        )}
        <ListGridSwitch label={t('recent.displayMode')} mode={mode} onChange={next => {
          selection.clearSelection();
          changeView(next);
        }} />
      </>)}
      <RecentScroll data-workspace-scroll data-scroll-under-tabs={isGrid ? '' : undefined}
        ref={setViewport} onPointerDown={selection.onPointerDown}
        onDragStart={isGrid ? event => event.preventDefault() : undefined}>
        {error && <RecentFeedback role="alert">{t('recent.readFailed')}<button type="button" onClick={refresh}>{t('common.retry')}</button></RecentFeedback>}
        {initialLoading && <>
          <p className="recent-loading" role="status">{t('recent.loading')}</p>
          <RecentFilesSkeleton mode={mode} style={isGrid ? gridSize.style : undefined} />
        </>}
        {entries.length === 0 && !error && !loading && <p className="recent-empty" role="status">{t('recent.empty')}</p>}
        {!initialLoading && <FileResults tree={tree} gridStyle={isGrid ? gridSize.style : undefined}
          previews={previews} getTime={({ node }) => visits.get(node.id)?.openedAt ?? Number.NaN} getTags={({ node }) => badgesByNode.get(node.id)}
          active={active} scope={storageKey + ':' + mode} libraryId={libraryId}
          onOpen={activate} onReveal={onReveal} revision={revision}
          removal={{ kind: 'recent', eligible: targets => targets.filter(({ node }) => visits.has(node.id)), run: removeEntries }} />}
      </RecentScroll>
      {removeFailed && <RecentFeedback role="alert">{t('recent.removeFailed')}</RecentFeedback>}
    </RecentFrame>
  );
}
