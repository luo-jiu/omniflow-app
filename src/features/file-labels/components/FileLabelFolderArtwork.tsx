import { Fragment } from 'react';
import styled from 'styled-components';
import libraryFolderImage from '@/assets/images/library-folder-windows11.png';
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
  coverUrls: readonly string[] = [],
  onCoverError?: (url: string) => void,
) {
  const type = builtInType?.trim().toUpperCase() || 'DEF';
  if (type === 'DEF') {
    return <OrdinaryFolder aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="default" />;
  }

  const urls = [...new Set(coverUrls.filter(Boolean))].slice(0, 3);
  const archive = archiveMode === 1;

  function cover(index: number) {
    const url = urls[index];
    return url && <img key={url} src={url} alt="" decoding="async" draggable={false}
      onError={event => {
        event.currentTarget.hidden = true;
        onCoverError?.(url);
      }} />;
  }

  // For photographed stacks each visible sheet corresponds to an actual thumbnail.
  // The empty folder still has a recognisable jacket even before a cover loads.
  const photoLayers = urls.length ? urls.map((_, index) => index).reverse() : [0];
  const collectionLayers = archive ? [2, 1, 0] : [0];
  let artwork;
  switch (type) {
    case 'COMIC':
      artwork = collectionLayers.map(index => <span key={index} className="book" data-layer={index}>
        <span className="book-cover">{cover(index)}</span>
      </span>);
      break;
    case 'AUDIO':
      artwork = collectionLayers.map(index => <span key={index} className="record" data-layer={index}>
        <span className="vinyl" /><span className="record-sleeve">{cover(index)}</span>
      </span>);
      break;
    case 'VIDEO':
      artwork = (archive ? photoLayers : [0]).map(index => <Fragment key={index}>
        {index === 0 && <span className="optical-disc" />}
        <span className="video-case" data-layer={index}>{cover(index)}</span>
      </Fragment>);
      break;
    case 'ASMR':
      artwork = collectionLayers.map(index => <span key={index} className="cassette" data-layer={index}>
        <span className="cassette-label">{cover(index)}<span className="reels" /></span>
      </span>);
      break;
    case 'GALLERY':
      artwork = photoLayers.map(index => <span key={index} className="photo" data-layer={index}>{cover(index)}</span>);
      break;
    default:
      return undefined;
  }

  return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork"
    data-folder-tone={type.toLowerCase()} data-archive={archive || undefined}>
    <span className="artwork-stage">{artwork}</span>
  </MediaArtwork>;
}
