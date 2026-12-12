import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { IpcRequestError } from '@/service/request/ipcRequest';

export function orderedLibrarySubtitles(sources: FileViewerSubtitleSource[] = []) {
  return sources
    .filter(source => source.sourceType === 'library' && source.nodeId > 0 && source.libraryId > 0)
    .sort((left, right) => Number(left.sortOrder ?? 0) - Number(right.sortOrder ?? 0) || left.nodeId - right.nodeId);
}

export async function readLibrarySubtitle(source: FileViewerSubtitleSource): Promise<string> {
  const url = await getFileLink(source.nodeId, source.libraryId, 60);
  const response = await window.electronAPI.fetch(url, { method: 'GET' });
  const status = Number(response?.status ?? 0);
  if (status >= 400) throw new IpcRequestError(`HTTP ${status}`, status);
  return String(response?.body ?? '');
}
