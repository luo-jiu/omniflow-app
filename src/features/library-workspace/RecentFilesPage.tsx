import { useCallback, useRef, useState, type MouseEvent } from 'react';
import { IconMore } from '@douyinfe/semi-icons';
import { useViewerContextMenu, ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { FileLabelDocumentThumbnail } from '@/features/file-labels/components/FileLabelDocumentThumbnail';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { FileLabelVideoPoster } from '@/features/file-labels/components/FileLabelVideoPoster';
import { PreviewSlot } from '@/features/file-labels/components/file-label-results.styles';
import { isFileLabelVideoPreviewSupported } from '@/features/file-labels/hooks/useFileLabelVideoSources';
import { isFileListThumbnailSupported, useFileListPreviews } from '@/features/file-labels/hooks/useFileListPreviews';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentFileEntry } from '@/features/file-viewer/services/recent-files';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { RecentFeedback, RecentFrame, RecentList, RecentRow, RecentScroll } from './recent-files-page.styles';

interface RecentFilesPageProps {
  libraryId: number;
  accountScope: string | null;
  backendScope: string;
  active: boolean;
  onOpen: (nodeId: number) => void;
}

const timeFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' });
const yearDateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short' });
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

function displayTime(openedAt: number, today: Date, yesterday: Date) {
  const date = new Date(openedAt);
  if (date.toDateString() === today.toDateString()) return `今天 ${timeFormat.format(date)}`;
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${timeFormat.format(date)}`;
  return date.getFullYear() === today.getFullYear() ? dateFormat.format(date) : yearDateFormat.format(date);
}

function displayName(entry: RecentFileEntry) {
  return entry.type === 'file' ? buildFileFullName(entry.name, entry.ext) : entry.name;
}

export default function RecentFilesPage(props: RecentFilesPageProps) {
  return <RecentFilesList key={JSON.stringify([props.backendScope, props.accountScope, props.libraryId])} {...props} />;
}

function RecentFilesList({ libraryId, accountScope, backendScope, active, onOpen }: RecentFilesPageProps) {
  const { entries, loading, error, remove, restore, refresh } = useRecentFiles(accountScope, backendScope, libraryId, active);
  const viewport = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewport.current = element;
    containerRef(element);
  }, [containerRef]);
  const { documentPreviews, videoSources, getCover, thumbnailLoadFailed, getCoverUrls, coverLoadFailed } = useFileListPreviews({
    viewportRef: viewport, nodes: entries, artworkNodes: entries, libraryId, accountScope, folderNodeId: libraryId,
    reloadToken: 0, active, retainPreviews: false, variant: 'grid',
  });
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(active, 'recent-files', libraryId);
  const [selected, setSelected] = useState<number | null>(null);
  const [removed, setRemoved] = useState<RecentFileEntry[]>([]);
  const [actionError, setActionError] = useState('');
  const [undoPending, setUndoPending] = useState(false);
  const lastRemoved = removed.at(-1);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  async function removeEntry(entry: RecentFileEntry) {
    try {
      await remove(entry);
      setActionError('');
      setRemoved(previous => [...previous.filter(item => item.id !== entry.id), entry]);
    } catch {
      setActionError('移除最近记录失败，请重试');
    }
  }

  async function undoRemove(entry: RecentFileEntry) {
    setUndoPending(true);
    try {
      await restore(entry);
      setActionError('');
      setRemoved(previous => previous.filter(item => item.id !== entry.id));
    } catch {
      setActionError('恢复最近记录失败，请重试');
    } finally {
      setUndoPending(false);
    }
  }

  function showMenu(event: MouseEvent<HTMLElement>, entry: RecentFileEntry, anchor?: DOMRect) {
    setSelected(entry.id);
    const position = anchor && { x: anchor.left, y: anchor.bottom };
    openMenu(event, [{ key: 'remove-recent', label: '从最近打开中移除', actionIcon: 'delete', onClick: () => removeEntry(entry) }], position);
  }

  function renderPreview(entry: RecentFileEntry) {
    if (entry.type === 'dir') {
      return getFileLabelFolderArtwork(entry.builtInType, entry.archiveMode, getCoverUrls(entry.id), url => coverLoadFailed(entry.id, url))
        ?? getFileLabelFolderArtwork();
    }
    const thumbnail = getCover(entry.id);
    if (thumbnail) return <img className="file-label-thumbnail" src={thumbnail.url} alt="" decoding="async" draggable={false}
      onError={() => thumbnailLoadFailed(entry.id, thumbnail.url)} />;
    const document = documentPreviews.get(entry.id);
    if (document) return <FileLabelDocumentThumbnail preview={document} />;
    const icon = <span className="file-label-preview-icon">{getFileNodeIcon(entry.ext, entry.name, { mimeType: entry.mimeType })}</span>;
    return isFileLabelVideoPreviewSupported(entry)
      ? <FileLabelVideoPoster nodeId={entry.id} updatedAt={entry.updatedAt} sources={videoSources} fallback={icon} />
      : icon;
  }

  return (
    <RecentFrame aria-label="最近打开" hidden={!active}>
      <RecentScroll ref={setViewport}>
        {entries.length > 0 && <h2>最近打开</h2>}
        {error && <RecentFeedback role="alert">{error}<button type="button" onClick={refresh}>重试</button></RecentFeedback>}
        {entries.length === 0 && !error && <p className="recent-empty" role="status">{loading ? '正在读取最近记录…' : '暂无最近打开的项目'}</p>}
        <RecentList aria-label="当前仓库最近打开的项目">
          {entries.map(entry => {
            const name = displayName(entry);
            return <RecentRow key={entry.id} className={selected === entry.id ? 'is-selected' : undefined}
              data-file-label-node-id={entry.id} data-cover-node-id={isFileListThumbnailSupported(entry) ? entry.id : undefined}
              data-artwork-node-id={entry.type === 'dir' ? entry.id : undefined}
              onContextMenu={event => showMenu(event, entry, event.clientX === 0 && event.clientY === 0 ? event.currentTarget.getBoundingClientRect() : undefined)}>
              <button type="button" className="recent-open" aria-label={`打开 ${name}`} title={entry.path || name}
                onClick={event => { setSelected(entry.id); if (event.detail === 0) onOpen(entry.id); }}
                onDoubleClick={() => onOpen(entry.id)}>
                <PreviewSlot aria-hidden="true">{renderPreview(entry)}</PreviewSlot>
                <span className="recent-lines"><span className="recent-name">{name}</span>
                  {entry.path && <span className="recent-path">{entry.path}</span>}
                </span>
                <span className="recent-labels"><FileLabelDots tags={badgesByNode.get(entry.id)} /></span>
                <time dateTime={new Date(entry.openedAt).toISOString()} title={fullDateFormat.format(entry.openedAt)}>{displayTime(entry.openedAt, today, yesterday)}</time>
              </button>
              <button type="button" className="recent-more" aria-label={`${name}的更多操作`} aria-haspopup="menu"
                onClick={event => showMenu(event, entry, event.currentTarget.getBoundingClientRect())}><IconMore /></button>
            </RecentRow>;
          })}
        </RecentList>
      </RecentScroll>
      {actionError && <RecentFeedback role="alert">{actionError}</RecentFeedback>}
      {lastRemoved && <RecentFeedback role="status"><span>已移除「{displayName(lastRemoved)}」的记录</span>
        <button type="button" disabled={undoPending} onClick={() => void undoRemove(lastRemoved)}>撤销</button></RecentFeedback>}
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel="最近记录操作" />
    </RecentFrame>
  );
}
