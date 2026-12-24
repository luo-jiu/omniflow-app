import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type EventListener = () => void;

class FakeMediaStream {
  private audioTracks: MediaStreamTrack[] = [];
  private listeners = new Set<EventListener>();

  constructor(hasAudioTrack = false) {
    if (hasAudioTrack) {
      this.audioTracks.push({} as MediaStreamTrack);
    }
  }

  addEventListener(type: string, listener: EventListener) {
    if (type === 'addtrack') this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: EventListener) {
    if (type === 'addtrack') this.listeners.delete(listener);
  }

  getAudioTracks() {
    return this.audioTracks;
  }

  addAudioTrack() {
    this.audioTracks.push({} as MediaStreamTrack);
    this.listeners.forEach(listener => listener());
  }
}

class SpectrumAudio {
  crossOrigin: string | null = null;
  currentTime = 0;
  duration = 120;
  ended = false;
  muted = false;
  paused = true;
  preload = '';
  src = '';
  volume = 0.7;
  private listeners = new Map<string, Set<EventListener>>();
  private streamIndex = 0;

  constructor(private readonly streams: FakeMediaStream[]) {}

  addEventListener(type: string, listener: EventListener) {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  captureStream() {
    const stream = this.streams[Math.min(this.streamIndex, this.streams.length - 1)];
    this.streamIndex += 1;
    return stream as unknown as MediaStream;
  }

  load() {}

  pause() {
    this.paused = true;
  }

  async play() {
    this.paused = false;
    this.dispatch('play');
  }

  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }

  private dispatch(type: string) {
    this.listeners.get(type)?.forEach(listener => listener());
  }
}

class DefaultSpectrumAudio extends SpectrumAudio {
  constructor() {
    super([new FakeMediaStream()]);
  }
}

class FakeAnalyserNode {
  frequencyBinCount = 1024;
  fftSize = 0;
  minDecibels = -100;
  maxDecibels = -30;
  smoothingTimeConstant = 0;
  disconnect = vi.fn();

  getFloatFrequencyData(target: Float32Array) {
    target.fill(-65);
  }
}

class FakeMediaStreamAudioSourceNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

const audioContexts: FakeAudioContext[] = [];

class FakeAudioContext {
  readonly analyser = new FakeAnalyserNode();
  readonly source = new FakeMediaStreamAudioSourceNode();
  sampleRate = 48_000;
  readonly state = 'running';
  close = vi.fn(async () => undefined);
  resume = vi.fn(async () => undefined);

  constructor() {
    audioContexts.push(this);
  }

  createAnalyser() {
    return this.analyser;
  }

  createMediaStreamSource() {
    return this.source;
  }
}

