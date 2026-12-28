import { floatingVideoService } from './floating-video.service';

export type OpenCompatibleAudio = (url: string, startSeconds: number, signal: AbortSignal) => Promise<string>;

type Clock = Pick<HTMLMediaElement, 'currentTime' | 'duration' | 'volume' | 'muted' | 'playbackRate'>;
type Stream = { audio: HTMLAudioElement; abort: AbortController; start: number };

const codecTypes = new Map([
  ['eac3', 'audio/mp4; codecs="ec-3"'],
  ['ac3', 'audio/mp4; codecs="ac-3"'],
  ['dts', 'audio/mp4; codecs="dtsc"'],
  ['truehd', 'audio/mp4; codecs="mlpa"'],
]);

function nativeAudio(video: HTMLVideoElement, type: string) {
  const media = video as HTMLVideoElement & {
    webkitAudioDecodedByteCount?: number;
    audioTracks?: ArrayLike<{ enabled: boolean }>;
  };
  if (media.audioTracks && Array.from(media.audioTracks).some(track => track.enabled)) return true;
  if (media.webkitAudioDecodedByteCount !== undefined) return media.webkitAudioDecodedByteCount > 0;
  return Boolean(video.canPlayType(type));
}

function includesTime(ranges: TimeRanges, time: number) {
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= time && time < ranges.end(i)) return true;
  }
  return false;
}

// The video stays the sole playback clock and volume owner. Streaming MP3 may
// only allow seeking within its buffer. Nudge the rate for smaller offsets.
function align({ audio, start }: Stream, clock: Clock) {
  audio.muted = clock.muted;
  audio.volume = clock.volume;
  const position = clock.currentTime - start;
  const drift = position - audio.currentTime;
  let correction = 0;
  if (audio.readyState >= 2 && !audio.seeking && Math.abs(drift) > 0.05) {
    correction = Math.max(-0.1, Math.min(0.1, drift * 0.5));
    if (Math.abs(drift) > 0.18 && includesTime(audio.buffered, position) && includesTime(audio.seekable, position)) {
      audio.currentTime = position;
      correction = 0;
    }
  }
  const rate = Math.max(0.0625, Math.min(16, clock.playbackRate * (1 + correction)));
  if (audio.playbackRate !== rate) audio.playbackRate = rate;
}

const attached = new WeakMap<HTMLVideoElement, () => void>();

/** A decoder for an existing pooled video, including its detached hosts. */
export function attachCompatibleVideoAudio(
  video: HTMLVideoElement,
  key: string,
  url: string,
  codec: string | null | undefined,
  open: OpenCompatibleAudio,
  reportFailure: (failed: boolean) => void,
  releaseSession?: () => void,
) {
  attached.get(video)?.();
  const type = codecTypes.get(codec?.toLowerCase() ?? '');
  if (!type) return;

  const canPlayInline = () => !video.paused && !video.ended && !video.error && !video.seeking && video.readyState >= 3;
  let stream: Stream | undefined;
  let mounted = true;
  let exhausted = false;
  let external: (Clock & { hasNativeAudio?: boolean }) | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const needsDecoder = () => video.getAttribute('src') === url && !(external
    ? external.hasNativeAudio ?? Boolean(video.canPlayType(type))
    : nativeAudio(video, type));
  function stop() {
    const previous = stream;
    stream = undefined;
    if (!previous) return;
    const { audio, abort } = previous;
    abort.abort();
    audio.onerror = audio.onended = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function suspend() {
    clearTimeout(watchdog);
    external = undefined;
    exhausted = false;
    stop();
  }

  async function start(clock: Clock) {
    const audio = new Audio();
    const next = { audio, abort: new AbortController(), start: clock.currentTime };
    stream = next;
    const finish = (failed: boolean) => {
      if (stream !== next) return;
      exhausted = true;
      stop();
      if (mounted) reportFailure(failed);
    };
    audio.onerror = () => finish(true);
    audio.onended = () => {
      // A truncated MP3 can surface as clean EOF. Allow for short trailing silence.
      const current = external ?? video;
      finish(Number.isFinite(current.duration) && current.duration - current.currentTime > 3);
    };
    try {
      const source = await open(url, next.start, next.abort.signal);
      if (stream !== next) return;
      if (!needsDecoder() || (!external && !canPlayInline())) return stop();
      audio.src = source;
      audio.defaultPlaybackRate = (external ?? video).playbackRate;
      align(next, external ?? video);
      await audio.play();
      if (stream === next) {
        align(next, external ?? video);
        if (mounted) reportFailure(false);
      }
    } catch { finish(true); }
  }

  function sync(clock: Clock) {
    if (!needsDecoder()) return stop();
    if (stream) align(stream, clock);
    else if (!exhausted && Number.isFinite(clock.currentTime) && clock.currentTime >= 0) void start(clock);
  }

  function local(event?: Event) {
    const owner = floatingVideoService.getState();
    if (owner.key !== key || owner.hostMode === 'system-window') return;
    if (!canPlayInline() || event?.type === 'waiting' || event?.type === 'emptied') return suspend();
    sync(video);
  }

  // The system window takes over with a different element. Follow its reported
  // position, not the paused inline element. A stalled host stops reporting.
  const offSystem = window.electronSystemVideo?.onState(state => {
    const owner = floatingVideoService.getState();
    if (owner.key !== key || owner.hostMode !== 'system-window') return;
    if (!state.isPlaying || state.ended || state.audioClockActive === false || !Number.isFinite(state.currentTime)) {
      return suspend();
    }
    const rate = state.playbackRate ?? video.playbackRate;
    if (external && (state.currentTime < external.currentTime - 0.1
      || state.currentTime - external.currentTime > Math.max(1, rate))) suspend();
    external = { ...state, playbackRate: rate };
    clearTimeout(watchdog);
    watchdog = setTimeout(suspend, 1000);
    sync(external);
  });

  const offOwner = floatingVideoService.subscribe(state => {
    // Closing just the system window leaves a paused media entry. It can play
    // the parked element again before its viewer is mounted.
    if (!mounted && (state.key !== key || video.getAttribute('src') !== url)) return dispose();
    if (state.key !== key || !state.isPlaying || (external && state.hostMode !== 'system-window')) suspend();
    else if (state.hostMode === 'system-window' && !external) stop();
  });
  const events = ['playing', 'pause', 'timeupdate', 'ratechange', 'volumechange', 'seeking', 'seeked',
    'waiting', 'ended', 'error', 'emptied'];
  function dispose() {
    if (attached.get(video) !== dispose) return;
    attached.delete(video);
    offOwner();
    offSystem?.();
    for (const event of events) video.removeEventListener(event, local);
    suspend();
    releaseSession?.();
  }

  attached.set(video, dispose);
  for (const event of events) video.addEventListener(event, local);
  local();
  return () => {
    mounted = false;
    const owner = floatingVideoService.getState();
    if (owner.key !== key || owner.hostMode === 'inline' || video.getAttribute('src') !== url) dispose();
  };
}
