import { getDesktopPlatform } from '@/platform';
import { EMPTY_SYSTEM_ARTWORK } from '@/shared/system-media-artwork';
import type { MediaEntry, MediaRegistryAPI } from './media-registry.context';

export function systemArtworkUrl(url?: string) {
  return url || (getDesktopPlatform() === 'macos' ? EMPTY_SYSTEM_ARTWORK : undefined);
}

function sameMetadata(a: MediaEntry | undefined, b: MediaEntry) {
  return !!a && a.title === b.title && a.artist === b.artist && a.album === b.album && a.thumbnailUrl === b.thumbnailUrl;
}

// The OS exposes one controllable session per document. Prefer the most recently
// started player that is still playing, then the most recently played paused one.
function takesPriority(entry: MediaEntry, current?: MediaEntry) {
  if (!current) return true;
  if (entry.isPlaying !== current.isPlaying) return entry.isPlaying;
  return (entry.playbackOrder ?? 0) > (current.playbackOrder ?? 0);
}

function bindSession(session: MediaSession, registry: MediaRegistryAPI) {
  let current: MediaEntry | undefined;
  const actions = new Set<MediaSessionAction>();

  function setAction(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
    if (!!handler === actions.has(action)) return;
    try {
      session.setActionHandler(action, handler);
      if (handler) actions.add(action);
      else actions.delete(action);
    } catch {
      // Platforms support different subsets of transport controls.
    }
  }

  function seek(offset: number) {
    if (current) registry.seek(current.entryId, (current.currentTime ?? 0) + offset);
  }

  function setPosition(state?: MediaPositionState) {
    try {
      if (state) session.setPositionState?.(state);
      else session.setPositionState?.();
    } catch {
      // A detached player window can lose its active media session during handoff.
    }
  }

  function update(entry?: MediaEntry) {
    const previous = current;
    current = entry;
    if (!entry) {
      for (const action of [...actions]) setAction(action, null);
      session.metadata = null;
      session.playbackState = 'none';
      setPosition();
      return;
    }

    if (!sameMetadata(previous, entry) && typeof MediaMetadata !== 'undefined') {
      const { title, artist, album, thumbnailUrl } = entry;
      const src = systemArtworkUrl(thumbnailUrl);
      try {
        session.metadata = new MediaMetadata({ title, artist, album, artwork: src ? [{ src }] : [] });
      } catch {
        // A malformed artwork URL must not leave the previous track on screen.
        const fallback = systemArtworkUrl();
        session.metadata = new MediaMetadata({ title, artist, album, artwork: fallback ? [{ src: fallback }] : [] });
      }
    }
    if (entry.isPlaying !== previous?.isPlaying) session.playbackState = entry.isPlaying ? 'playing' : 'paused';

    const canSeek = Number.isFinite(entry.duration) && (entry.duration ?? 0) > 0;
    setAction('play', () => { if (current) void registry.play(current.entryId); });
    setAction('pause', () => { if (current) registry.pause(current.entryId); });
    setAction('stop', () => {
      if (!current) return;
      const { entryId, duration } = current;
      registry.pause(entryId);
      if (duration && Number.isFinite(duration)) registry.seek(entryId, 0);
    });
    setAction('seekto', canSeek ? ({ seekTime }) => {
      if (current && seekTime !== undefined && Number.isFinite(seekTime)) registry.seek(current.entryId, seekTime);
    } : null);
    setAction('seekbackward', canSeek ? ({ seekOffset }) => seek(-(seekOffset ?? 10)) : null);
    setAction('seekforward', canSeek ? ({ seekOffset }) => seek(seekOffset ?? 10) : null);
    setAction('previoustrack', entry.hasPreviousTrack ? () => { if (current) registry.previousTrack(current.entryId); } : null);
    setAction('nexttrack', entry.hasNextTrack ? () => { if (current) registry.nextTrack(current.entryId); } : null);

    if (previous?.entryId === entry.entryId && previous.isPlaying === entry.isPlaying
      && previous.currentTime === entry.currentTime && previous.duration === entry.duration
      && previous.playbackRate === entry.playbackRate) return;
    const duration = entry.duration;
    const time = entry.currentTime ?? 0;
    if (canSeek && duration !== undefined) {
      const position = Math.min(duration, Math.max(0, Number.isFinite(time) ? time : 0));
      const playbackRate = entry.playbackRate ?? 1;
      setPosition({ duration, position, playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1 });
    } else {
      setPosition();
    }
  }

  return update;
}

export function connectSystemMediaSessions(registry: MediaRegistryAPI, mainWindow: Window) {
  const bindings = new Map<MediaSession, ReturnType<typeof bindSession>>();
  function sync(entries: MediaEntry[]) {
    const selected = new Map<MediaSession, MediaEntry>();
    for (const entry of entries) {
      // Guest webContents and the independent video window publish their own sessions.
      if (entry.source === 'browser' || entry.externalMediaSession) continue;
      const host = entry.mediaSessionWindow ?? mainWindow;
      if (host.closed) continue;
      const session = host.navigator.mediaSession;
      if (session && takesPriority(entry, selected.get(session))) selected.set(session, entry);
    }
    for (const [session, update] of bindings) {
      if (!selected.has(session)) {
        update();
        bindings.delete(session);
      }
    }
    for (const [session, entry] of selected) {
      let update = bindings.get(session);
      if (!update) {
        update = bindSession(session, registry);
        bindings.set(session, update);
      }
      update(entry);
    }
  }
  sync(registry.getEntries());
  const unsubscribe = registry.subscribe(sync);
  return () => { unsubscribe(); sync([]); };
}
