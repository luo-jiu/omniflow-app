import { createContext } from 'react';

export type MediaKind = 'audio' | 'video';

interface MediaDetails {
  source?: 'browser';
  libraryId: number | null;
  title: string;
  artist?: string;
  album?: string;
  /** Only the focused line for the in-app media hub. */
  lyricLine?: string;
  isPlaying: boolean;
  currentTime?: number;
  duration?: number;
  seekStart?: number;
  seekEnd?: number;
  playbackRate?: number;
  thumbnailUrl?: string;
  previewUrl?: string;
  externalMediaSession?: boolean;
  mediaSessionWindow?: Window | null;
}

interface MediaIdentity {
  entryId: string;
  kind: MediaKind;
  tabId: string;
}

interface TrackActions {
  previousTrack?: () => void;
  nextTrack?: () => void;
}

export interface MediaEntry extends MediaIdentity, MediaDetails {
  hasPreviousTrack?: boolean;
  hasNextTrack?: boolean;
  playbackOrder?: number;
}

export interface MediaRegistryRegisterInput extends MediaIdentity, MediaDetails, TrackActions {
  play: () => void | Promise<void>;
  pause: () => void;
  seek: (time: number) => void;
  dismiss: () => void;
}

export interface MediaRegistryRegistration {
  update(patch: Partial<MediaDetails & TrackActions>): void;
  unregister(): void;
}

export interface MediaRegistryAPI {
  register(input: MediaRegistryRegisterInput): MediaRegistryRegistration;
  subscribe(listener: (entries: MediaEntry[]) => void): () => void;
  getEntries(): MediaEntry[];
  play(entryId: string): void | Promise<void>;
  pause(entryId: string): void;
  seek(entryId: string, time: number): void;
  previousTrack(entryId: string): void;
  nextTrack(entryId: string): void;
  dismiss(entryId: string): void;
}

export const MediaRegistryContext = createContext<MediaRegistryAPI | undefined>(undefined);
