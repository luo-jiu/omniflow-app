const mediaDirectoryTypes = ['COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] as const;

export type ArchiveBuiltInType = typeof mediaDirectoryTypes[number];
export type BuiltInType = 'DEF' | ArchiveBuiltInType;

export function isMediaDirectoryType(value: string | undefined): value is ArchiveBuiltInType {
  return mediaDirectoryTypes.some(type => type === value);
}

export type ArchiveFileType = 'asmr_archive' | 'comic_archive' | 'video_archive' | 'audio_archive' | 'gallery_archive';

export type FileViewerFileType =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'spreadsheet'
  | 'text'
  | 'comic'
  | 'gallery'
  | 'asmr'
  | ArchiveFileType
  | 'other';
