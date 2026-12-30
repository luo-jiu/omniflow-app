import { discardMediaSession, MediaActivityRecorder, type MediaActivitySource } from './media-activity';
import { loadMediaResume, validMediaPosition, waitForMediaDuration, type MediaPosition } from './media-resume';
import { mediaRegistry } from '@/contexts/media-registry.singleton';
import { type MediaRegistryRegistration } from '@/contexts/media-registry.context';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { resolveFocusedTimedTextCueIndex, type TimedTextCue } from '../timed-text/subtitle';
import type { AudioLyricsReader } from './audio-lyrics';
import { isGlobalAudioOwnedBy, type GlobalAudioOwnerIdentity } from './global-audio-owner';
import { nextAudioTrackIndex, previousAudioTrackIndex, type AudioPlaylist } from './audio-playlist';
import { GlobalAudioSpectrumAnalyser } from './global-audio-spectrum-analyser';
import { mediaVolumePreference } from './media-volume-preference';
import { GlobalAudioPlaybackRequestGate } from './global-audio-playback-request';
import { MEDIA_COVER_LINK_MINUTES, resolveLibraryMediaCover } from './library-media-cover';

export interface AudioTrackPresentation {
  activity?: MediaActivitySource;
  artist?: string;
  album?: string;
  cardNodeId?: number;
  lyricsReader?: AudioLyricsReader;
  playlist?: AudioPlaylist;
  coverNodeId?: number | null;
}

export interface GlobalAudioPlayerState {
  src: string | null;
  sourceNodeId: number | null;
  trackName: string | null;
  album?: string;
  artist?: string;
  ownerType: 'default' | 'asmr';
  ownerKey: string | null;
  tabId: string | null;
  libraryId: number | null;
  thumbnailUrl: string | null;
  coverNodeId?: number | null;
  hasStarted: boolean;
  isPlaying: boolean;
  endedSerial: number;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
}

type StateListener = (state: GlobalAudioPlayerState) => void;

interface AudioCoverRequest {
  sourceRevision: number;
  nodeId: number;
  url?: string;
  refreshTimer?: ReturnType<typeof setTimeout>;
  failed?: boolean;
}

// 单例 entryId：同一时刻最多一条 audio 记录在 MediaHub 中。详见 docs/media-hub-contract.md。
const AUDIO_REGISTRY_ENTRY_ID = 'audio:active';

export class GlobalAudioPlayer {
  private readonly activity = new MediaActivityRecorder();
  captureMediaSession = () => this.activity.captureForTransfer();
  private readonly audio: HTMLAudioElement;
  private readonly spectrumAnalyser: GlobalAudioSpectrumAnalyser;
  private readonly playbackRequestGate = new GlobalAudioPlaybackRequestGate();
  private pendingPosition?: AbortController;
  private playbackAttemptRevision = 0;
  private listeners = new Set<StateListener>();
  private sourceUrl: string | null = null;
  private sourceRevision = 0;
  private sourceNodeId: number | null = null;
  private trackName: string | null = null;
  private ownerType: 'default' | 'asmr' = 'default';
  private ownerKey: string | null = null;
  private tabId: string | null = null;
  private libraryId: number | null = null;
  private thumbnailUrl: string | null = null;
  private cover?: AudioCoverRequest;
  private lyrics?: {
    reader: AudioLyricsReader;
    cardId: number;
    mediaId: number;
    cues: TimedTextCue[];
    unsubscribe: () => void;
  };
  private hasStarted = false;
  private endedSerial = 0;
  private presentation: AudioTrackPresentation = {};
  private trackIndex = -1;
  private registration: MediaRegistryRegistration | null = null;
  private registeredTabId: string | null = null;

