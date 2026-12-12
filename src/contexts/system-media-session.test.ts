import { afterEach, expect, it, vi } from 'vitest';
import { createMediaRegistry } from './media-registry.singleton';
import { connectSystemMediaSessions } from './system-media-session';
import type { MediaRegistryRegisterInput } from './media-registry.context';
import { EMPTY_SYSTEM_ARTWORK } from '@/shared/system-media-artwork';

function mediaWindow() {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session = {
    metadata: null as MediaMetadataInit | null,
    playbackState: 'none',
    setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => handlers.set(action, handler),
    setPositionState: vi.fn(),
  };
  const window = { navigator: { mediaSession: session } } as unknown as Window;
  return { window, session, handlers };
}

function player(kind: 'audio' | 'video'): MediaRegistryRegisterInput {
  return {
    kind, entryId: kind, title: kind, tabId: kind, libraryId: 3, isPlaying: true,
    currentTime: 10, duration: 90, playbackRate: 1.5,
    play: vi.fn(), pause: vi.fn(), seek: vi.fn(), dismiss: vi.fn(),
  };
}

afterEach(() => vi.unstubAllGlobals());

it('keeps the focused lyric in the app without changing system metadata or resetting playback position', () => {
  vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
  const registry = createMediaRegistry();
  const { window, session } = mediaWindow();
  const disconnect = connectSystemMediaSessions(registry, window);
  const audio = registry.register({ ...player('audio'), artist: 'Artist', album: 'Album', lyricLine: 'First line' });
  const metadata = session.metadata;
  expect(metadata).toMatchObject({ title: 'audio', artist: 'Artist', album: 'Album' });
  expect(metadata).not.toHaveProperty('lyricLine');
  session.setPositionState.mockClear();
  audio.update({ lyricLine: 'Second line' });
  expect(registry.getEntries()[0].lyricLine).toBe('Second line');
  expect(session.metadata).toBe(metadata);
  expect(session.setPositionState).not.toHaveBeenCalled();
  disconnect();
});

it('replaces a closed tab’s cover when returning to a paused, coverless macOS source', () => {
  vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
  const { window, session, handlers } = mediaWindow();
  vi.stubGlobal('window', { electronWindow: { platform: 'darwin' } });
  const registry = createMediaRegistry();
  const disconnect = connectSystemMediaSessions(registry, window);
  const song = { ...player('audio'), isPlaying: false };
  const audio = registry.register(song);
  const video = registry.register({ ...player('video'), thumbnailUrl: 'https://fixture.test/movie.jpg' });
  expect(session.metadata?.artwork).toEqual([{ src: 'https://fixture.test/movie.jpg' }]);
  video.unregister();
  expect(session.metadata).toMatchObject({ title: 'audio', artwork: [{ src: EMPTY_SYSTEM_ARTWORK }] });
  expect(registry.getEntries()[0].thumbnailUrl).toBeUndefined();
  const play = handlers.get('play');
  play?.({ action: 'play' });
  expect(song.play).toHaveBeenCalledOnce();
  audio.unregister();
  play?.({ action: 'play' });
  expect(song.play).toHaveBeenCalledOnce();
  expect(session.metadata).toBeNull();
  expect(session.playbackState).toBe('none');
  disconnect();
});

it('routes system controls to the most recent playing source and falls back when that source pauses', () => {
  vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
  const registry = createMediaRegistry();
  const { window, handlers, session } = mediaWindow();
  const disconnect = connectSystemMediaSessions(registry, window);
  const song = { ...player('audio'), artist: 'Artist', album: 'Album', thumbnailUrl: 'https://fixture.test/cover.png', nextTrack: vi.fn() };
  const audio = registry.register(song);
  expect(session.metadata).toMatchObject({ artist: 'Artist', album: 'Album', artwork: [{ src: song.thumbnailUrl }] });
  handlers.get('nexttrack')?.({ action: 'nexttrack' });
  expect(song.nextTrack).toHaveBeenCalledOnce();
  const priorMetadata = session.metadata;
  audio.update({ currentTime: 15 });
  expect(session.metadata).toBe(priorMetadata);

  const movie = player('video');
  const video = registry.register(movie);
  expect(session.metadata).toMatchObject({ title: 'video', artwork: [] });
  expect(handlers.get('nexttrack')).toBeNull();
  expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 90, position: 10, playbackRate: 1.5 });
  handlers.get('pause')?.({ action: 'pause' });
  handlers.get('seekto')?.({ action: 'seekto', seekTime: 42 });
  expect(movie.pause).toHaveBeenCalledOnce();
  expect(movie.seek).toHaveBeenCalledWith(42);
  handlers.get('stop')?.({ action: 'stop' });
  expect(movie.seek).toHaveBeenLastCalledWith(0);
  video.update({ isPlaying: false });
  expect(session.metadata?.title).toBe('audio');
  handlers.get('seekforward')?.({ action: 'seekforward', seekOffset: 7 });
  expect(song.seek).toHaveBeenCalledWith(22);
  audio.unregister();
  expect(session.metadata?.title).toBe('video');
  expect(session.playbackState).toBe('paused');
  video.unregister();
  expect(session.metadata).toBeNull();
  expect(session.playbackState).toBe('none');
  expect([...handlers.values()].every(handler => !handler)).toBe(true);
  expect(session.setPositionState).toHaveBeenLastCalledWith();
  disconnect();
});

it('moves ownership between documents and leaves the standalone player in charge of its session', () => {
  vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
  const registry = createMediaRegistry();
  const main = mediaWindow();
  const pip = mediaWindow();
  const disconnect = connectSystemMediaSessions(registry, main.window);
  const old = registry.register(player('video'));
  const live = registry.register({ ...player('video'), title: 'Live' });
  old.update({ title: 'Stale' });
  old.unregister();
  expect(main.session.metadata?.title).toBe('Live');
  live.update({ mediaSessionWindow: pip.window });
  expect(main.session.metadata).toBeNull();
  expect(pip.session.metadata?.title).toBe('Live');
  live.update({ mediaSessionWindow: null, externalMediaSession: true });
  expect(main.session.metadata).toBeNull();
  expect(pip.session.metadata).toBeNull();
  expect(registry.getEntries().map(entry => entry.title)).toEqual(['Live']);
  live.update({ externalMediaSession: false, duration: undefined });
  expect(main.session.metadata?.title).toBe('Live');
  expect(main.handlers.get('seekto')).toBeFalsy();
  disconnect();
  expect(main.session.metadata).toBeNull();
});

it('keeps the library audio session when a browser tab and an independent video window report playback', () => {
  vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
  const main = mediaWindow();
  const registry = createMediaRegistry();
  const disconnect = connectSystemMediaSessions(registry, main.window);
  const song = player('audio');
  const audio = registry.register(song);
  const browser = registry.register({ ...player('video'), source: 'browser', entryId: 'web', title: 'Website' });
  const detached = registry.register({ ...player('video'), externalMediaSession: true, entryId: 'detached' });
  expect(main.session.metadata?.title).toBe(song.title);
  main.handlers.get('pause')?.({ action: 'pause' });
  expect(song.pause).toHaveBeenCalledOnce();
  audio.unregister();
  expect(main.session.metadata).toBeNull();
  expect(registry.getEntries().map(item => item.title)).toEqual(['Website', 'video']);
  detached.unregister();
  browser.unregister();
  disconnect();
});
