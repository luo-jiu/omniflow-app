import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { WebContents } from 'electron';
import { LOCAL_FILE_PREVIEW_PROTOCOL } from '../../src/shared/local-file-preview';
import type { VideoTrackRequest } from '../../src/shared/video-tracks';
import { resolveDesktopFfmpegPath } from '../platform/mediaExecutable';
import { openVideoTrackInput, type pinLibraryAudio } from './video-track-input';

export const COMPATIBLE_AUDIO_PREFIX = LOCAL_FILE_PREVIEW_PROTOCOL + '://audio/';
type AudioRequest = Extract<VideoTrackRequest, { kind: 'audio' }>;
interface Stream {
  origin: string;
  start: (signal: AbortSignal) => Response;
}
const grants = new Map<string, Stream>();

// The decoder only starts when the owning document consumes the one-use URL.
// Seeking replaces this stream. The original video continues to own its clock.
export async function openCompatibleAudio(owner: WebContents, request: AudioRequest, signal: AbortSignal, finish: () => void,
  playback?: ReturnType<typeof pinLibraryAudio>) {
  const executable = await resolveDesktopFfmpegPath();
  if (!executable) throw new Error('FFmpeg unavailable');
  const origin = new URL(owner.mainFrame.url).origin;
  const input = await openVideoTrackInput(owner, request.url, request.libraryId, signal, playback);
  input.signal.throwIfAborted();
  const key = COMPATIBLE_AUDIO_PREFIX + randomUUID() + '.mp3';
  const expire = setTimeout(input.release, 30_000);
  const cleanup = () => {
    clearTimeout(expire);
    grants.delete(key);
    finish();
  };
  input.signal.addEventListener('abort', cleanup, { once: true });
  grants.set(key, {
    origin,
    start: streamSignal => {
      clearTimeout(expire);
      const args = [
        '-nostdin', '-v', 'error', '-max_alloc', '67108864', '-max_streams', '1000',
        '-probesize', '1048576', '-analyzeduration', '2000000', '-ss', String(request.start), ...input.args,
        '-map', '0:' + request.index, '-vn', '-sn', '-dn', '-map_metadata', '-1',
        '-ac', '2', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k',
        '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', 'pipe:1',
      ];
      try {
        const child = spawn(executable, args, {
          stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
          env: { ...process.env, no_proxy: '127.0.0.1', NO_PROXY: '127.0.0.1' },
        });
        const stop = () => {
          if (!child.killed && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
          child.stdout.destroy();
          input.release();
        };
        child.once('error', stop);
        child.stdout.once('close', () => {
          input.signal.removeEventListener('abort', stop);
          streamSignal.removeEventListener('abort', stop);
          stop();
        });
        input.signal.addEventListener('abort', stop, { once: true });
        streamSignal.addEventListener('abort', stop, { once: true });
        // Count buffered bytes, not chunks. A slow or paused player must not
        // cause the entire remaining audio track to queue in the main process.
        const body = Readable.toWeb(child.stdout, {
          strategy: { highWaterMark: 256 * 1024, size: chunk => chunk.byteLength },
        });
        return new Response(body as ReadableStream<Uint8Array>, {
          headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'Accept-Ranges': 'none' },
        });
      } catch {
        input.release();
        return new Response(null, { status: 503 });
      }
    },
  });
  return key;
}

export function handleCompatibleAudio(request: Request & { initiatorOrigin?: string }): Response {
  const grant = grants.get(request.url);
  if (!grant || request.signal.aborted) return new Response(null, { status: 404 });
  const initiator = grant.origin === 'null' ? 'file://' : grant.origin;
  const origin = request.headers.get('Origin');
  if (request.initiatorOrigin !== initiator || (origin && origin !== initiator && origin !== grant.origin)) {
    return new Response(null, { status: 403 });
  }
  if (request.method === 'HEAD') return new Response(null, { headers: { 'Content-Type': 'audio/mpeg' } });
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  grants.delete(request.url);
  return grant.start(request.signal);
}