  constructor(audio: HTMLAudioElement = new Audio()) {
    this.audio = audio;
    this.spectrumAnalyser = new GlobalAudioSpectrumAnalyser(audio);
    // Cross-origin media can play without CORS, but captureStream() is muted unless
    // the element fetched the source in CORS mode. Set this before any src assignment.
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'metadata';
    const volumePreference = mediaVolumePreference.getState();
    this.audio.volume = volumePreference.volume;
    this.audio.muted = volumePreference.muted;

    const emit = () => this.emitState();
    this.audio.addEventListener('loadedmetadata', emit);
    this.audio.addEventListener('timeupdate', emit);
    this.audio.addEventListener('play', emit);
    this.audio.addEventListener('playing', () => {
      this.spectrumAnalyser.ensureReady(this.sourceUrl);
    });
    this.audio.addEventListener('loadeddata', () => {
      if (!this.audio.paused) {
        this.spectrumAnalyser.ensureReady(this.sourceUrl);
      }
    });
    this.audio.addEventListener('pause', emit);
    this.audio.addEventListener('ended', () => {
      this.endedSerial += 1;
      this.spectrumAnalyser.reset();
      emit();
    });
    this.audio.addEventListener('volumechange', emit);

    mediaVolumePreference.subscribe((preference) => {
      if (this.audio.volume !== preference.volume) {
        this.audio.volume = preference.volume;
      }
      if (this.audio.muted !== preference.muted) {
        this.audio.muted = preference.muted;
      }
    });

    this.audio.addEventListener('ratechange', emit);
  }

