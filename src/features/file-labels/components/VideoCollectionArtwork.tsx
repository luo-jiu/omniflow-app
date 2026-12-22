import type { ReactNode } from 'react';
import { MediaArtwork } from './file-label-folder-artwork.styles';

export function VideoCollectionArtwork({ cover }: { cover?: ReactNode }) {
  return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="video" data-archive>
    <span className="video-case">{cover}</span>
  </MediaArtwork>;
}
