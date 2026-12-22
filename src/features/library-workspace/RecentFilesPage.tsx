import { useCallback, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { IconMore } from '@douyinfe/semi-icons';
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { ListGridSwitch } from '@/components/ui/list-grid-switch';
import { useListGridMode } from '@/components/ui/use-list-grid-mode';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { isDownloadExcluded } from '@/features/file-identity/download-policy';
import { getNodeTypeLabel } from '@/features/file-identity';
import { FileGridArtwork, FileGridItem } from '@/features/file-labels/components/FileGridItem';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { FileVideoPreview } from '@/features/file-labels/components/FileLabelVideoCard';
import { PreviewSlot } from '@/features/file-labels/components/file-label-results.styles';
import { useFileLabelGridSize, useFileLabelGridZoom } from '@/features/file-labels/hooks/useFileLabelGridSize';
import { getSingleVideoNodeId } from '@/features/file-labels/hooks/useFileLabelVideoSources';
import { useFileListBlur } from '@/features/file-labels/hooks/useFileListBlur';
import { useFileListPreviews } from '@/features/file-labels/hooks/useFileListPreviews';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentFileEntry } from '@/features/file-viewer/services/recent-files';
import { useI18n } from '@/shared/i18n/react';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { createRecentDateFormatter } from './recent-file-dates';
import { RecentFeedback, RecentFrame, RecentGrid, RecentList, RecentRow, RecentScroll, RecentTile } from './recent-files-page.styles';

interface RecentFilesPageProps {
  libraryId: number;
  accountScope: string | null;
  backendScope: string;
  active: boolean;
  retainPreviews?: boolean;
  renderToolbar?: (controls: ReactNode) => ReactNode;
  onOpen: (nodeId: number) => void;
}

function displayName(entry: RecentFileEntry) {
  return entry.type === 'file' ? buildFileFullName(entry.name, entry.ext) : entry.name;
}

export default function RecentFilesPage(props: RecentFilesPageProps) {
  const scope = JSON.stringify([props.backendScope, props.accountScope, props.libraryId]);
  return <RecentFilesList key={scope} storageKey={`recent-files-view:${scope}`} {...props} />;
}

