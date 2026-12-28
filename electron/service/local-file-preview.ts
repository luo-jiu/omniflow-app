import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { open, stat, writeFile, type FileHandle } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LOCAL_FILE_PREVIEW_PROTOCOL, type LocalFilePreviewSource, type LocalTextSaveResult } from '../../src/shared/local-file-preview';
import { resolvePreviewFileType, XLSX_MIME_TYPE } from '../../src/utils/preview-file-type';
import { prepareLocalText, writeLocalText, type ChooseTextCopy, type LocalPreviewFile } from './local-file-preview-text';

interface Preview extends LocalPreviewFile {
  owner: Electron.WebContents;
  origin: string;
  mime: string;
}

// Only the trusted workspace can issue and revoke a URL. Never resolve a request path on disk.
const previews = new Map<string, Preview>();
const CHUNK_SIZE = 128 * 1024;
const mimeTypes: Record<string, string> = {
  xlsx: XLSX_MIME_TYPE,
  jpg: 'image/jpeg', svg: 'image/svg+xml', heics: 'image/heic-sequence', heifs: 'image/heif-sequence',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', oga: 'audio/ogg', opus: 'audio/ogg',
  m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mpeg4: 'video/mp4', mpg: 'video/mpeg', ogv: 'video/ogg', '3gp': 'video/3gpp', ts: 'video/mp2t',
};

function localPath(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 4096 || [...value].some(char => char.charCodeAt(0) < 32)) {
    throw new Error('Invalid local file path');
  }
  const file = value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
  if (!path.isAbsolute(file) || (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(file) || file.slice(2).includes(':')))) {
    throw new Error('Expected a local absolute path');
  }
  return file;
}

// The shared extension table lists .ts for both TypeScript and MPEG transport streams.
async function isTypeScript(handle: FileHandle) {
  const sample = new Uint8Array(1024);
  const { bytesRead } = await handle.read(sample, 0, sample.length, 0);
  const bytes = sample.subarray(0, bytesRead);
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch { return false; }
}

export async function openLocalFilePreview(owner: Electron.WebContents, input: unknown, selected = false): Promise<LocalFilePreviewSource> {
  const origin = new URL(owner.mainFrame.url).origin;
  const file = localPath(input);
  const name = path.basename(file);
  const ext = path.extname(name).slice(1).toLowerCase();
  const detected = resolvePreviewFileType(undefined, ext, name);
  if (detected === 'other') throw new Error('Unsupported local preview');
  const initial = await stat(file);
  if (!initial.isFile()) throw new Error('Expected a regular file');
  const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    // Pin the opened file, even if the path is replaced while a viewer is seeking.
    const current = await handle.stat();
    if (!current.isFile() || current.dev !== initial.dev || current.ino !== initial.ino || !Number.isSafeInteger(current.size)) {
      throw new Error('Invalid local preview file');
    }
    const type = ext === 'ts' && await isTypeScript(handle) ? 'text' : detected;
    const mime = type === 'text' ? 'text/plain;charset=utf-8' : type === 'pdf' ? 'application/pdf'
      : mimeTypes[ext] ?? `${type}/${ext}`;
    const suffix = type === 'text' ? 'txt' : ext;
    const url = `${LOCAL_FILE_PREVIEW_PROTOCOL}://preview/${randomBytes(32).toString('hex')}.${suffix}`;
    const text = selected && type === 'text' ? await prepareLocalText(file, handle, current.size).catch(() => undefined) : undefined;
    const source: LocalFilePreviewSource = { name, type, url, size: current.size };
    if (text) source.editable = text.writable;
    previews.set(url, { owner, origin, source, handle, mtimeMs: current.mtimeMs, mime, text, lifetime: new AbortController() });
    return source;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function saveLocalText(
  owner: Electron.WebContents, url: unknown, original: unknown, content: unknown, chooseCopy?: ChooseTextCopy,
): Promise<LocalTextSaveResult | 'cancelled'> {
  const entry = typeof url === 'string' ? previews.get(url) : undefined;
  if (!entry?.text || entry.owner !== owner || owner.isDestroyed()) return 'readonly';
  try {
    return await writeLocalText(entry, original, content, chooseCopy && (async name => {
      const selected = await chooseCopy(name);
      return selected && localPath(selected);
    }));
  } catch (error) {
    // Never forward native exceptions containing local paths.
    switch ((error as NodeJS.ErrnoException).code) {
      case 'ENOENT': case 'EEXIST': return 'conflict';
      case 'EACCES': case 'EPERM': case 'EROFS': return 'readonly';
      default: return 'failed';
    }
  }
}

export async function releaseLocalFilePreview(owner: Electron.WebContents, url: unknown) {
  const entry = typeof url === 'string' ? previews.get(url) : undefined;
  if (!entry || entry.owner !== owner) return;
  previews.delete(entry.source.url);
  entry.lifetime.abort();
  await entry.handle.close().catch(() => undefined);
}

export function releaseWindowPreviews(owner: Electron.WebContents) {
  for (const [url, entry] of previews) {
    if (entry.owner === owner) void releaseLocalFilePreview(owner, url);
  }
}

async function unchanged(entry: Preview) {
  const current = await entry.handle.stat();
  return !entry.lifetime.signal.aborted && current.size === entry.source.size && current.mtimeMs === entry.mtimeMs;
}

async function* readBytes(entry: Preview, start: number, end: number, signal: AbortSignal) {
  let position = start;
  while (position <= end) {
    signal.throwIfAborted();
    const buffer = new Uint8Array(Math.min(CHUNK_SIZE, end + 1 - position));
    const { bytesRead } = await entry.handle.read(buffer, 0, buffer.byteLength, position);
    position += bytesRead;
    signal.throwIfAborted();
    if (!bytesRead || (position > end && !await unchanged(entry))) throw new Error('Local preview changed');
    yield buffer.subarray(0, bytesRead);
  }
}

// Only the built-in PDF and HEIC actions can stage a private copy of their own source.
export async function stageLocalPreview(owner: Electron.WebContents, url: string, kind: 'pdf' | 'heic',
  destination: string, signal?: AbortSignal) {
  const entry = previews.get(url);
  if (!entry || entry.owner !== owner || owner.isDestroyed()
    || (kind === 'pdf' ? entry.source.type !== 'pdf' : !/^image\/hei[cf](?:-sequence)?$/.test(entry.mime))
    || !await unchanged(entry)) throw new Error('Invalid local preview source');
  const lifetime = entry.lifetime.signal;
  const abort = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
  await writeFile(destination, readBytes(entry, 0, entry.source.size - 1, abort), { flag: 'wx', mode: 0o600, signal: abort });
  return lifetime;
}

function byteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? Number(match[1]) : undefined;
  const last = match[2] ? Number(match[2]) : undefined;
  if ((first !== undefined && !Number.isSafeInteger(first)) || (last !== undefined && !Number.isSafeInteger(last))) return null;
  const start = first ?? Math.max(0, size - last!);
  const end = first === undefined ? size - 1 : Math.min(last ?? size - 1, size - 1);
  return start <= end ? { start, end } : null;
}

