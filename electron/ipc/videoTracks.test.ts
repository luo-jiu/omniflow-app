import type { BrowserWindow } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { registerVideoTrackIpc } from './videoTracks';
import { defaultProcessingTaskRegistry } from '../service/embedded-browser/processing/task-registry';

const { probe, release, extract, audio } = vi.hoisted(() => ({
  probe: vi.fn(), release: vi.fn(), extract: vi.fn(), audio: vi.fn(),
}));
vi.mock('../service/workspaceLibraryRoute', () => ({ onWorkspaceDocumentRelease: release }));
vi.mock('../service/video-tracks', () => ({ probeVideoTracks: probe, extractVideoSubtitle: extract }));
vi.mock('../service/video-compatible-audio', () => ({ openCompatibleAudio: audio }));
vi.mock('../service/video-track-input', () => ({
  pinLibraryAudio: (_owner: unknown, _url: string, _id: number, signal: AbortSignal) => ({ signal }),
}));

function setup() {
  const ipc = { on: vi.fn(), handle: vi.fn() };
  const sender = { ipc, mainFrame: {}, isDestroyed: () => false };
  const event = { sender, senderFrame: sender.mainFrame };
  const trust = vi.fn(() => true);
  registerVideoTrackIpc({ webContents: sender } as unknown as BrowserWindow, trust);
  return { event, trust, read: ipc.handle.mock.calls[0][1], cancel: ipc.on.mock.calls[0][1],
    changeRoute: release.mock.calls.at(-2)![1], close: release.mock.calls.at(-1)![1] };
}
const request = { id: 'fixture', url: 'test', libraryId: null, kind: 'subtitle', index: 37, window: { start: 0, duration: 57 } };
beforeEach(() => vi.clearAllMocks());

it('requires a trusted top frame, a finite time window and a valid stream index', async () => {
  const { read, event, trust } = setup();
  for (const bad of [{ window: null }, { window: { start: -1, duration: 1 } }, { index: NaN }, { index: 1.1 },
    { window: { start: 0, duration: 601 } }, { id: '' }]) {
    await expect(read(event, { ...request, ...bad })).rejects.toThrow('Invalid');
  }
  await expect(read({ ...event, senderFrame: {} }, request)).rejects.toThrow('Invalid');
  await expect(read({ ...event, sender: {} }, request)).rejects.toThrow('Invalid');
  trust.mockReturnValueOnce(false);
  await expect(read(event, request)).rejects.toThrow('Invalid');
  expect(extract).not.toHaveBeenCalled();
  extract.mockResolvedValueOnce('text');
  expect(await read(event, request)).toBe('text');
  expect(extract).toHaveBeenCalledWith(event.sender, 'test', null, expect.any(AbortSignal), 37, request.window);
});

it('keeps live audio scoped to its document after the opener resolves and hides native errors', async () => {
  const a = setup(), b = setup();
  const play = { ...request, url: 'omniflow-local-file://open/test', kind: 'audio', start: 4, sessionId: 'player' };
  audio.mockResolvedValue('stream');
  await a.read(a.event, play);
  await b.read(b.event, play);
  const [first, second] = audio.mock.calls.map(call => call[2]);
  await expect(a.read(a.event, play)).rejects.toThrow('Invalid');
  a.cancel(b.event, play.id);
  expect(first.aborted).toBe(false);
  a.cancel(a.event, play.id);
  expect(first.aborted).toBe(true);
  expect(second.aborted).toBe(false);
  b.close();
  expect(second.aborted).toBe(true);
  probe.mockRejectedValueOnce(new Error('private input path'));
  await expect(b.read(b.event, { ...request, kind: 'probe' })).rejects.toThrow(/^Video track unavailable$/);
});

it('keeps a floating decoder tied to its original source until its library is locked', async () => {
  const a = setup();
  const play = { ...request, libraryId: 7, kind: 'audio', start: 4, sessionId: 'player' };
  audio.mockResolvedValue('stream');
  await a.read(a.event, play);
  const pinned = audio.mock.calls[0][4];
  a.changeRoute();
  expect(pinned.signal.aborted).toBe(false);
  await expect(a.read(a.event, { ...play, id: 'other', url: 'changed' })).rejects.toThrow('unavailable');
  await a.read(a.event, { ...play, id: 'next', start: 100 });
  expect(audio.mock.calls[1][4]).toBe(pinned);
  await defaultProcessingTaskRegistry.cancel({ kind: 'workspace-media', libraryId: 7 });
  expect(pinned.signal.aborted).toBe(true);
  a.close();
});
