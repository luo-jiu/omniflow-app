import type { HTMLAttributes, MouseEventHandler } from 'react';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { useI18n } from '@/shared/i18n/react';
import { getSingleVideoNodeId } from '../hooks/useFileLabelVideoSources';
import type { useFileListPreviews } from '../hooks/useFileListPreviews';
import { resolveDocumentPreview } from '../services/file-label-document-preview';
import type { FileLabelResult } from '../services/file-label-results.api';
import { FileGridCaption } from './FileGridCaption';
import { FileGridPaper } from './FileGridPaper';
import { FileLabelDocumentThumbnail } from './FileLabelDocumentThumbnail';
import { getFileLabelFolderArtwork } from './FileLabelFolderArtwork';
import { FileLabelVideoCard } from './FileLabelVideoCard';
import { FileLabelVideoPoster } from './FileLabelVideoPoster';
import { VideoCollectionArtwork } from './VideoCollectionArtwork';
import { PreviewSlot, ResultCard } from './file-label-results.styles';

interface PreviewProps {
  node: FileLabelResult;
  name: string;
  previews: ReturnType<typeof useFileListPreviews>;
}

// The same artwork also fits a list row or the loading/error state of a playable video.
export function FileGridArtwork({ node, name, previews }: PreviewProps) {
  const { t } = useI18n();
  const { getArtworkCoverId, getCover, thumbnailLoadFailed, documentPreviews, videoSources } = previews;
  const coverId = getArtworkCoverId(node.id);
  function image(id: number | undefined) {
    const thumbnail = getCover(id);
    return thumbnail && <img className="file-label-thumbnail" src={thumbnail.url} alt="" decoding="async" draggable={false}
      onError={() => thumbnailLoadFailed(id, thumbnail.url)} />;
  }

  if (node.type === 'dir') {
    if (node.builtInType === 'VIDEO') {
      if (node.archiveMode !== 1) {
        return image(coverId) ?? <FileGridPaper label={t('viewer.kind.video')} />;
      }
      if (coverId == null && node.previewVideoNodeId) {
        return <VideoCollectionArtwork cover={<FileLabelVideoPoster variant="case" nodeId={node.previewVideoNodeId}
          updatedAt={node.previewVideoUpdatedAt} sources={videoSources} fallback={null} />} />;
      }
    }
    return getFileLabelFolderArtwork(node.builtInType, node.archiveMode, getCover(coverId)?.url, url => thumbnailLoadFailed(coverId, url))
      ?? getFileLabelFolderArtwork();
  }

  const thumbnail = image(coverId ?? node.id);
  if (thumbnail) return thumbnail;
  const document = resolveDocumentPreview(node, documentPreviews);
  if (document) return <FileLabelDocumentThumbnail preview={document} grid name={name} />;
  const paper = <FileGridPaper name={name} />;
  return !getSingleVideoNodeId(node) && resolveNodeFileIdentity(node).previewKind === 'video'
    ? <FileLabelVideoPoster nodeId={node.id} updatedAt={node.updatedAt} sources={videoSources} fallback={paper} />
    : paper;
}

interface GridItemProps extends PreviewProps, Omit<HTMLAttributes<HTMLElement>, 'children' | 'onDoubleClick' | 'onSelect'> {
  tags?: readonly FileLabelBadge[];
  selected: boolean;
  activityPosition?: string;
  onClick: MouseEventHandler<HTMLElement>;
  onDoubleClick?: () => void;
}

// Pages own navigation, selection and menus. Cards own the preview, player and caption.
export function FileGridItem({ node, name, previews, tags, selected, activityPosition, onClick, onDoubleClick, ...props }: GridItemProps) {
  const videoId = getSingleVideoNodeId(node);
  const attributes = previews.getPreviewAttributes(node);
  const artwork = <FileGridArtwork node={node} name={name} previews={previews} />;
  const title = <FileGridCaption title={name} tags={tags} />;
  const caption = activityPosition === undefined ? title : <span className="result-caption">
    {title}
    <span className="result-position" title={activityPosition || undefined}>{activityPosition}</span>
  </span>;
  if (videoId) {
    return <FileLabelVideoCard {...props} {...attributes} key={JSON.stringify([videoId, node.previewVideoUpdatedAt ?? node.updatedAt, previews.reloadToken])}
      nodeId={videoId} name={name} tabIndex={props.tabIndex ?? 0} selected={selected}
      sources={previews.active ? previews.videoSources : null} retainPreviews={previews.retainPreviews}
      fallback={artwork} caption={caption} onSelect={onClick} onOpen={onDoubleClick}
      onKeyDown={props.onKeyDown ?? (event => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        if (!event.repeat) onDoubleClick?.();
      })} />;
  }
  return <ResultCard {...props} {...attributes} type="button" data-selected={selected} aria-pressed={selected}
    onClick={onClick} onDoubleClick={onDoubleClick}>
    <PreviewSlot aria-hidden="true">{artwork}</PreviewSlot>
    {caption}
  </ResultCard>;
}
