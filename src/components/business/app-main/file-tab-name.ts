import type { FileViewerTab } from '@/contexts/file-viewer.context';

export function getDisplayName(tab: FileViewerTab) {
  const raw = tab.fileName?.trim() || '';
  if (!raw) return '未命名文件';
  const trimmed = raw
    .replace(/^VIDEO\s*归档\s*·\s*/iu, '')
    .replace(/^ASMR\s*归档\s*·\s*/iu, '')
    .replace(/^COMIC\s*归档\s*·\s*/iu, '')
    .replace(/^AUDIO\s*归档\s*·\s*/iu, '')
    .replace(/^VIDEO\s*·\s*/iu, '')
    .replace(/^ASMR\s*·\s*/iu, '')
    .replace(/^COMIC\s*·\s*/iu, '')
    .replace(/^AUDIO\s*·\s*/iu, '')
    .replace(/\s*[【[]\s*VIDEO\s*·\s*归档\s*[】\]]\s*$/iu, '')
    .replace(/\s*[【[]\s*ASMR\s*·\s*归档\s*[】\]]\s*$/iu, '')
    .replace(/\s*[【[]\s*COMIC\s*·\s*归档\s*[】\]]\s*$/iu, '')
    .replace(/\s*[【[]\s*AUDIO\s*·\s*归档\s*[】\]]\s*$/iu, '')
    .trim();
  return trimmed || '未命名文件';
}
