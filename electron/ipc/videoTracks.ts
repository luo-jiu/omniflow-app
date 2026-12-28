import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type { VideoTrackRequest } from '../../src/shared/video-tracks';
import { onWorkspaceDocumentRelease } from '../service/workspaceLibraryRoute';
import { extractVideoSubtitle, probeVideoTracks } from '../service/video-tracks';
import { openCompatibleAudio } from '../service/video-compatible-audio';
import { pinLibraryAudio } from '../service/video-track-input';
import { defaultProcessingTaskRegistry } from '../service/embedded-browser/processing/task-registry';
import { isLocalFileUrl } from '../../src/shared/local-file-preview';

function valid(request: VideoTrackRequest) {
  if (!request || typeof request.id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(request.id)
    || typeof request.url !== 'string' || !request.url || request.url.length > 32_768) return false;
  if (request.kind === 'probe') return true;
  if (!Number.isSafeInteger(request.index) || request.index < 0 || request.index > 65_535) return false;
  if (request.kind === 'audio') return Number.isFinite(request.start) && request.start >= 0 && request.start <= 604_800
    && typeof request.sessionId === 'string' && /^[a-z0-9-]{1,64}$/i.test(request.sessionId) && request.sessionId !== request.id;
  if (request.kind !== 'subtitle') return false;
  const range = request.window;
  return !!range && Number.isFinite(range.start) && range.start >= 0 && range.start <= 604_800
    && Number.isFinite(range.duration) && range.duration >= 0.001 && range.duration <= 600;
}

export function registerVideoTrackIpc(owner: BrowserWindow, trusted: (event: IpcMainInvokeEvent) => boolean) {
  const contents = owner.webContents;
  const pending = new Map<string, { controller: AbortController; audio: boolean }>();
  let session: { id: string; release: () => void; url: string; libraryId: number; index: number;
    playback: ReturnType<typeof pinLibraryAudio> } | undefined;
  function playbackFor({ url, libraryId, index, sessionId }: Extract<VideoTrackRequest, { kind: 'audio' }>) {
    if (isLocalFileUrl(url)) return;
    if (session && session.id === sessionId) {
      if (url !== session.url || libraryId !== session.libraryId || index !== session.index) throw new Error('Audio source changed');
      return session.playback;
    }
    if (!libraryId) throw new Error('Missing library');
    const lifetime = new AbortController();
    const playback = pinLibraryAudio(contents, url, libraryId, lifetime.signal);
    session?.release();
    const release = () => {
      lifetime.abort();
      registration.release();
      if (session?.playback === playback) session = undefined;
    };
    // Relocking a library and closing the workspace already cancel this task group.
    const registration = defaultProcessingTaskRegistry.register({
      kind: 'workspace-media', workspaceId: contents.id, libraryId, cancel: release, settled: Promise.resolve(),
    });
    session = { id: sessionId, release, url, libraryId, index, playback };
    return playback;
  }
  onWorkspaceDocumentRelease(contents, () => {
    for (const task of pending.values()) if (!task.audio) task.controller.abort();
  });
  onWorkspaceDocumentRelease(contents, () => {
    session?.release();
    for (const task of pending.values()) task.controller.abort();
    pending.clear();
  }, true);
  contents.ipc.on('video-track:cancel', (event, id: string) => {
    if (contents.isDestroyed() || event.sender !== contents || event.senderFrame !== contents.mainFrame) return;
    if (session && session.id === id) session.release();
    pending.get(id)?.controller.abort();
  });
  contents.ipc.handle('video-track:read', async (event, request: VideoTrackRequest) => {
    if (contents.isDestroyed() || event.sender !== contents || event.senderFrame !== contents.mainFrame || !trusted(event)
      || !valid(request) || pending.size >= 12 || pending.has(request.id)) throw new Error('Invalid video track request');
    const { id, url, libraryId } = request;
    const task = new AbortController();
    pending.set(id, { controller: task, audio: request.kind === 'audio' });
    const finish = () => { if (pending.get(id)?.controller === task) pending.delete(id); };
    let streaming = false;
    try {
      if (request.kind === 'probe') return await probeVideoTracks(contents, url, libraryId, task.signal);
      if (request.kind === 'subtitle') {
        return await extractVideoSubtitle(contents, url, libraryId, task.signal, request.index, request.window);
      }
      const stream = await openCompatibleAudio(contents, request, task.signal, finish, playbackFor(request));
      streaming = true;
      return stream;
    } catch {
      // Neither tool output nor input URLs may reach renderer logs.
      throw new Error('Video track unavailable');
    } finally {
      if (!streaming) finish();
    }
  });
}
