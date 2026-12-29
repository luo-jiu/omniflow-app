import { useMemo, useRef, type MouseEvent } from 'react';
import type { FileViewerVideoPlaylist, FileViewerVideoPlaylistItem } from '@/contexts/file-viewer.context';
import { formatMediaProgress } from '@/features/personal-activity/format';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import { useI18n } from '@/shared/i18n/react';

interface Props {
  playlist: FileViewerVideoPlaylist;
  active: boolean;
  libraryId: number | null;
  currentId?: number | null;
  formatTime: (seconds: number) => string;
  onSelect: (item: FileViewerVideoPlaylistItem) => void;
  onContextMenu: (event: MouseEvent, item: FileViewerVideoPlaylistItem) => void;
  onLoadMore?: () => void;
  loadingMore: boolean;
}

export function VideoPlaylistPanel({
  playlist, active, libraryId, currentId, formatTime, onSelect, onContextMenu, onLoadMore, loadingMore,
}: Props) {
  const { t, locale } = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const { source, items } = playlist;
  const total = Number(playlist.total);
  const count = Number.isFinite(total) && total > items.length
    ? t('media.video.loadedEpisodes', { loaded: items.length, total })
    : t('media.video.episodeCount', { count: items.length });

  // The media file, not its subtitle folder or current ordinal, owns the
  // episode's position. An unscoped playlist must not read standalone history.
  const collectionId = source?.kind === 'video_archive_collection' && source.libraryId === libraryId
    && Number.isSafeInteger(source.nodeId) && source.nodeId > 0 ? source.nodeId : undefined;
  const rows = useMemo(() => collectionId
    ? items.filter(item => item.libraryId === libraryId).map(item => ({ id: item.nodeId }))
    : [], [collectionId, items, libraryId]);
  const summaries = useVisibleActivity(viewport, libraryId, active && !!collectionId, rows, collectionId);
  // Playback ticks can render the panel frequently. Reformat only the nearby
  // summaries when their snapshot or the application language changes.
  const labels = useMemo(() => {
    const values = new Map<number, string>();
    for (const [id, summary] of summaries) {
      const progress = formatMediaProgress(summary, 'video', t, locale);
      values.set(id, progress.status === 'resume' ? t('archive.video.resume', { position: progress.primary }) : progress.primary);
    }
    return values;
  }, [summaries, t, locale]);

  return (
    <div className="floating-control-panel playlist-panel">
      <div className="playlist-panel-header">
        <span className="playlist-panel-title" title={playlist.title}>
          {playlist.title || t('archive.card.collection')}
        </span>
        <span className="playlist-panel-count">{count}</span>
      </div>
      <div className="playlist-panel-list" ref={viewport}>
        {items.map((item, index) => {
          const current = item.nodeId === currentId && (!libraryId || item.libraryId === libraryId);
          const id = collectionId && item.libraryId === libraryId ? item.nodeId : undefined;
          const label = active && id ? labels.get(id) : undefined;
          return (
            <button
              key={`${item.libraryId}:${item.nodeId}`}
              type="button"
              className={`playlist-panel-item ${current ? 'active' : ''}`}
              aria-current={current || undefined}
              data-file-label-node-id={id}
              onContextMenu={event => onContextMenu(event, item)}
              onClick={() => { void onSelect(item); }}
              title={item.title}
            >
              <span className="playlist-panel-index">{index + 1}</span>
              <span className="playlist-panel-name">{item.title}</span>
              {collectionId && <span className="playlist-panel-progress" title={label || undefined}>{label}</span>}
              <span className="playlist-panel-duration">
                {item.durationSeconds ? formatTime(item.durationSeconds) : '--:--'}
              </span>
            </button>
          );
        })}
        {onLoadMore && (
          <button type="button" className="playlist-panel-load-more" disabled={loadingMore} onClick={() => { void onLoadMore(); }}>
            {loadingMore ? t('archive.state.loadingMore') : t('media.video.loadMore')}
          </button>
        )}
      </div>
    </div>
  );
}
