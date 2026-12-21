import type { LocalFilePreviewSource } from '@/shared/local-file-preview';
import { floatingVideoService } from './floating-video.service';
import { globalAudioPlayer } from './global-audio-player';
import { readLocalPreview, releaseLocalPreview } from './local-preview';

interface PreviewOwner {
  source: string;
  tabId: string;
  libraryId: number | null;
  reloadToken: number;
}

// Only a detached player can outlive its preview. Keep the same grant when its
// tab wakes up, and revoke it as soon as playback is dismissed or replaced.
const detached = new Map<string, {
  preview: LocalFilePreviewSource;
  owner: PreviewOwner;
  unsubscribe: () => void;
}>();

export async function openLocalPreview(owner: PreviewOwner) {
  const previous = detached.get(owner.tabId);
  if (previous) {
    detached.delete(owner.tabId);
    previous.unsubscribe();
    const { owner: last, preview } = previous;
    if (last.source === owner.source && last.reloadToken === owner.reloadToken && last.libraryId === owner.libraryId) {
      return preview;
    }
    const player = preview.type === 'audio' ? globalAudioPlayer : floatingVideoService;
    player.releaseForTab(owner.tabId);
    releaseLocalPreview(preview.url);
  }
  return readLocalPreview(owner.source);
}

export function detachLocalPreview(owner: PreviewOwner, preview: LocalFilePreviewSource) {
  const { url, type } = preview;
  const { tabId, libraryId } = owner;
  const retained = () => {
    if (type === 'video') return floatingVideoService.retainsPlaybackSource(tabId, libraryId, url);
    if (type !== 'audio') return false;
    const state = globalAudioPlayer.getState();
    return state.tabId === tabId && state.libraryId === libraryId && state.src === url;
  };
  if (!retained()) {
    releaseLocalPreview(url);
    return;
  }
  const player = type === 'audio' ? globalAudioPlayer : floatingVideoService;
  const unsubscribe = player.subscribe(() => {
    if (retained()) return;
    detached.delete(tabId);
    unsubscribe();
    releaseLocalPreview(url);
  });
  detached.set(tabId, { preview, owner, unsubscribe });
}
