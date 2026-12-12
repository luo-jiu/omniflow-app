import {
  type MediaEntry,
  type MediaRegistryAPI,
  type MediaRegistryRegisterInput,
} from './media-registry.context';

export function createMediaRegistry(): MediaRegistryAPI {
  const records = new Map<string, MediaRegistryRegisterInput & { playbackOrder: number }>();
  const listeners = new Set<(entries: MediaEntry[]) => void>();
  let playbackOrder = 0;
  let cached: MediaEntry[] = [];

  function emit() {
    cached = Array.from(records.values(), record => ({
      entryId: record.entryId,
      kind: record.kind,
      source: record.source,
      tabId: record.tabId,
      libraryId: record.libraryId,
      title: record.title,
      artist: record.artist,
      album: record.album,
      lyricLine: record.lyricLine,
      isPlaying: record.isPlaying,
      currentTime: record.currentTime,
      duration: record.duration,
      seekStart: record.seekStart,
      seekEnd: record.seekEnd,
      playbackRate: record.playbackRate,
      thumbnailUrl: record.thumbnailUrl,
      previewUrl: record.previewUrl,
      externalMediaSession: record.externalMediaSession,
      mediaSessionWindow: record.mediaSessionWindow,
      hasPreviousTrack: !!record.previousTrack,
      hasNextTrack: !!record.nextTrack,
      playbackOrder: record.playbackOrder,
    }));
    listeners.forEach(listener => listener(cached));
  }

  return {
    register(input) {
      const record = { ...input, playbackOrder: ++playbackOrder };
      records.set(input.entryId, record);
      emit();
      return {
        update(patch) {
          if (records.get(record.entryId) !== record) return;
          const keys = Object.keys(patch) as Array<keyof typeof patch>;
          if (keys.every(key => Object.is(record[key], patch[key]))) return;
          if (patch.isPlaying && !record.isPlaying) record.playbackOrder = ++playbackOrder;
          Object.assign(record, patch);
          emit();
        },
        unregister() {
          if (records.get(record.entryId) === record) {
            records.delete(record.entryId);
            emit();
          }
        },
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getEntries: () => cached,
    play: id => records.get(id)?.play(),
    pause: id => records.get(id)?.pause(),
    seek: (id, time) => records.get(id)?.seek(time),
    previousTrack: id => records.get(id)?.previousTrack?.(),
    nextTrack: id => records.get(id)?.nextTrack?.(),
    // Each playback owner unregisters after it actually stops. A guest command
    // can arrive after navigation or while the guest is still reporting playback.
    dismiss: id => records.get(id)?.dismiss(),
  };
}

export const mediaRegistry = createMediaRegistry();