function RecentFilesList({ libraryId, accountScope, backendScope, active, retainPreviews = active, onOpen, renderToolbar, storageKey }:
  RecentFilesPageProps & { storageKey: string }) {
  const { locale, t } = useI18n();
  const listId = useId();
  const { mode, changeView } = useListGridMode(storageKey, 'grid');
  const isGrid = mode === 'grid';
  const gridSize = useFileLabelGridSize('omniflow:recent-grid-size:v1', 128);
  useFileLabelGridZoom(active && isGrid, gridSize.changeSize);
  const List = isGrid ? RecentGrid : RecentList;
  const { entries, loading, error, remove, refresh } = useRecentFiles(accountScope, backendScope, libraryId, active);
  const viewport = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    containerRef(element);
  }, [containerRef]);
  const previews = useFileListPreviews({
    viewportRef: viewport, nodes: entries, artworkNodes: entries, libraryId, accountScope, folderNodeId: libraryId,
    reloadToken: 0, active, retainPreviews, layout: mode, recent: true,
  });
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(active, 'recent-files', libraryId);
  const download = useLibraryDownload(active, libraryId, 'recent-files');
  const [selected, setSelected] = useState<number | null>(null);
  const clearSelection = useCallback(() => setSelected(null), []);
  useFileListBlur(viewport, { active, enabled: selected !== null, selectedId: selected, onBlur: clearSelection });
  const [removeFailed, setRemoveFailed] = useState(false);
  const formatDate = createRecentDateFormatter(locale);
  const removeLabel = t('recent.remove');
  const downloadLabel = t('files.menu.download');
  const localMenu = fallback && {
    ...fallback,
    items: fallback.items.map(item => 'label' in item
      ? { ...item, label: item.key === 'download' ? downloadLabel : removeLabel } : item),
  };

  async function removeEntry(entry: RecentFileEntry) {
    try {
      await remove(entry);
      setRemoveFailed(false);
    } catch {
      setRemoveFailed(true);
    }
  }

  function showMenu(event: MouseEvent<HTMLElement>, entry: RecentFileEntry, anchor?: DOMRect) {
    setSelected(entry.id);
    const position = anchor && { x: anchor.left, y: anchor.bottom };
    openMenu(event, [
      ...(isDownloadExcluded(entry) ? [] : [{
        key: 'download', label: downloadLabel, actionIcon: 'download' as const,
        onClick: () => download({ id: entry.id, type: entry.type, name: displayName(entry) }),
      }]),
      { key: 'remove-recent', label: removeLabel, actionIcon: 'delete', onClick: () => removeEntry(entry) },
    ], position);
  }

  return (
    <RecentFrame aria-label={t('recent.title')} hidden={!active}>
      {active && renderToolbar?.(<ListGridSwitch label={t('recent.displayMode')} mode={mode} onChange={next => {
        closeMenu();
        clearSelection();
        changeView(next);
      }} />)}
      <RecentScroll data-scroll-under-tabs ref={setViewport}>
        {(entries.length > 0 || (!loading && !error)) && <div className="recent-heading">
          <h2>{t('recent.title')}</h2>
          <span>{t('recent.itemCount', { count: entries.length })}</span>
        </div>}
        {error && <RecentFeedback role="alert">{t('recent.readFailed')}<button type="button" onClick={refresh}>{t('common.retry')}</button></RecentFeedback>}
        {entries.length === 0 && !error && <p className="recent-empty" role="status">{loading ? t('recent.loading') : t('recent.empty')}</p>}
        {!isGrid && entries.length > 0 && <div className="recent-columns" aria-hidden="true">
          <span>{t('tags.results.name')}</span><span>{t('tags.results.type')}</span>
          <span>{t('tags.sidebar.title')}</span><span>{t('recent.openedAt')}</span>
        </div>}
        <List style={isGrid ? gridSize.style : undefined} aria-label={t('recent.listLabel')}>
          {entries.map(entry => {
            const name = displayName(entry);
            const isSelected = selected === entry.id;
            const tags = badgesByNode.get(entry.id);
            const date = formatDate(entry.openedAt);
            const onContextMenu = (event: MouseEvent<HTMLElement>) => showMenu(event, entry,
              event.clientX === 0 && event.clientY === 0 ? event.currentTarget.getBoundingClientRect() : undefined);
            const openProps = {
              className: 'recent-open',
              'aria-label': t('recent.open', { name }),
              title: isGrid ? `${entry.path || name}\n${date.title}` : entry.path || name,
            };
            const select = () => setSelected(entry.id);
            const open = () => onOpen(entry.id);
            const click = (event: MouseEvent) => { select(); if (event.detail === 0) open(); };
            if (isGrid) {
              return <RecentTile key={entry.id} onContextMenu={onContextMenu}>
                <FileGridItem {...openProps} node={entry} name={name} tags={tags} previews={previews}
                  selected={isSelected} onClick={click} onDoubleClick={open} />
              </RecentTile>;
            }
            const videoId = getSingleVideoNodeId(entry);
            const videoKey = videoId && JSON.stringify([videoId, entry.previewVideoUpdatedAt ?? entry.updatedAt]);
            const preview = <FileGridArtwork node={entry} name={name} previews={previews} />;
            const kind = getNodeTypeLabel(entry, t);
            const metadataId = `${listId}-${entry.id}`;
            return <RecentRow key={entry.id} {...previews.getPreviewAttributes(entry)} onContextMenu={onContextMenu}
              className={isSelected ? 'is-selected' : undefined}>
              <button type="button" {...openProps} aria-describedby={`${metadataId}-kind ${metadataId}-labels`}
                onClick={click} onDoubleClick={open}>
                {videoId ? <span /> : <PreviewSlot aria-hidden="true">{preview}</PreviewSlot>}
                <span className="recent-lines"><span className="recent-name">{name}</span>
                  {entry.path && <span className="recent-path">{entry.path}</span>}
                </span>
                <span className="recent-kind" id={`${metadataId}-kind`} title={kind}>{kind}</span>
                <span className="recent-labels" id={`${metadataId}-labels`}><FileLabelDots tags={tags} /></span>
                <time dateTime={new Date(entry.openedAt).toISOString()} title={date.title}>{date.label}</time>
              </button>
              {videoId && <FileVideoPreview key={videoKey}
                nodeId={videoId} name={name} sources={active ? previews.videoSources : null} retainPreviews={retainPreviews} fallback={preview} />}
              <button type="button" className="recent-more" aria-label={t('recent.moreActions', { name })} aria-haspopup="menu"
                onClick={event => showMenu(event, entry, event.currentTarget.getBoundingClientRect())}><IconMore /></button>
            </RecentRow>;
          })}
        </List>
      </RecentScroll>
      {removeFailed && <RecentFeedback role="alert">{t('recent.removeFailed')}</RecentFeedback>}
      <ViewerContextMenu fallback={localMenu} onClose={closeMenu} ariaLabel={t('recent.menuLabel')} />
    </RecentFrame>
  );
}
