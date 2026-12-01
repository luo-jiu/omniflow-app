import { useState } from 'react';
import styled from 'styled-components';
import { VideoCollectionArtwork } from '@/features/file-labels/components/VideoCollectionArtwork';
import { pickCollectionPreviewTileCount, type CollectionPreviewTile } from './collection-preview-tiles';

const COLUMNS = { 1: 1, 2: 2, 4: 2, 6: 3, 9: 3 };

const PreviewGrid = styled.div<{ $columns: number; $rows: number }>`
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  grid-template-rows: repeat(${({ $rows }) => $rows}, minmax(0, 1fr));
  gap: 1px;
  background: var(--app-border);
  pointer-events: none;
`;

const PreviewCell = styled.div`
  position: relative;
  overflow: hidden;
  background: var(--app-bg-elevated);

  > img,
  > video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }
`;

interface PreviewMediaProps {
  onError: (tile: CollectionPreviewTile) => void;
  onVideoMetadata: (video: HTMLVideoElement) => void;
}

function TileMedia({ tile, onError, onVideoMetadata }: PreviewMediaProps & { tile: CollectionPreviewTile }) {
  return tile.kind === 'image' ? (
    <img src={tile.url} alt="" loading="lazy" decoding="async" draggable={false} onError={() => onError(tile)} />
  ) : (
    <video
      src={tile.url}
      preload="metadata"
      muted
      playsInline
      onLoadedMetadata={event => onVideoMetadata(event.currentTarget)}
      onError={() => onError(tile)}
    />
  );
}

export function CollectionDiscCover({ coverUrl, coverNodeId, tiles, ...mediaProps }: PreviewMediaProps & {
  coverUrl: string | null;
  coverNodeId: number | null;
  tiles?: readonly CollectionPreviewTile[];
}) {
  const [failedCover, setFailedCover] = useState<string>();
  const seen = new Set<number>();
  const covers = [];
  if (coverUrl && coverNodeId && coverUrl !== failedCover) {
    seen.add(coverNodeId);
    covers.push(<img key={coverUrl} src={coverUrl} alt="" loading="lazy" decoding="async" draggable={false}
      onError={() => setFailedCover(coverUrl)} />);
  }
  for (const tile of tiles ?? []) {
    if (seen.has(tile.sourceNodeId)) continue;
    seen.add(tile.sourceNodeId);
    covers.push(<TileMedia key={tile.nodeId} tile={tile} {...mediaProps} />);
    if (covers.length === 3) break;
  }
  return <VideoCollectionArtwork covers={covers} />;
}

export function CollectionPreviewCover({ tiles, ...mediaProps }: PreviewMediaProps & {
  tiles: readonly CollectionPreviewTile[];
}) {
  const count = pickCollectionPreviewTileCount(tiles.length);
  if (count === 0) return null;
  const columns = COLUMNS[count];

  return (
    <PreviewGrid
      aria-hidden="true"
      data-collection-preview-count={count}
      $columns={columns}
      $rows={count / columns}
    >
      {tiles.slice(0, count).map(tile => (
        <PreviewCell key={`${tile.kind}:${tile.nodeId}`} data-collection-preview-tile={tile.nodeId}>
          <TileMedia tile={tile} {...mediaProps} />
        </PreviewCell>
      ))}
    </PreviewGrid>
  );
}
