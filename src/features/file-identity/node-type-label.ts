import { isMediaDirectoryType, type ArchiveBuiltInType } from '@/shared/file-viewer-types';
import type { MessageKey, Translate } from '@/shared/i18n';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { isSubtitleExtension, normalizeFileExtension } from '@/utils/preview-file-type';
import { resolveNodeFileIdentity } from './resolver';
import type { ResolveFileIdentityInput } from './types';

interface NodeTypeInput extends ResolveFileIdentityInput {
  type: 'dir' | 'file';
  builtInType?: string;
  archiveMode?: number;
}

const directoryKinds = {
  COMIC: ['viewer.kind.comic', 'viewer.kind.comicArchive'],
  ASMR: ['viewer.kind.asmr', 'viewer.kind.asmrArchive'],
  VIDEO: ['viewer.kind.video', 'viewer.kind.videoArchive'],
  AUDIO: ['viewer.kind.audio', 'viewer.kind.audioArchive'],
  GALLERY: ['viewer.kind.gallery', 'viewer.kind.galleryArchive'],
} as const satisfies Record<ArchiveBuiltInType, readonly [MessageKey, MessageKey]>;

export function getNodeTypeLabel(node: NodeTypeInput, t: Translate): string {
  const builtInType = node.builtInType?.trim().toUpperCase();
  if (node.type === 'dir') {
    if (!isMediaDirectoryType(builtInType)) return t('tags.results.folder');
    if (node.archiveMode === 1 && node.parentArchiveMode === 1
      && node.parentBuiltInType?.trim().toUpperCase() === builtInType) {
      if (builtInType === 'VIDEO') return t('files.type.videoCollection');
      if (builtInType === 'COMIC') return t('files.type.comicCollection');
      if (builtInType === 'GALLERY') return t('files.type.galleryCollection');
    }
    return t(directoryKinds[builtInType][node.archiveMode === 1 ? 1 : 0]);
  }
  if (builtInType === 'COMIC' || builtInType === 'ASMR') return t(directoryKinds[builtInType][0]);

  const ext = normalizeFileExtension(node.ext?.trim() || splitFileBaseNameAndExt(node.name ?? '').ext);
  const mime = node.mimeType?.split(';', 1)[0].trim().toLowerCase();
  if (isSubtitleExtension(ext) || ext === 'qrc' || (ext === 'xml' && /\.qrc(?:\.xml)?$/i.test(node.name ?? ''))
    || mime === 'text/vtt' || mime === 'application/x-subrip') return t('files.type.subtitle');

  const { previewKind } = resolveNodeFileIdentity({ ...node, ext });
  if (previewKind === 'other') return ext.toUpperCase() || t('tags.results.file');
  return t(`viewer.kind.${previewKind}`);
}
