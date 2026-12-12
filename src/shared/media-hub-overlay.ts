import type { MediaEntry } from '../contexts/media-registry.context';

export type MediaHubAction = { entryId: string } & (
  | { action: 'play' | 'pause' | 'previousTrack' | 'nextTrack' | 'dismiss' | 'activate' }
  | { action: 'seek'; time: number }
);
export type MediaHubOverlayProps = {
  entries: Omit<MediaEntry, 'mediaSessionWindow'>[];
  anchor: { rightFraction: number; bottomFraction: number };
};
export type MediaHubActionRequest = { requestId: string; command: MediaHubAction };
export const SEND_MEDIA_HUB_ACTION = 'overlay:host:media-hub-action';
export const RECEIVE_MEDIA_HUB_ACTION = 'overlay:media-hub-action';

export function isMediaHubAction(value: unknown): value is MediaHubAction {
  if (!value || typeof value !== 'object' || !('entryId' in value) || typeof value.entryId !== 'string' || !('action' in value)) return false;
  return value.action === 'seek' ? 'time' in value && typeof value.time === 'number' && Number.isFinite(value.time)
    : ['play', 'pause', 'previousTrack', 'nextTrack', 'dismiss', 'activate'].some(action => action === value.action);
}
