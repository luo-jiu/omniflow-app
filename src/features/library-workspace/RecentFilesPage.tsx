import { useCallback, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { IconMore } from '@douyinfe/semi-icons';
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { getNodeTypeLabel, resolveNodeFileIdentity } from '@/features/file-identity';
import { FileLabelDocumentThumbnail } from '@/features/file-labels/components/FileLabelDocumentThumbnail';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { FileLabelVideoPoster } from '@/features/file-labels/components/FileLabelVideoPoster';
import { VideoCollectionArtwork } from '@/features/file-labels/components/VideoCollectionArtwork';
import { PreviewSlot } from '@/features/file-labels/components/file-label-results.styles';
import { isFileListThumbnailSupported, useFileListPreviews } from '@/features/file-labels/hooks/useFileListPreviews';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentFileEntry } from '@/features/file-viewer/services/recent-files';
import { useI18n } from '@/shared/i18n/react';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { createRecentDateFormatter } from './recent-file-dates';
import { RecentFeedback, RecentFrame, RecentList, RecentRow, RecentScroll } from './recent-files-page.styles';

interface RecentFilesPageProps {
  libraryId: number;
  accountScope: string | null;
  backendScope: string;
  active: boolean;
  onOpen: (nodeId: number) => void;
}

function displayName(entry: RecentFileEntry) {
  return entry.type === 'file' ? buildFileFullName(entry.name, entry.ext) : entry.name;
}

function videoCoverCandidates(entry: RecentFileEntry) {
  // An empty list is authoritative. Only older servers need the first legacy cover.
  if (entry.previewCoverNodeIds) return entry.previewCoverNodeIds;
  if (entry.previewVideoNodeId) return [];
  return entry.coverNodeIds?.slice(0, 1) ?? [];
}

export default function RecentFilesPage(props: RecentFilesPageProps) {
  return <RecentFilesList key={JSON.stringify([props.backendScope, props.accountScope, props.libraryId])} {...props} />;
}