describe('GlobalAudioPlayer spectrum analysis', () => {
  beforeEach(() => {
    audioContexts.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('Audio', DefaultSpectrumAudio);
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('waits for a delayed decoded audio track before exposing FFT levels', async () => {
    const stream = new FakeMediaStream();
    const audio = new SpectrumAudio([stream]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    const levels = new Float32Array(8);

    player.ensureSource('https://storage.test/song.m4a');
    await player.play();

    expect(player.readSpectrumLevels(levels)).toBe(false);
    stream.addAudioTrack();
    await Promise.resolve();

    expect(player.readSpectrumLevels(levels)).toBe(true);
    expect(Math.max(...levels)).toBeGreaterThan(0);
    player.clear();
  });

  it('enables anonymous CORS before assigning a media source so captured tracks stay readable', async () => {
    const audio = new SpectrumAudio([new FakeMediaStream(true)]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);

    expect(audio.crossOrigin).toBe('anonymous');
    player.ensureSource('https://storage.test/song.mp3');
    expect(audio.crossOrigin).toBe('anonymous');
    player.clear();
  });

  it.each([44_100, 48_000, 96_000])('reads five ordered bands and the canvas from one frame at %i Hz', async sampleRate => {
    const audio = new SpectrumAudio([new FakeMediaStream(true)]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    player.ensureSource('https://storage.test/bands.wav');
    await player.play();
    audioContexts[0].sampleRate = sampleRate;
    const { analyser } = audioContexts[0];
    const bins = new Float32Array(analyser.frequencyBinCount);
    const read = vi.spyOn(analyser, 'getFloatFrequencyData').mockImplementation(target => target.set(bins));
    const levels = new Float32Array(60);
    const bands = new Float32Array(5);

    [100, 290, 1000, 2700, 6500].forEach((hz, index) => {
      bins.fill(-Infinity);
      bins[Math.round(hz * analyser.fftSize / sampleRate)] = -20;
      expect(player.readSpectrumLevels(levels, levels.length, bands)).toBe(true);
      expect(read).toHaveBeenCalledTimes(index + 1);
      expect(bands[index]).toBeGreaterThan(0.4);
      expect(bands.filter(value => value > 0)).toHaveLength(1);
    });
    bins.fill(-Infinity);
    player.readSpectrumLevels(levels, 0, bands);
    expect(Array.from(bands)).toEqual([0, 0, 0, 0, 0]);
    player.clear();
  });

  it('preserves loud band differences above the canvas ceiling and gates quiet bins', async () => {
    const audio = new SpectrumAudio([new FakeMediaStream(true)]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);
    player.ensureSource('https://storage.test/levels.wav');
    await player.play();
    const context = audioContexts[0];
    const levels = new Float32Array(60);
    const bands = new Float32Array(5);
    const bins = new Float32Array(context.analyser.frequencyBinCount);
    vi.spyOn(context.analyser, 'getFloatFrequencyData').mockImplementation(target => target.set(bins));

    bins.fill(-65);
    player.readSpectrumLevels(levels, levels.length, bands);
    expect(levels[0]).toBeCloseTo(127 / 255);
    bins.fill(-28);
    player.readSpectrumLevels(levels, levels.length, bands);
    const steady = bands.slice();
    expect(levels.every(value => value === 1)).toBe(true);
    bins.fill(-14, 2, 7); // 46.875 to 140.625 Hz at 48 kHz.
    player.readSpectrumLevels(levels, levels.length, bands);
    expect(bands[0] - steady[0]).toBeGreaterThan(0.2);
    expect(bands.slice(1)).toEqual(steady.slice(1));
    expect(levels.every(value => value === 1)).toBe(true);

    context.sampleRate = 8_000;
    bins.fill(-85);
    bins[256] = -16; // 1 kHz stays in the middle even when the treble is absent.
    player.readSpectrumLevels(levels, 0, bands);
    expect(bands[2]).toBeGreaterThan(0);
    expect(bands.filter(value => value !== 0)).toHaveLength(1);
    player.clear();
  });

  it('rebuilds the captured stream graph when playback changes source', async () => {
    const firstStream = new FakeMediaStream(true);
    const secondStream = new FakeMediaStream(true);
    const audio = new SpectrumAudio([firstStream, secondStream]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);

    player.ensureSource('https://storage.test/first.mp3');
    await player.play();
    await Promise.resolve();
    expect(audioContexts).toHaveLength(1);

    player.ensureSource('https://storage.test/second.flac');
    expect(audioContexts[0].source.disconnect).toHaveBeenCalledOnce();
    expect(audioContexts[0].close).toHaveBeenCalledOnce();

    await player.play();
    await Promise.resolve();
    expect(audioContexts).toHaveLength(2);
    player.clear();
  });

  it('keeps the existing analysis graph when the same source only updates metadata', async () => {
    const stream = new FakeMediaStream(true);
    const audio = new SpectrumAudio([stream]);
    const { GlobalAudioPlayer } = await import('./global-audio-player');
    const player = new GlobalAudioPlayer(audio as unknown as HTMLAudioElement);

    player.ensureSource('https://storage.test/song.ogg', 'Original title');
    await player.play();
    await Promise.resolve();
    expect(audioContexts).toHaveLength(1);

    player.ensureSource('https://storage.test/song.ogg', 'Updated title');
    await player.play();
    await Promise.resolve();
    expect(audioContexts).toHaveLength(1);
    expect(audioContexts[0].source.disconnect).not.toHaveBeenCalled();
    player.clear();
  });
});
