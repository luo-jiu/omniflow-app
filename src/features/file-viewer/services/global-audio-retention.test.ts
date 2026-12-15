import { describe, expect, it } from 'vitest';
import { globalAudioRetentionReason } from './global-audio-retention';

describe('global audio retention projection', () => {
  const state = { tabId: 'track', libraryId: 2, isPlaying: true, src: 'audio-url' };

  it('keeps the owner available through play and pause until the player releases the source', () => {
    expect(globalAudioRetentionReason(state, 'track', 2)).toBe('playing');
    const paused = { ...state, isPlaying: false };
    expect(globalAudioRetentionReason(paused, 'track', 2)).toBe('busy');
    expect(globalAudioRetentionReason({ ...paused, src: null }, 'track', 2)).toBeNull();
  });

  it('only protects another tab while it has a pending playback request', () => {
    expect(globalAudioRetentionReason(state, 'other', 2, true)).toBe('busy');
    expect(globalAudioRetentionReason(state, 'other', 2)).toBeNull();
    expect(globalAudioRetentionReason(state, 'track', 3)).toBeNull();
  });
});
