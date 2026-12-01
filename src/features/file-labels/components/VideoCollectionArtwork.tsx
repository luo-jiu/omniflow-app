import { Fragment, type ReactNode } from 'react';
import { MediaArtwork } from './file-label-folder-artwork.styles';

export function VideoCollectionArtwork({ covers, archive = true }: { covers: readonly ReactNode[]; archive?: boolean }) {
  const layers = Math.max(1, Math.min(covers.length, archive ? 3 : 1));
  return (
    <MediaArtwork aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="video" data-archive={archive || undefined}>
      <span className="artwork-stage">
        {Array.from({ length: layers }, (_, position) => {
          const index = layers - 1 - position;
          return <Fragment key={index}>
            {index === 0 && <span className="optical-disc" />}
            <span className="video-case" data-layer={index}>{covers[index]}</span>
          </Fragment>;
        })}
      </span>
    </MediaArtwork>
  );
}
