import styled from 'styled-components';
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

export function CollectionPreviewCover({ tiles, onError, onVideoMetadata }: {
  tiles: readonly CollectionPreviewTile[];
  onError: (tile: CollectionPreviewTile) => void;
  onVideoMetadata: (video: HTMLVideoElement) => void;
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
          {tile.kind === 'image' ? (
            <img src={tile.url} alt="" draggable={false} onError={() => onError(tile)} />
          ) : (
            <video
              src={tile.url}
              preload="metadata"
              muted
              playsInline
              onLoadedMetadata={event => onVideoMetadata(event.currentTarget)}
              onError={() => onError(tile)}
            />
          )}
        </PreviewCell>
      ))}
    </PreviewGrid>
  );
}
