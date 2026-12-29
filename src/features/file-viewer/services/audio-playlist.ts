import type { MediaActivitySource } from './media-activity';

export type AudioRepeatMode = 'order' | 'list-loop' | 'single-loop' | 'random';

export interface AudioPlaylist {
  tracks: ReadonlyArray<{
    nodeId: number;
    cardNodeId?: number;
    activity?: MediaActivitySource;
    title: string;
    artist?: string;
    album?: string;
    thumbnailUrl: string | null;
    coverNodeId: number | null;
  }>;
  mode: AudioRepeatMode;
}

export function nextAudioTrackIndex(index: number, count: number, mode: AudioRepeatMode, fromEnded = false) {
  if (count === 0) return -1;
  if (mode === 'single-loop' && fromEnded && index >= 0) return index;
  if (mode === 'random') {
    const random = Math.floor(Math.random() * count);
    return random === index ? (random + 1) % count : random;
  }
  if (index + 1 < count) return index + 1;
  return mode === 'list-loop' ? 0 : -1;
}

export function previousAudioTrackIndex(index: number, count: number, mode: AudioRepeatMode) {
  if (count === 0) return -1;
  if (index > 0) return index - 1;
  return mode === 'list-loop' && index === 0 ? count - 1 : 0;
}