function previewStream(entry: Preview, start: number, end: number, request: Request) {
  const signal = AbortSignal.any([entry.lifetime.signal, request.signal]);
  const bytes = readBytes(entry, start, end, signal);
  let done = false;
  function finish() {
    done = true;
    signal.removeEventListener('abort', abort);
    void bytes.return(undefined).catch(() => undefined);
  }
  let abort: () => void;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => {
        finish();
        controller.error(new Error('Local preview cancelled'));
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    },
    async pull(controller) {
      try {
        const chunk = await bytes.next();
        if (done) return;
        if (!chunk.done) controller.enqueue(chunk.value);
        else { finish(); controller.close(); }
      } catch {
        if (!done) { finish(); controller.error(new Error('Local preview interrupted')); }
      }
    },
    cancel: finish,
  });
}

/** Give the desktop media reader the existing grant, never a path it can reopen. */
export async function openLocalVideoReader(owner: Electron.WebContents, url: string) {
  const entry = previews.get(url);
  if (!entry || entry.owner !== owner || owner.isDestroyed() || entry.source.type !== 'video'
    || !await unchanged(entry).catch(() => false)) throw new Error('Invalid local video source');
  return {
    signal: entry.lifetime.signal,
    read: (range: string | undefined, signal: AbortSignal) => servePreview(entry, new Request(url, {
      headers: range ? { Range: range } : undefined, signal,
    })),
  };
}

export async function handleLocalFilePreview(request: Request & { initiatorOrigin?: string }): Promise<Response> {
  const entry = previews.get(request.url);
  if (!entry || entry.owner.isDestroyed()) return new Response(null, { status: 404 });
  const origin = request.headers.get('Origin');
  // Electron sets initiatorOrigin even for media requests without an Origin header.
  const initiator = entry.origin === 'null' ? 'file://' : entry.origin;
  if (request.initiatorOrigin !== initiator || (origin && origin !== entry.origin && origin !== initiator)) {
    return new Response(null, { status: 403 });
  }
  return servePreview(entry, request, origin);
}

async function servePreview(entry: Preview, request: Request, origin?: string | null) {
  const headers = new Headers({
    'Access-Control-Allow-Origin': origin || entry.origin,
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, Content-Length',
    'Accept-Ranges': 'bytes',
    'Content-Type': entry.mime,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD');
    return new Response(null, { status: 405, headers });
  }
  if (!await unchanged(entry).catch(() => false)) return new Response(null, { status: 410, headers });
  const { size } = entry.source;
  const range = request.headers.get('Range');
  const slice = range === null ? { start: 0, end: size - 1 } : byteRange(range, size);
  if (!slice) {
    headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  if (range) headers.set('Content-Range', `bytes ${slice.start}-${slice.end}/${size}`);
  headers.set('Content-Length', String(slice.end - slice.start + 1));
  const body = request.method === 'HEAD' || !size ? null : previewStream(entry, slice.start, slice.end, request);
  return new Response(body, { status: range ? 206 : 200, headers });
}