  subscribe(listener: StateListener) {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  ensureSource(
    url: string,
    trackName?: string | null,
    options?: AudioTrackPresentation & {
      ownerType?: 'default' | 'asmr';
      ownerKey?: string | null;
      tabId?: string | null;
      libraryId?: number | null;
      thumbnailUrl?: string | null;
      sourceNodeId?: number | null;
      playbackRequestId?: number;
    },
  ): boolean {
    const playbackRequestId = options?.playbackRequestId;
    if (playbackRequestId === undefined) {
      this.beginPlaybackRequest();
    } else if (!this.playbackRequestGate.isCurrent(playbackRequestId)) {
      return false;
    }
    this.sourceRevision += 1;
    const nextOwnerType = options?.ownerType ?? 'default';
    const nextOwnerKey = options?.ownerKey ?? null;
    const nextTabId = options?.tabId ?? null;
    const nextLibraryId = options?.libraryId ?? null;
    const nextThumbnailUrl = options?.thumbnailUrl ?? null;
    const nextSourceNodeId = Number.isFinite(options?.sourceNodeId)
      ? Math.max(Math.floor(options?.sourceNodeId as number), 0) || null
      : null;
    const sameSource = this.sourceUrl === url && this.sourceNodeId === nextSourceNodeId && this.libraryId === nextLibraryId;
    this.sourceUrl = url;
    this.sourceNodeId = nextSourceNodeId;
    if (!sameSource || trackName !== undefined) this.trackName = trackName ?? null;
    this.ownerType = nextOwnerType;
    this.ownerKey = nextOwnerKey;
    this.tabId = nextTabId;
    this.libraryId = nextLibraryId;
    this.thumbnailUrl = nextThumbnailUrl;
    this.activity.bind(this.audio, options?.activity, this.tabId, sameSource && this.hasStarted);
    this.applyPresentation(options ?? {});
    if (sameSource) {
      this.emitState();
      return true;
    }
    this.hasStarted = false;
    this.endedSerial = 0;
    this.spectrumAnalyser.reset();
    this.audio.src = url;
    this.audio.load();
    this.emitState();
    return true;
  }

  beginPlaybackRequest(): number {
    this.pendingPosition?.abort();
    return this.playbackRequestGate.begin();
  }

  cancelPlaybackRequest(playbackRequestId: number): boolean {
    const cancelled = this.playbackRequestGate.cancel(playbackRequestId);
    if (cancelled) this.pendingPosition?.abort();
    return cancelled;
  }

  isPlaybackRequestCurrent(playbackRequestId: number): boolean {
    return this.playbackRequestGate.isCurrent(playbackRequestId);
  }

  // 关闭某个 tab 时由 FileViewerContext 调用：若当前播放归属于该 tab，整体释放。
  releaseForTab(tabId: string) {
    discardMediaSession(tabId);
    if (this.tabId !== tabId) return;
    this.clear();
  }

  releaseForLibrary(libraryId: number) {
    if (this.libraryId !== libraryId) return;
    this.clear();
  }

  async play(playbackRequestId?: number): Promise<boolean> {
    const requestId = playbackRequestId ?? this.beginPlaybackRequest();
    if (!this.isPlaybackRequestCurrent(requestId)) return false;
    const playbackAttemptRevision = ++this.playbackAttemptRevision;
    const requestedSourceUrl = this.sourceUrl;
    const requestedSourceRevision = this.sourceRevision;
    await this.audio.play();
    if (
      !this.isPlaybackRequestCurrent(requestId)
      || this.sourceUrl !== requestedSourceUrl
    ) {
      if (
        this.sourceUrl === requestedSourceUrl
        && this.sourceRevision === requestedSourceRevision
        && this.playbackAttemptRevision === playbackAttemptRevision
      ) {
        this.audio.pause();
        this.emitState();
      }
      return false;
    }
    this.hasStarted = true;
    if (this.cover?.failed) this.cover = undefined;
    this.emitState();
    this.spectrumAnalyser.ensureReady(this.sourceUrl);
    return true;
  }

  pause() {
    this.beginPlaybackRequest();
    this.audio.pause();
    this.emitState();
  }

  async togglePlay() {
    if (this.audio.paused) {
      await this.play();
    } else {
      this.pause();
    }
  }

  restorePosition = async (requestId: number, position: MediaPosition, paused = false): Promise<'located' | 'stale' | 'invalid'> => {
    if (!this.isPlaybackRequestCurrent(requestId)) return 'stale';
    this.pendingPosition?.abort();
    const pending = new AbortController();
    this.pendingPosition = pending;
    // An explicit mark pauses within its own request. Calling pause() here
    // would cancel that very request before the new file's metadata arrived.
    if (paused) this.audio.pause();
    const duration = await waitForMediaDuration(this.audio, pending.signal);
    if (this.pendingPosition === pending) this.pendingPosition = undefined;
    if (pending.signal.aborted || !this.isPlaybackRequestCurrent(requestId)) return 'stale';
    if (!validMediaPosition(position, duration)) return 'invalid';
    this.seekTo(position.seconds);
    return 'located';
  };

  seekTo(nextTime: number) {
    if (!Number.isFinite(nextTime)) return;
    this.pendingPosition?.abort();
    this.audio.currentTime = Math.max(0, nextTime);
    this.emitState();
  }

  setVolume(volume: number) {
    mediaVolumePreference.setVolume(volume);
  }

  setMuted(muted: boolean) {
    mediaVolumePreference.setMuted(muted);
  }

  readSpectrumLevels(target: Float32Array, bandCount = target.length, bands?: Float32Array): boolean {
    return this.spectrumAnalyser.readLevels(target, bandCount, bands);
  }

  clear() {
    this.beginPlaybackRequest();
    this.sourceUrl = null;
    this.sourceRevision += 1;
    this.sourceNodeId = null;
    this.trackName = null;
    this.ownerType = 'default';
    this.ownerKey = null;
    this.tabId = null;
    this.libraryId = null;
    this.thumbnailUrl = null;
    this.hasStarted = false;
    this.activity.release();
    this.applyPresentation({});
    // Release or hand off Now Playing before native teardown can report a pause.
    this.unregisterMedia();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.spectrumAnalyser.reset();
    this.emitState();
  }

  getState(): GlobalAudioPlayerState {
    return {
      src: this.sourceUrl,
      sourceNodeId: this.sourceNodeId,
      trackName: this.trackName,
      artist: this.presentation.artist,
      album: this.presentation.album,
      ownerType: this.ownerType,
      ownerKey: this.ownerKey,
      tabId: this.tabId,
      libraryId: this.libraryId,
      thumbnailUrl: this.thumbnailUrl,
      coverNodeId: this.presentation.coverNodeId,
      hasStarted: this.hasStarted,
      isPlaying: !this.audio.paused,
      endedSerial: this.endedSerial,
      currentTime: Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      volume: this.audio.volume,
      isMuted: this.audio.muted,
    };
  }

  private emitState() {
    this.syncCover();
    this.syncLyrics();
    const snapshot = this.getState();
    this.syncMediaRegistry(snapshot);
    this.listeners.forEach(listener => listener(snapshot));
  }

  private unregisterMedia() {
    this.registration?.unregister();
    this.registration = null;
    this.registeredTabId = null;
  }

  // 服务层自注册：必须 src + tabId + 已 play 过（hasStarted）才进 MediaHub；clear() 时取消注册。
  // hasStarted 守门保持和旧 useRegisterMediaEntry({ enabled: hasStartedPlaying }) 一致，并和 video 服务对齐。
  // 不依赖 React 组件生命周期，避免"关闭归档 tag 后音频仍播但 hub 消失"的旧 bug。
  private syncMediaRegistry(snapshot: GlobalAudioPlayerState) {
    if (!snapshot.src || !snapshot.tabId || !snapshot.hasStarted) {
      if (this.registration) this.unregisterMedia();
      return;
    }
    // tabId 切换（换源 / 换库）时必须重建注册：MediaRegistry update 不接受 tabId 变更。
    if (this.registration && this.registeredTabId !== snapshot.tabId) this.unregisterMedia();
    const title = snapshot.trackName ?? '音频';
    const currentTime = Number.isFinite(snapshot.currentTime) && snapshot.currentTime >= 0
      ? Math.floor(snapshot.currentTime)
      : 0;
    const duration = Number.isFinite(snapshot.duration) && snapshot.duration > 0
      ? snapshot.duration
      : undefined;
    const playlist = this.presentation.playlist;
    const count = playlist?.tracks.length ?? 0;
    const canSkip = this.trackIndex >= 0 && count > 1;
    const cycle = playlist?.mode === 'list-loop';
    // Use the player's sub-second clock even though the progress label ticks in whole seconds.
    const cues = this.lyrics?.cues;
    const lyric = cues?.[resolveFocusedTimedTextCueIndex(cues, snapshot.currentTime)];
    const media = {
      title, currentTime, duration,
      lyricLine: lyric?.lines.join(' '),
      isPlaying: snapshot.isPlaying,
      artist: snapshot.artist,
      album: snapshot.album,
      thumbnailUrl: this.cover?.url || snapshot.thumbnailUrl || undefined,
      playbackRate: this.audio.playbackRate || 1,
      previousTrack: canSkip && (this.trackIndex > 0 || cycle) ? this.previousTrack : undefined,
      nextTrack: canSkip && (this.trackIndex + 1 < count || cycle || playlist?.mode === 'random') ? this.nextTrack : undefined,
    };
    if (!this.registration) {
      this.registration = mediaRegistry.register({
        entryId: AUDIO_REGISTRY_ENTRY_ID,
        kind: 'audio',
        tabId: snapshot.tabId,
        libraryId: snapshot.libraryId,
        ...media,
        play: () => { void this.play().catch(() => {}); },
        pause: () => this.pause(),
        seek: (time: number) => this.seekTo(time),
        dismiss: () => this.clear(),
      });
      this.registeredTabId = snapshot.tabId;
      return;
    }
    this.registration.update({
      ...media,
      libraryId: snapshot.libraryId,
    });
  }

  private syncCover(refresh = false) {
    const libraryId = this.libraryId;
    const nodeId = this.presentation.coverNodeId;
    const previous = this.cover;
    if (!previous && (!this.hasStarted || !nodeId)) return;
    const sameCover = previous && previous.sourceRevision === this.sourceRevision && previous.nodeId === nodeId;
    if (sameCover && !refresh) return;
    clearTimeout(previous?.refreshTimer);
    this.cover = undefined;
    if (!this.hasStarted || !libraryId || !nodeId) return;
    const request: AudioCoverRequest = {
      nodeId, sourceRevision: this.sourceRevision,
      url: sameCover ? previous.url : undefined,
    };
    this.cover = request;
    void resolveLibraryMediaCover(libraryId, nodeId).then(url => {
      if (this.cover !== request || !url) return;
      request.url = url;
      // Older backends return a signed URL. Renew it while this track still owns the session, including when paused.
      if (!url.startsWith('data:')) {
        request.refreshTimer = setTimeout(() => {
          if (this.cover === request) this.syncCover(true);
        }, (MEDIA_COVER_LINK_MINUTES - 1) * 60_000);
      }
      this.emitState();
    }).catch(() => { if (this.cover === request) request.failed = true; });
  }

  private syncLyrics() {
    const { lyricsReader: reader, cardNodeId: cardId } = this.presentation;
    const mediaId = this.sourceNodeId;
    const current = this.lyrics;
    if (this.hasStarted && current && current.reader === reader && current.cardId === cardId
      && current.mediaId === mediaId && reader.libraryId === this.libraryId) return;
    current?.unsubscribe();
    this.lyrics = undefined;
    if (!this.hasStarted || !reader || reader.libraryId !== this.libraryId || !cardId || !mediaId) return;
    const unsubscribe = reader.subscribe(cardId, mediaId, ({ cues }) => {
      if (this.lyrics?.unsubscribe !== unsubscribe) return;
      this.lyrics.cues = cues;
      this.syncMediaRegistry(this.getState());
    });
    this.lyrics = { reader, cardId, mediaId, cues: [], unsubscribe };
  }

  private applyPresentation({ artist, album, playlist, coverNodeId, cardNodeId, lyricsReader }: AudioTrackPresentation) {
    this.presentation = { artist, album, playlist, coverNodeId, cardNodeId, lyricsReader };
    this.trackIndex = playlist?.tracks.findIndex(track => track.nodeId === this.sourceNodeId) ?? -1;
  }

  updateTrackPresentation(
    owner: GlobalAudioOwnerIdentity, sourceNodeId: number, trackName: string,
    thumbnailUrl: string | null, presentation: AudioTrackPresentation,
  ) {
    if (this.sourceNodeId !== sourceNodeId || !isGlobalAudioOwnedBy(this.getState(), owner)) return;
    if (presentation.activity) this.activity.bind(this.audio, presentation.activity, this.tabId, this.hasStarted);
    if (this.trackName === trackName && this.thumbnailUrl === thumbnailUrl
      && this.presentation.album === presentation.album && this.presentation.artist === presentation.artist
      && this.presentation.coverNodeId === presentation.coverNodeId
      && this.presentation.cardNodeId === presentation.cardNodeId
      && this.presentation.lyricsReader === presentation.lyricsReader
      && this.presentation.playlist === presentation.playlist) return;
    this.trackName = trackName;
    this.thumbnailUrl = thumbnailUrl;
    this.applyPresentation(presentation);
    this.emitState();
  }

  private previousTrack = () => this.skipTrack(false);
  private nextTrack = () => this.skipTrack(true);

  private async skipTrack(forward: boolean) {
    const { playlist } = this.presentation;
    if (!this.libraryId || !playlist || this.trackIndex < 0) return;
    const target = forward
      ? nextAudioTrackIndex(this.trackIndex, playlist.tracks.length, playlist.mode)
      : previousAudioTrackIndex(this.trackIndex, playlist.tracks.length, playlist.mode);
    const track = playlist.tracks[target];
    if (!track || target === this.trackIndex) return;
    const requestId = this.beginPlaybackRequest();
    const resume = new AbortController();
    try {
      const [url, position] = await Promise.all([
        getFileLink(track.nodeId, this.libraryId),
        loadMediaResume(track.activity, this.ownerType === 'asmr' ? 'item' : 'work', resume),
      ]);
      if (!url || !this.isPlaybackRequestCurrent(requestId)) return;
      const currentTrack = this.presentation.playlist?.tracks.find(item => item.nodeId === track.nodeId);
      if (!currentTrack) return;
      this.ensureSource(url, currentTrack.title, {
        ...this.presentation,
        ownerKey: this.ownerKey,
        ownerType: this.ownerType,
        tabId: this.tabId,
        libraryId: this.libraryId,
        sourceNodeId: currentTrack.nodeId,
        artist: currentTrack.artist,
        album: currentTrack.album,
        cardNodeId: currentTrack.cardNodeId,
        activity: currentTrack.activity,
        thumbnailUrl: currentTrack.thumbnailUrl,
        coverNodeId: currentTrack.coverNodeId,
        playbackRequestId: requestId,
      });
      if (position && await this.restorePosition(requestId, position) === 'stale') return;
      await this.play(requestId);
    } catch (error) {
      if (this.isPlaybackRequestCurrent(requestId)) runtimeLogger.error('切换音轨失败:', error);
    } finally {
      resume.abort();
    }
  }
}

export const globalAudioPlayer = new GlobalAudioPlayer();
