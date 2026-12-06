import { resolveNodeFileIdentity, type ResolveFileIdentityInput } from '@/features/file-identity';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { normalizeFileExtension } from '@/utils/preview-file-type';

export function libraryMediaFormat(node: ResolveFileIdentityInput) {
  const ext = normalizeFileExtension(node.ext || splitFileBaseNameAndExt(node.name || '').ext);
  if (['m3u', 'm3u8', 'mpd'].includes(ext) || /mpegurl|dash\+xml/i.test(node.mimeType || '')) return null;
  const { previewKind } = resolveNodeFileIdentity({ ...node, ext });
  const role = previewKind === 'other' && ['aif', 'aiff', 'wma', 'weba'].includes(ext) ? 'audio' : previewKind;
  return role === 'audio' || role === 'video' ? { ext, role } as const : null;
}
