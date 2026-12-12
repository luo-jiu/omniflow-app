import type { MediaRegistryAPI, MediaRegistryRegistration } from '@/contexts/media-registry.context';
import type { BrowserMediaBridge, BrowserMediaCommand, BrowserMediaTab, BrowserMediaTarget } from '@/shared/browser-media';
import { runtimeLogger } from '@/utils/runtimeLogger';

function playerControls(bridge: BrowserMediaBridge, target: BrowserMediaTarget) {
  const send = (command: BrowserMediaCommand) => {
    void bridge.command(target, command).catch(error => runtimeLogger.warn('网页播放控制失败', error));
  };
  return {
    play: () => send({ type: 'play' }),
    pause: () => send({ type: 'pause' }),
    dismiss: () => send({ type: 'dismiss' }),
    seek: (time: number) => send({ type: 'seek', time }),
    previousTrack: () => send({ type: 'previous' }),
    nextTrack: () => send({ type: 'next' }),
  };
}

/** The guest owns playback. Keep only a projection for the workspace toolbar. */
export function connectBrowserMedia(registry: MediaRegistryAPI, bridge?: BrowserMediaBridge) {
  if (!bridge) return () => {};
  const players = new Map<string, { controls: ReturnType<typeof playerControls>; registration: MediaRegistryRegistration }>();
  let active = true;
  let receivedUpdate = false;

  const apply = (tabs: BrowserMediaTab[]) => {
    if (!active) return;
    const current = new Map(tabs.map(tab => [
      JSON.stringify(['browser', tab.libraryId, tab.tabId, tab.documentId, tab.playerId]), tab,
    ] as const));
    for (const [id, player] of players) {
      if (current.has(id)) continue;
      player.registration.unregister();
      players.delete(id);
    }
    for (const [id, tab] of current) {
      const { libraryId, tabId, documentId, playerId } = tab;
      const player = players.get(id);
      const controls = player?.controls ?? playerControls(bridge, { libraryId, tabId, documentId, playerId });
      const details = {
        title: tab.title, artist: tab.artist, album: tab.album, thumbnailUrl: tab.artwork,
        isPlaying: tab.isPlaying, currentTime: tab.currentTime, playbackRate: tab.playbackRate,
        duration: tab.duration, seekStart: tab.seekStart, seekEnd: tab.seekEnd,
        previousTrack: tab.hasPreviousTrack ? controls.previousTrack : undefined,
        nextTrack: tab.hasNextTrack ? controls.nextTrack : undefined,
      };
      if (player) player.registration.update(details);
      else {
        const registration = registry.register({
          entryId: id, libraryId, tabId, kind: tab.kind, source: 'browser', ...controls, ...details,
        });
        players.set(id, { registration, controls });
      }
    }
  };

  const unsubscribe = bridge.onChange(tabs => { receivedUpdate = true; apply(tabs); });
  void bridge.list().then(tabs => { if (!receivedUpdate) apply(tabs); })
    .catch(error => runtimeLogger.warn('读取网页播放状态失败', error));
  return () => {
    active = false;
    unsubscribe();
    for (const { registration } of players.values()) registration.unregister();
    players.clear();
  };
}