function RecentFilesList({ libraryId, accountScope, backendScope, active, onOpen }: RecentFilesPageProps) {
  const { locale, t } = useI18n();
  const listId = useId();
  const { entries, loading, error, remove, restore, refresh } = useRecentFiles(accountScope, backendScope, libraryId, active);
  const videoFolderCovers = useMemo(() => new Map(entries
    .filter(entry => entry.type === 'dir' && entry.builtInType === 'VIDEO')
    .map(entry => [entry.id, videoCoverCandidates(entry)])), [entries]);
  const viewport = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    containerRef(element);
  }, [containerRef]);
  const { documentPreviews, videoSources, getCover, thumbnailLoadFailed, getCoverUrls, coverLoadFailed, coverUnavailable } = useFileListPreviews({
    viewportRef: viewport, nodes: entries, artworkNodes: entries, orderedCovers: videoFolderCovers, libraryId, accountScope, folderNodeId: libraryId,
    reloadToken: 0, active, retainPreviews: false, variant: 'grid',
  });
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(active, 'recent-files', libraryId);
  const [selected, setSelected] = useState<number | null>(null);
  const [removed, setRemoved] = useState<RecentFileEntry[]>([]);
  const [actionError, setActionError] = useState<'recent.removeFailed' | 'recent.restoreFailed' | null>(null);
  const [undoPending, setUndoPending] = useState(false);
  const lastRemoved = removed.at(-1);
  const formatDate = createRecentDateFormatter(locale);
  const removeLabel = t('recent.remove');
  const localMenu = fallback && {
    ...fallback,
    items: fallback.items.map(item => 'label' in item && item.key === 'remove-recent'
      ? { ...item, label: removeLabel } : item),
  };

  async function removeEntry(entry: RecentFileEntry) {
    try {
      await remove(entry);
      setActionError(null);
      setRemoved(previous => [...previous.filter(item => item.id !== entry.id), entry]);
    } catch {
      setActionError('recent.removeFailed');
    }
  }

  async function undoRemove(entry: RecentFileEntry) {
    setUndoPending(true);
    try {
      await restore(entry);
      setActionError(null);
      setRemoved(previous => previous.filter(item => item.id !== entry.id));
    } catch {
      setActionError('recent.restoreFailed');
    } finally {
      setUndoPending(false);
    }
  }

  function showMenu(event: MouseEvent<HTMLElement>, entry: RecentFileEntry, anchor?: DOMRect) {
    setSelected(entry.id);
    const position = anchor && { x: anchor.left, y: anchor.bottom };
    openMenu(event, [{ key: 'remove-recent', label: removeLabel, actionIcon: 'delete', onClick: () => removeEntry(entry) }], position);
  }

  function thumbnailImage(id: number | undefined, className?: string) {
    const thumbnail = getCover(id);
    return thumbnail && <img className={className} src={thumbnail.url} alt="" decoding="async" draggable={false}
      onError={() => thumbnailLoadFailed(id, thumbnail.url)} />;
  }

  function renderPreview(entry: RecentFileEntry) {
    if (entry.type === 'dir') {
      const candidates = videoFolderCovers.get(entry.id);
      if (candidates) {
        const id = candidates.find(candidate => !coverUnavailable(candidate));
        const poster = id == null && entry.previewVideoNodeId
          ? <FileLabelVideoPoster nodeId={entry.previewVideoNodeId} updatedAt={entry.previewVideoUpdatedAt}
              sources={videoSources} fallback={null} />
          : thumbnailImage(id);
        return <VideoCollectionArtwork archive={entry.archiveMode === 1} covers={poster ? [poster] : []} />;
      }
      return getFileLabelFolderArtwork(entry.builtInType, entry.archiveMode, getCoverUrls(entry.id), url => coverLoadFailed(entry.id, url))
        ?? getFileLabelFolderArtwork();
    }
    const imageId = entry.coverNodeIds?.[0] ?? entry.id;
    const thumbnail = thumbnailImage(imageId, 'file-label-thumbnail');
    if (thumbnail) return thumbnail;
    const document = documentPreviews.get(entry.id);
    if (document) return <FileLabelDocumentThumbnail preview={document} />;
    const icon = <span className="file-label-preview-icon">{getFileNodeIcon(entry.ext, entry.name, entry)}</span>;
    return (!entry.coverNodeIds?.length || coverUnavailable(imageId)) && resolveNodeFileIdentity(entry).previewKind === 'video'
      ? <FileLabelVideoPoster nodeId={entry.id} updatedAt={entry.updatedAt} sources={videoSources} fallback={icon} />
      : icon;
  }

  return (
    <RecentFrame aria-label={t('recent.title')} hidden={!active}>
      <RecentScroll ref={setViewport}>
        {(entries.length > 0 || (!loading && !error)) && <div className="recent-heading">
          <h2>{t('recent.title')}</h2>
          <span>{t('recent.itemCount', { count: entries.length })}</span>
        </div>}
        {error && <RecentFeedback role="alert">{t('recent.readFailed')}<button type="button" onClick={refresh}>{t('common.retry')}</button></RecentFeedback>}
        {entries.length === 0 && !error && <p className="recent-empty" role="status">{loading ? t('recent.loading') : t('recent.empty')}</p>}
        {entries.length > 0 && <div className="recent-columns" aria-hidden="true">
          <span>{t('tags.results.name')}</span><span>{t('tags.results.type')}</span>
          <span>{t('tags.sidebar.title')}</span><span>{t('recent.openedAt')}</span>
        </div>}
        <RecentList aria-label={t('recent.listLabel')}>
          {entries.map(entry => {
            const name = displayName(entry);
            const kind = getNodeTypeLabel(entry, t);
            const metadataId = `${listId}-${entry.id}`;
            const date = formatDate(entry.openedAt);
            return <RecentRow key={entry.id} className={selected === entry.id ? 'is-selected' : undefined}
              data-file-label-node-id={entry.id} data-cover-node-id={isFileListThumbnailSupported(entry) ? entry.id : undefined}
              data-artwork-node-id={(videoFolderCovers.get(entry.id) ?? entry.coverNodeIds)?.length ? entry.id : undefined}
              onContextMenu={event => showMenu(event, entry, event.clientX === 0 && event.clientY === 0 ? event.currentTarget.getBoundingClientRect() : undefined)}>
              <button type="button" className="recent-open" aria-label={t('recent.open', { name })} title={entry.path || name}
                aria-describedby={`${metadataId}-kind ${metadataId}-labels`}
                onClick={event => { setSelected(entry.id); if (event.detail === 0) onOpen(entry.id); }}
                onDoubleClick={() => onOpen(entry.id)}>
                <PreviewSlot aria-hidden="true">{renderPreview(entry)}</PreviewSlot>
                <span className="recent-lines"><span className="recent-name">{name}</span>
                  {entry.path && <span className="recent-path">{entry.path}</span>}
                </span>
                <span className="recent-kind" id={`${metadataId}-kind`} title={kind}>{kind}</span>
                <span className="recent-labels" id={`${metadataId}-labels`}><FileLabelDots tags={badgesByNode.get(entry.id)} showNames /></span>
                <time dateTime={new Date(entry.openedAt).toISOString()} title={date.title}>{date.label}</time>
              </button>
              <button type="button" className="recent-more" aria-label={t('recent.moreActions', { name })} aria-haspopup="menu"
                onClick={event => showMenu(event, entry, event.currentTarget.getBoundingClientRect())}><IconMore /></button>
            </RecentRow>;
          })}
        </RecentList>
      </RecentScroll>
      {actionError && <RecentFeedback role="alert">{t(actionError)}</RecentFeedback>}
      {lastRemoved && <RecentFeedback role="status"><span>{t('recent.removed', { name: displayName(lastRemoved) })}</span>
        <button type="button" disabled={undoPending} onClick={() => void undoRemove(lastRemoved)}>{t('recent.undo')}</button></RecentFeedback>}
      <ViewerContextMenu fallback={localMenu} onClose={closeMenu} ariaLabel={t('recent.menuLabel')} />
    </RecentFrame>
  );
}
