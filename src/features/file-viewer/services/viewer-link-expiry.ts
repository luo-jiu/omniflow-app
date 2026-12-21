import type { FileViewerTab } from '@/contexts/file-viewer.context';

// Signed links can be older than the tab (the file explorer caches them). Only
// renew known object-store signatures, never an arbitrary external or local URL.
export function needsViewerLinkRefresh(tab: FileViewerTab, now = Date.now()) {
  if (!tab.nodeId || !tab.libraryId || !tab.fileType || !['image', 'pdf', 'spreadsheet', 'text', 'video', 'audio'].includes(tab.fileType)
    || !/^https?:\/\//i.test(tab.fileUrl)) return false;
  let query: URLSearchParams;
  try { query = new URL(tab.fileUrl).searchParams; } catch { return false; }
  const renewBefore = now + 15_000;
  if (query.has('Signature') && query.has('AWSAccessKeyId') && query.has('Expires')) {
    const seconds = Number(query.get('Expires'));
    return Number.isSafeInteger(seconds) && seconds > 0 && seconds * 1000 <= renewBefore;
  }
  if (!query.has('X-Amz-Signature')) return false;
  const date = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(query.get('X-Amz-Date') ?? '');
  const ttl = Number(query.get('X-Amz-Expires'));
  if (!date || !Number.isSafeInteger(ttl) || ttl <= 0) return false;
  const issued = Date.UTC(+date[1], +date[2] - 1, +date[3], +date[4], +date[5], +date[6]);
  return issued + ttl * 1000 <= renewBefore;
}
