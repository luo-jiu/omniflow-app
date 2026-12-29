import { afterEach, describe, expect, it, vi } from 'vitest';

const { resolveCover } = vi.hoisted(() => ({ resolveCover: vi.fn<(libraryId: number, nodeId: number) => Promise<string>>() }));
vi.mock('./library-media-cover', () => ({ resolveLibraryMediaCover: resolveCover, MEDIA_COVER_LINK_MINUTES: 120 }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getFileLink: async (id: number) => `https://files.example.test/${id}`,
  getChildrenByNodeId: vi.fn(),
}));

class SharedPendingPlayAudio {
  currentTime = 0;
  duration = 120;
  ended = false;
  muted = false;
  paused = true;
  preload = '';
  src = '';
  volume = 0.7;
  pauseCalls = 0;

  private pendingPlay: Promise<void> | null = null;
  private resolvePendingPlay: (() => void) | null = null;

  timeUpdate = () => {};

  addEventListener(event: string, callback: () => void) {
    if (event === 'timeupdate') this.timeUpdate = callback;
  }

  load() {}

  pause() {
    this.pauseCalls += 1;
    this.paused = true;
  }

  play(): Promise<void> {
    if (!this.pendingPlay) {
      this.pendingPlay = new Promise((resolve) => {
        this.resolvePendingPlay = resolve;
      });
    }
    return this.pendingPlay;
  }

  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }

  resolvePlay() {
    this.paused = false;
    this.resolvePendingPlay?.();
  }
}

