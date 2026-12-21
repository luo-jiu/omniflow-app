import styled from 'styled-components';
import libraryFolderImage from '@/assets/images/library-folder-windows11.png';
import { VideoCollectionArtwork } from './VideoCollectionArtwork';
import { MediaArtwork } from './file-label-folder-artwork.styles';

const OrdinaryFolder = styled.span`
  display: block;
  width: 96%;
  aspect-ratio: 4 / 3;
  position: relative;
  translate: 0 clamp(2px, calc(var(--file-label-preview-size, 60px) * 0.025), 6px);
  &::before, &::after {
    content: '';
    position: absolute;
    inset: 0;
    background: url(${libraryFolderImage}) center 41.6667% / 100% auto no-repeat;
  }
  /* Keep the white flap above the folder's dark-mode shading. */
  &::after {
    clip-path: polygon(7.5% 16.6%, 44.6% 16.6%, 42% 19.5%, 39.5% 21.2%, 37% 22.3%, 6.6% 22.3%, 6.25% 17.2%);
    filter: grayscale(1);
  }
  body[theme-mode='dark'] &::before { filter: brightness(.78); }
`;

export function getFileLabelFolderArtwork(
  builtInType?: string,
  archiveMode?: number,
  coverUrl?: string,
  onCoverError?: (url: string) => void,
) {
  const type = builtInType?.trim().toUpperCase() || 'DEF';
  if (type === 'DEF') {
    return <OrdinaryFolder aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="default" />;
  }

  const cover = coverUrl && <img key={coverUrl} src={coverUrl} alt="" decoding="async" draggable={false}
    onError={event => {
      event.currentTarget.hidden = true;
      onCoverError?.(coverUrl);
    }} />;
  const archive = archiveMode === 1;
  if (type === 'VIDEO') return <VideoCollectionArtwork archive={archive} cover={cover} />;

  if (type !== 'GALLERY' && type !== 'COMIC' && type !== 'AUDIO' && type !== 'ASMR') return undefined;
  return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork"
    data-folder-tone={type.toLowerCase()} data-archive={archive || undefined}>
    <span>{cover}</span>
  </MediaArtwork>;
}
