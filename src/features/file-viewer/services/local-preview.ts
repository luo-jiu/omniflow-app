import { isLocalFileUrl, LOCAL_TEXT_EDITOR_BYTES, type LocalFilePreviewSource } from '@/shared/local-file-preview';

export const LOCAL_PREVIEW_PREFIX = 'omniflow-local-preview:';
export { LOCAL_TEXT_EDITOR_BYTES };
export const LOCAL_TEXT_PAGE_BYTES = 128 * 1024;

export function localPreviewUrl(path: string): string {
  return LOCAL_PREVIEW_PREFIX + encodeURIComponent(path);
}

export async function readLocalPreview(url: string): Promise<LocalFilePreviewSource> {
  if (!url.startsWith(LOCAL_PREVIEW_PREFIX)) throw new Error('Invalid local preview reference');
  return window.electronAPI.readLocalPreview(decodeURIComponent(url.slice(LOCAL_PREVIEW_PREFIX.length)));
}

export function releaseLocalPreview(url: string) {
  // The owning window may already have gone away, which also revokes its grants.
  void window.electronAPI.releaseLocalPreview(url).catch(() => undefined);
}

// A custom Electron scheme, never an HTTP request or an authenticated API call.
// Reject a server that ignores Range before allocating a whole-file buffer.
export async function readLocalRange(url: string, begin: number, end: number, signal: AbortSignal) {
  if (!isLocalFileUrl(url) || !Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || end <= begin) {
    throw new Error('Invalid local preview range');
  }
  const response = await fetch(url, {
    headers: { Range: `bytes=${begin}-${end - 1}` }, signal, credentials: 'omit', redirect: 'error',
  });
  if (response.status !== 206 || Number(response.headers.get('Content-Length')) !== end - begin) {
    await response.body?.cancel();
    throw new Error('Local preview range unavailable');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== end - begin) throw new Error('Incomplete local preview range');
  return bytes;
}

export async function readLocalEditorText(url: string, size: number, signal: AbortSignal) {
  if (!size) return '';
  if (size > LOCAL_TEXT_EDITOR_BYTES) throw new Error('Use paged text preview');
  const bytes = await readLocalRange(url, 0, size, signal);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function saveLocalEditorText(url: string, original: string, content: string, copy: boolean) {
  if (!isLocalFileUrl(url)) throw new Error('Invalid local text source');
  return copy ? window.electronAPI.saveLocalTextCopy(url, content) : window.electronAPI.saveLocalText(url, original, content);
}

export async function readLocalTextPage(url: string, size: number, page: number, signal: AbortSignal) {
  if (!Number.isSafeInteger(page) || page < 0 || page >= Math.ceil(size / LOCAL_TEXT_PAGE_BYTES)) {
    throw new Error('Invalid local text page');
  }
  const start = page * LOCAL_TEXT_PAGE_BYTES;
  const end = Math.min(start + LOCAL_TEXT_PAGE_BYTES, size);
  // For independent random access, both pages move a split UTF-8 character or
  // CRLF to the later page. One lookahead byte identifies a split at the end.
  const offset = Math.max(0, start - 3);
  const bytes = await readLocalRange(url, offset, Math.min(end + 1, size), signal);
  function boundary(position: number) {
    let index = position - offset;
    if (bytes[index] === 0x0a && bytes[index - 1] === 0x0d) return index - 1;
    while (index > 0 && (bytes[index] & 0xc0) === 0x80) index--;
    return index;
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: page !== 0 })
    .decode(bytes.subarray(boundary(start), boundary(end)));
}
