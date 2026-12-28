export type SystemVideoPresentation = {
  title: string;
  album?: string;
  artwork?: string;
  hasPreviousTrack?: boolean;
  hasNextTrack?: boolean;
};

export type SystemVideoWindowOpenPayload = SystemVideoPresentation & {
  src: string;
  currentTime: number;
  duration?: number;
  playbackRate?: number;
  deferPlayback?: boolean;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
};

export type SystemVideoWindowCopy = { title: string; closeLabel: string };
export type SystemVideoWindowInitPayload = SystemVideoWindowOpenPayload & { copy: SystemVideoWindowCopy };

export type SystemVideoWindowStatePayload = {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  ended: boolean;
  playbackRate?: number;
  // Play intent stays true during a seek or buffering. The audio clock stops.
  audioClockActive?: boolean;
  hasNativeAudio?: boolean;
};

export type SystemVideoWindowCommandPayload =
  | { type: 'presentation'; presentation: SystemVideoPresentation }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; time: number };
