import type { GlobalAudioPlayerState } from './global-audio-player';

// A paused source still owns seek, queue and media controls until it is replaced.
export function globalAudioRetentionReason(
  state: Pick<GlobalAudioPlayerState, 'isPlaying' | 'libraryId' | 'tabId' | 'src'>,
  tabId: string,
  libraryId: number | null,
  pending = false,
): 'playing' | 'busy' | null {
  if (state.tabId === tabId && state.libraryId === libraryId) {
    if (state.isPlaying) return 'playing';
    if (state.src) return 'busy';
  }
  return pending ? 'busy' : null;
}
