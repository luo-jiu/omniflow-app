import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachCompatibleVideoAudio, type OpenCompatibleAudio } from './compatible-video-audio';

type Owner = { key: string | null; isPlaying: boolean; hostMode: string };
type SystemState = Parameters<Parameters<NonNullable<Window['electronSystemVideo']>['onState']>[0]>[0];
const floating = vi.hoisted(() => {
  const listeners = new Set<(state: Owner) => void>();
  const state: Owner = { key: 'video:one', hostMode: 'inline', isPlaying: true };
  return {
    getState: () => state,
    subscribe(fn: (state: Owner) => void) { listeners.add(fn); return () => listeners.delete(fn); },
    change(patch: Partial<Owner>) {
      Object.assign(state, patch);
      listeners.forEach(listener => listener(state));
    },
    listeners,
  };
});
vi.mock('./floating-video.service', () => ({ floatingVideoService: floating }));

class Decoder {
  src = '';
  muted = false;
  volume = 1;
  currentTime = 0;
  playbackRate = 1;
  readyState = 3;
  seekable = { length: 1, start: () => 0, end: () => 10 };
  buffered = this.seekable;
  onerror?: () => void;
  onended?: () => void;
  play = vi.fn(async () => {});
  pause = vi.fn();
  removeAttribute = vi.fn();
  load = vi.fn();
  constructor() { decoders.push(this); }
}
const decoders: Decoder[] = [];
const hostListeners = new Set<(state: SystemState) => void>();
let cleanup: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  floating.change({ key: 'video:one', hostMode: 'inline', isPlaying: true });
  vi.stubGlobal('Audio', Decoder);
  vi.stubGlobal('window', { electronSystemVideo: {
    onState(fn: (state: SystemState) => void) { hostListeners.add(fn); return () => hostListeners.delete(fn); },
  } });
});
afterEach(() => {
  cleanup?.();
  floating.change({ key: null, isPlaying: false, hostMode: 'inline' });
  expect(floating.listeners.size).toBe(0);
  expect(hostListeners.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  decoders.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(codec = 'eac3') {
  const video = Object.assign(new EventTarget(), {
    paused: true, currentTime: 5, duration: 75, playbackRate: 1.5, volume: 0.7, muted: false, seeking: false,
    readyState: 4, src: 'video-url', webkitAudioDecodedByteCount: 0,
    getAttribute(this: { src: string }) { return this.src; }, canPlayType: () => '',
  });
  const reportFailure = vi.fn();
  const releaseSession = vi.fn();
  const open = vi.fn<OpenCompatibleAudio>().mockResolvedValue('audio-url');
  cleanup = attachCompatibleVideoAudio(video as unknown as HTMLVideoElement,
    'video:one', video.src, codec, open, reportFailure, releaseSession);
  const emit = (type: string) => video.dispatchEvent(new Event(type));
  const play = async () => {
    video.paused = false;
    emit('playing');
    await Promise.resolve();
    await Promise.resolve();
  };
  return { video, open, reportFailure, releaseSession, emit, play };
}

function reportSystem(state: Partial<SystemState>) {
  hostListeners.forEach(listener => listener({
    currentTime: 8, playbackRate: 1.25, muted: true, isPlaying: true, volume: 0.3, duration: 75, ended: false,
    audioClockActive: true, hasNativeAudio: false, ...state,
  }));
}

it('leaves normal codecs alone', async () => {
  const { play, open } = setup('aac');
  await play();
  expect(open).not.toHaveBeenCalled();
  expect(decoders).toHaveLength(0);
});

it('does not start a second sound when Chromium decodes the selected stream', async () => {
  const { video, play, open } = setup();
  video.webkitAudioDecodedByteCount = 200;
  await play();
  expect(open).not.toHaveBeenCalled();
  video.webkitAudioDecodedByteCount = 0;
  Object.assign(video, { audioTracks: [{ enabled: true }] });
  await play();
  expect(open).not.toHaveBeenCalled();
});

it('starts only on playback, aligns the buffered clock and mirrors controls without mutating video', async () => {
  const { video, play, emit, open } = setup();
  expect(open).not.toHaveBeenCalled();
  await play();
  const audio = decoders[0];
  expect(open).toHaveBeenCalledWith('video-url', 5, expect.any(AbortSignal));
  expect(audio.play).toHaveBeenCalledOnce();
  expect(audio).toMatchObject({ playbackRate: 1.5, volume: 0.7, muted: false, src: 'audio-url' });
  video.currentTime = 7;
  emit('timeupdate');
  expect(audio.currentTime).toBe(2);
  video.playbackRate = 2;
  video.muted = true;
  video.volume = 0.2;
  emit('volumechange');
  emit('ratechange');
  expect(audio).toMatchObject({ playbackRate: 2, volume: 0.2, muted: true });
  video.webkitAudioDecodedByteCount = 50;
  emit('timeupdate');
  expect(audio.pause).toHaveBeenCalledOnce();
  expect(open.mock.calls[0][2].aborted).toBe(true);
  expect(video).toMatchObject({ playbackRate: 2, currentTime: 7, volume: 0.2, muted: true, paused: false });
});

it('abandons pending results during seeks, pauses and source replacement', async () => {
  const { video, play, emit, open } = setup();
  let resolve!: (url: string) => void;
  open.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
  await play();
  video.seeking = true;
  emit('seeking');
  expect(open.mock.calls[0][2].aborted).toBe(true);
  resolve('stale-url');
  await Promise.resolve();
  expect(decoders[0].play).not.toHaveBeenCalled();
  video.seeking = false;
  video.currentTime = 45;
  emit('seeked');
  await play();
  expect(open).toHaveBeenCalledTimes(2);
  expect(open.mock.calls[1][1]).toBe(45);
  video.paused = true;
  emit('pause');
  expect(decoders[1].pause).toHaveBeenCalledOnce();
  await play();
  video.src = 'other-url';
  emit('emptied');
  await play();
  expect(open).toHaveBeenCalledTimes(3);
  expect(open.mock.calls[2][2].aborted).toBe(true);
});

it('reports failures once per attempt without reopening on every timeupdate', async () => {
  const { video, play, emit, open, reportFailure } = setup();
  open.mockRejectedValueOnce(new Error('unavailable'));
  await play();
  emit('timeupdate');
  emit('timeupdate');
  expect(open).toHaveBeenCalledOnce();
  expect(reportFailure).toHaveBeenCalledWith(true);
  video.paused = true;
  emit('pause');
  await play();
  expect(reportFailure).toHaveBeenLastCalledWith(false);
  decoders[1].onerror?.();
  expect(open.mock.calls[1][2].aborted).toBe(true);
  expect(reportFailure).toHaveBeenLastCalledWith(true);
});

it('reports early EOF without a restart loop and allows a short silent tail', async () => {
  const { play, open, video, emit, reportFailure } = setup();
  await play();
  decoders[0].onended?.();
  expect(reportFailure).toHaveBeenLastCalledWith(true);
  emit('timeupdate');
  expect(open).toHaveBeenCalledOnce();
  video.paused = true;
  emit('pause');
  video.currentTime = video.duration - 1;
  await play();
  decoders[1].onended?.();
  expect(reportFailure).toHaveBeenLastCalledWith(false);
});

it('keeps the existing document PiP or app-floating element audible until release', async () => {
  const { open, play } = setup();
  await play();
  floating.change({ hostMode: 'app-floating' });
  cleanup?.();
  floating.change({ hostMode: 'document-pip' });
  expect(open).toHaveBeenCalledOnce();
  expect(decoders[0].pause).not.toHaveBeenCalled();
  floating.change({ key: 'video:two' });
  expect(decoders[0].pause).toHaveBeenCalledOnce();
  expect(floating.listeners.size).toBe(0);
});

it('takes the system window clock on handoff and stops on pause, stall and release', async () => {
  const { play, open, video, emit } = setup();
  const report = (currentTime: number, isPlaying = true) => reportSystem({ currentTime, isPlaying });
  await play();
  report(4);
  expect(decoders).toHaveLength(1);
  video.paused = true;
  floating.change({ hostMode: 'system-window' });
  cleanup?.();
  expect(open.mock.calls[0][2].aborted).toBe(true);
  report(8);
  emit('pause');
  await Promise.resolve();
  expect(decoders[1]).toMatchObject({ muted: true, playbackRate: 1.25, volume: 0.3 });
  report(30);
  expect(open.mock.calls[1][2].aborted).toBe(true);
  expect(open.mock.calls[2][1]).toBe(30);
  report(32, false);
  expect(open.mock.calls[2][2].aborted).toBe(true);
  report(32);
  vi.advanceTimersByTime(1100);
  expect(open.mock.calls[3][2].aborted).toBe(true);
  floating.change({ key: null });
  report(33);
  expect(open).toHaveBeenCalledTimes(4);
});

it('uses the actual system decoder and suspends during buffering or seeking even with play intent', async () => {
  const { open, video } = setup();
  floating.change({ hostMode: 'system-window' });
  reportSystem({ hasNativeAudio: true });
  reportSystem({ audioClockActive: false });
  expect(open).not.toHaveBeenCalled();
  video.webkitAudioDecodedByteCount = 400;
  reportSystem({ currentTime: 20 });
  await Promise.resolve();
  expect(decoders[0].play).toHaveBeenCalledOnce();
  reportSystem({ audioClockActive: false, currentTime: 20 });
  expect(open.mock.calls[0][2].aborted).toBe(true);
  reportSystem({ currentTime: 53 });
  expect(open.mock.calls[1][1]).toBe(53);
  reportSystem({ currentTime: 53, hasNativeAudio: true });
  expect(open.mock.calls[1][2].aborted).toBe(true);
});

it('keeps the session when the system window closes and releases it once on owner change', async () => {
  const { open, play, releaseSession } = setup();
  floating.change({ hostMode: 'system-window' });
  cleanup?.();
  reportSystem({});
  floating.change({ hostMode: 'inline', isPlaying: false });
  expect(open.mock.calls[0][2].aborted).toBe(true);
  expect(releaseSession).not.toHaveBeenCalled();
  floating.change({ isPlaying: true });
  await play();
  expect(decoders[1].play).toHaveBeenCalledOnce();
  floating.change({ key: null });
  cleanup?.();
  expect(releaseSession).toHaveBeenCalledOnce();
});
