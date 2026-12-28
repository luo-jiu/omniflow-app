import type { SubtitleWindow, VideoTrackInfo, VideoTrackRequest } from '@/shared/video-tracks';

function requestTrack(request: VideoTrackRequest, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const bridge = window.electronAPI;
  if (!bridge?.readVideoTrack) throw new Error('Video track bridge unavailable');
  const cancel = () => bridge.cancelVideoTrack(request.id);
  signal?.addEventListener('abort', cancel, { once: true });
  return bridge.readVideoTrack(request).then(result => {
    signal?.throwIfAborted();
    return result;
  }).finally(() => {
    // Audio owns a live stream beyond the initial IPC response.
    if (request.kind !== 'audio') signal?.removeEventListener('abort', cancel);
  });
}

export async function probeVideoTracks(url: string, libraryId: number | null, signal?: AbortSignal): Promise<VideoTrackInfo> {
  const info = await requestTrack({ id: crypto.randomUUID(), kind: 'probe', url, libraryId }, signal);
  if (typeof info === 'string') throw new Error('Invalid track list');
  return info;
}

export async function loadEmbeddedSubtitle(
  url: string, index: number, signal: AbortSignal, libraryId: number | null, window: SubtitleWindow,
) {
  const text = await requestTrack({ id: crypto.randomUUID(), kind: 'subtitle', url, index, libraryId, window }, signal);
  if (typeof text !== 'string') throw new Error('Invalid subtitle');
  return text;
}

export async function openCompatibleVideoAudio(
  url: string, libraryId: number | null, index: number, start: number, signal: AbortSignal, sessionId: string,
) {
  const stream = await requestTrack({ id: crypto.randomUUID(), kind: 'audio', url, libraryId, index, start, sessionId }, signal);
  if (typeof stream !== 'string') throw new Error('Invalid audio stream');
  return stream;
}

export function releaseVideoAudioSession(id: string) {
  window.electronAPI?.cancelVideoTrack?.(id);
}
