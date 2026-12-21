import type { ReactNode } from 'react';
import { MediaArtwork, SingleVideoArtwork } from './file-label-folder-artwork.styles';

export function VideoCollectionArtwork({ cover, archive = true }: { cover?: ReactNode; archive?: boolean }) {
  if (archive) {
    return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="video" data-archive>
      <span className="video-case">{cover}</span>
    </MediaArtwork>;
  }

  return <SingleVideoArtwork aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="video">
    <span className="artwork-stage">
      <span className="optical-disc" />
      <span className="video-case">{cover}</span>
    </span>
  </SingleVideoArtwork>;
}
