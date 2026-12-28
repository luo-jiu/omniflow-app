import type { WebContents } from 'electron';
import { isLocalFileUrl } from '../../src/shared/local-file-preview';
import { getFileTransferDownloadUrlBroker } from './fileTransferRuntime';
import { isLibraryContentUrl } from './libraryContentUrl';
import { openLocalVideoReader } from './local-file-preview';
import type { MediaPreviewSource } from './mediaPreviewStream';
import { ownsWorkspaceLibrary } from './workspaceLibraryRoute';

declare const __OMNIFLOW_STORAGE_ORIGINS__: readonly string[];

function libraryReader(owner: WebContents, raw: string, libraryId: number | null, playback?: AbortSignal): MediaPreviewSource['read'] {
  const invalid = () => new Error('Invalid library video source');
  if (!ownsWorkspaceLibrary(owner, libraryId)) throw invalid();
  let url: URL;
  try { url = new URL(raw); } catch { throw invalid(); }
  const content = typeof __OMNIFLOW_API_BASE_URL__ !== 'undefined' && isLibraryContentUrl(url, __OMNIFLOW_API_BASE_URL__);
  const storage = typeof __OMNIFLOW_STORAGE_ORIGINS__ !== 'undefined' && __OMNIFLOW_STORAGE_ORIGINS__.includes(url.origin)
    && (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password && !url.hash
    && url.pathname !== '/' && url.search.length > 0;
  if (!content && !storage) throw invalid();
  let etag: string | null = null;
  return async (range, signal) => {
    if (owner.isDestroyed() || (playback ? playback.aborted : !ownsWorkspaceLibrary(owner, libraryId))) throw invalid();
    const headers = new Headers({ 'Accept-Encoding': 'identity' });
    if (range) headers.set('Range', range);
    if (etag) headers.set('If-Match', etag);
    const response = await fetch(url, { signal, headers, redirect: 'error', credentials: 'omit', cache: 'no-store' });
    // A seek must not splice two different versions of the object together.
    const current = response.headers.get('etag');
    if (etag && current !== etag) {
      await response.body?.cancel();
      throw invalid();
    }
    if (response.ok && current && /^"[^"\r\n]{1,254}"$/.test(current)) etag = current;
    return response;
  };
}

// A floating player can outlive its original route. Authorize a single signed
// URL in the foreground and reuse that reader (including its ETag) on seeks.
export function pinLibraryAudio(owner: WebContents, url: string, libraryId: number, signal: AbortSignal) {
  const read = libraryReader(owner, url, libraryId, signal);
  return { read, signal };
}

/** Each FFmpeg input gets a revocable range URL on the existing loopback broker.
 * Neither a local file path nor the signed object URL goes into the command line. */
export async function openVideoTrackInput(
  owner: WebContents, url: string, libraryId: number | null, request: AbortSignal,
  playback?: ReturnType<typeof pinLibraryAudio>,
) {
  request.throwIfAborted();
  const broker = getFileTransferDownloadUrlBroker();
  if (!broker || owner.isDestroyed() || typeof url !== 'string' || url.length > 32_768) {
    throw new Error('Video source unavailable');
  }
  // Both IPC entry points abort the request when the owning document changes.
  // Closing a local preview can also revoke access without any navigation.
  const local = isLocalFileUrl(url) ? await openLocalVideoReader(owner, url) : null;
  const lifetime = new AbortController();
  const signal = AbortSignal.any([request, lifetime.signal, ...(local ? [local.signal] : []), ...(playback ? [playback.signal] : [])]);
  signal.throwIfAborted();
  const source = broker.createMediaPreviewSource(local?.read ?? playback?.read ?? libraryReader(owner, url, libraryId));
  signal.addEventListener('abort', source.release, { once: true });
  const args = [
    '-rw_timeout', '15000000',
    '-protocol_whitelist', 'http,tcp',
    '-format_whitelist', 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2',
    '-i', source.url,
  ];
  return { args, signal, release: () => lifetime.abort() };
}
