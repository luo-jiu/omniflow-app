import { afterEach, describe, expect, it, vi } from 'vitest';

const { resolveCover } = vi.hoisted(() => ({ resolveCover: vi.fn<(libraryId: number, nodeId: number) => Promise<string>>() }));
vi.mock('./library-media-cover', () => ({ resolveLibraryMediaCover: resolveCover, MEDIA_COVER_LINK_MINUTES: 120 }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getFileLink: async (id: number) => `https://files.example.test/${id}`,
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

  addEventListener() {}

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
