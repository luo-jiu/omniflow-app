import { VideoCollectionArtwork } from './VideoCollectionArtwork';
import { MediaArtwork } from './file-label-folder-artwork.styles';

export function getFileLabelFolderArtwork(
  builtInType?: string,
  archiveMode?: number,
  coverUrl?: string,
  onCoverError?: (url: string) => void,
) {
  const type = builtInType?.trim().toUpperCase() || 'DEF';
  if (type === 'DEF') {
    return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork" data-folder-tone="default" />;
  }

  const cover = coverUrl && <img key={coverUrl} src={coverUrl} alt="" decoding="async" draggable={false}
    onError={event => {
      event.currentTarget.hidden = true;
      onCoverError?.(coverUrl);
    }} />;
  const archive = archiveMode === 1;
  if (type === 'VIDEO') return archive ? <VideoCollectionArtwork cover={cover} /> : undefined;

  if (type !== 'GALLERY' && type !== 'COMIC' && type !== 'AUDIO' && type !== 'ASMR') return undefined;
  return <MediaArtwork aria-hidden="true" className="file-label-folder-artwork"
    data-folder-tone={type.toLowerCase()} data-archive={archive || undefined}>
    <span>{cover}</span>
  </MediaArtwork>;
}