describe('GlobalAudioPlayer playback attempts', () => {
  afterEach(() => {
    resolveCover.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('does not let an older same-source play completion pause the newer attempt', async () => {
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const audio = new SharedPendingPlayAudio();
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);

    player.ensureSource('https://example.test/audio.mp3');
    const firstPlay = player.play();
    const secondPlay = player.play();

    audio.resolvePlay();

    await expect(firstPlay).resolves.toBe(false);
    await expect(secondPlay).resolves.toBe(true);
    expect(audio.pauseCalls).toBe(0);
    expect(player.getState().isPlaying).toBe(true);
  });

  it('does not seek an old mark into a new source or override a manual seek during metadata loading', async () => {
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const audio = Object.assign(new EventTarget(), {
      duration: NaN, currentTime: 0, paused: true, load: vi.fn(), pause: vi.fn(), removeAttribute: vi.fn(),
    });
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    const first = player.beginPlaybackRequest();
    player.ensureSource('first.wav', null, { playbackRequestId: first });
    const old = player.restorePosition(first, { seconds: 45 }, true);
    const second = player.beginPlaybackRequest();
    player.ensureSource('second.wav', null, { playbackRequestId: second });
    const pending = player.restorePosition(second, { seconds: 90 });
    player.seekTo(3);
    audio.duration = 120;
    audio.dispatchEvent(new Event('loadedmetadata'));
    await expect(old).resolves.toBe('stale');
    await expect(pending).resolves.toBe('stale');
    expect(audio.currentTime).toBe(3);
    await expect(player.restorePosition(second, { seconds: 90, endSeconds: 120 }, true)).resolves.toBe('located');
    expect(audio.currentTime).toBe(90);
    player.clear();
  });

  it.each([true, false])('clears Now Playing before audio teardown on tab close (paused=%s)', async paused => {
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value); } });
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
    const { connectSystemMediaSessions } = await import('@/contexts/system-media-session');
    const session = { metadata: null, playbackState: 'none', setPositionState: vi.fn(), setActionHandler: vi.fn() };
    const disconnect = connectSystemMediaSessions(mediaRegistry, { navigator: { mediaSession: session } } as unknown as Window);
    const audio = new SharedPendingPlayAudio();
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    player.ensureSource('track.mp3', 'Track', { ownerType: 'asmr', libraryId: 3, tabId: 'track' });
    const play = player.play();
    audio.resolvePlay();
    await play;
    if (paused) player.pause();
    player.releaseForTab('other');
    expect(session.metadata).toMatchObject({ title: 'Track' });
    expect(session.playbackState).toBe(paused ? 'paused' : 'playing');
    const teardown = vi.spyOn(audio, 'pause').mockImplementationOnce(() => {
      expect(session.metadata).toBeNull();
      expect(session.playbackState).toBe('none');
      expect(session.setPositionState).toHaveBeenLastCalledWith();
      audio.paused = true;
    });
    player.releaseForTab('track');
    expect(teardown).toHaveBeenCalledOnce();
    expect(mediaRegistry.getEntries()).toEqual([]);
    expect(audio.src).toBe('');
    disconnect();
  });

  it('follows sub-second lyric changes, paused seeks and background track skips without leaking old lyrics', async () => {
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const { createAudioLyricsReader } = await import('./audio-lyrics');
    const { getChildrenByNodeId } = await import('@/features/file-explorer/services/file.api');
    const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
    const audio = new SharedPendingPlayAudio();
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    const tracks = [11, 12, 13].map(nodeId => ({
      nodeId, cardNodeId: nodeId + 20, title: String(nodeId), coverNodeId: null, thumbnailUrl: null,
      artist: nodeId === 12 ? 'Second artist' : undefined, album: nodeId === 12 ? 'Second album' : undefined,
    }));
    const source = { type: 'file', name: 'song', ext: 'lrc', id: 51 };
    vi.mocked(getChildrenByNodeId).mockResolvedValueOnce([source])
      .mockResolvedValueOnce([{ ...source, id: 52 }]).mockResolvedValueOnce([]);
    let finishLate!: (response: { status: number; body: string }) => void;
    const fetch = vi.fn().mockResolvedValueOnce({ status: 200, body: '[00:00]One\n[00:00.50]Two' })
      .mockImplementationOnce(() => new Promise(resolve => { finishLate = resolve; }));
    vi.stubGlobal('window', { electronAPI: { fetch } });
    player.ensureSource('song.mp3', '11', {
      tabId: 'tab', libraryId: 3, sourceNodeId: 11, cardNodeId: 31, playlist: { tracks, mode: 'order' },
      lyricsReader: createAudioLyricsReader({ libraryId: 3, resourceKey: 'archive:21', archive: true }),
    });
    expect(getChildrenByNodeId).not.toHaveBeenCalled();
    const play = player.play();
    audio.resolvePlay();
    await play;
    const current = () => mediaRegistry.getEntries()[0];
    await vi.waitFor(() => expect(current()?.lyricLine).toBe('One'));
    audio.currentTime = 0.75;
    audio.timeUpdate();
    expect(current()).toMatchObject({ currentTime: 0, lyricLine: 'Two' });
    const unchanged = current();
    audio.currentTime = 0.9;
    audio.timeUpdate();
    expect(current()).toBe(unchanged);
    player.pause();
    mediaRegistry.seek('audio:active', 0.1);
    expect(current()).toMatchObject({ isPlaying: false, lyricLine: 'One' });
    await mediaRegistry.nextTrack('audio:active');
    expect(current()).toMatchObject({ artist: 'Second artist', album: 'Second album' });
    expect(current().lyricLine).toBeUndefined();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await mediaRegistry.nextTrack('audio:active');
    finishLate({ status: 200, body: '[00:00]Old song' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(vi.mocked(getChildrenByNodeId).mock.calls).toEqual([[31, 3], [32, 3], [33, 3]]);
    expect(current().title).toBe('13');
    expect(current().artist).toBeUndefined();
    expect(current().album).toBeUndefined();
    expect(current().lyricLine).toBeUndefined();
    player.releaseForTab('tab');
    expect(mediaRegistry.getEntries()).toEqual([]);
  });

  it('loads artwork only for the playing track and ignores stale cover completions across skips', async () => {
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
    const audio = new SharedPendingPlayAudio();
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    const tracks = [11, 12, 13].map(nodeId => ({ nodeId, title: String(nodeId), coverNodeId: nodeId + 10, thumbnailUrl: null }));
    let sendFirstCover!: (url: string) => void;
    resolveCover.mockImplementationOnce(() => new Promise(resolve => { sendFirstCover = resolve; }))
      .mockResolvedValueOnce('data:image/png;base64,Ag==');
    player.ensureSource('first.mp3', '11', {
      libraryId: 3, tabId: 'tab', ownerKey: 'archive', sourceNodeId: 11, coverNodeId: 21,
      playlist: { tracks, mode: 'order' },
    });
    expect(resolveCover).not.toHaveBeenCalled();
    const play = player.play();
    audio.resolvePlay();
    await play;
    await mediaRegistry.nextTrack('audio:active');
    sendFirstCover('data:image/png;base64,AQ==');
    await Promise.resolve();
    expect(resolveCover.mock.calls).toEqual([[3, 21], [3, 22]]);
    expect(mediaRegistry.getEntries()[0]).toMatchObject({ title: '12', thumbnailUrl: 'data:image/png;base64,Ag==' });
    player.clear();
  });

  it('renews fallback artwork while paused and discards a late renewal after release', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', SharedPendingPlayAudio);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const { mediaRegistry } = await import('@/contexts/media-registry.singleton');
    const audio = new SharedPendingPlayAudio();
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    let renew!: (url: string) => void;
    resolveCover.mockResolvedValueOnce('https://files.example.test/art?signature=1')
      .mockImplementationOnce(() => new Promise(resolve => { renew = resolve; }));
    player.ensureSource('audio.mp3', 'song', { libraryId: 3, tabId: 'tab', sourceNodeId: 11, coverNodeId: 21 });
    const play = player.play();
    audio.resolvePlay();
    await play;
    player.pause();
    expect(mediaRegistry.getEntries()[0].thumbnailUrl).toContain('signature=1');
    await vi.advanceTimersByTimeAsync(119 * 60_000);
    expect(resolveCover).toHaveBeenCalledTimes(2);
    player.releaseForLibrary(3);
    renew('https://files.example.test/art?signature=2');
    await Promise.resolve();
    expect(mediaRegistry.getEntries()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
