import { describe, expect, it } from 'vitest';
import { parseVideoViewerSessionSnapshot } from './video-viewer-session';

const validSnapshot = {
  currentTime: 120,
  duration: 900,
  updatedAt: '2026-08-04T00:00:00.000Z',
  playbackRate: 1.25,
  subtitleEnabled: false,
  subtitleSourceId: 'library:12',
  subtitleFontSize: 48,
  subtitleBottomOffset: 80,
};

describe('Video viewer session snapshot', () => {
  it('parses playback projection and non-media UI preferences', () => {
    expect(parseVideoViewerSessionSnapshot(validSnapshot)).toEqual(validSnapshot);
  });

  it('keeps a zero bottom offset when restoring the video tab', () => {
    expect(parseVideoViewerSessionSnapshot({ ...validSnapshot, subtitleBottomOffset: 0 })?.subtitleBottomOffset).toBe(0);
  });

  it('rejects incomplete or non-finite payloads', () => {
    expect(parseVideoViewerSessionSnapshot({ currentTime: 3 })).toBeNull();
    expect(parseVideoViewerSessionSnapshot({ ...validSnapshot, playbackRate: Number.NaN })).toBeNull();
  });

  it('does not return media URLs, cues, menus or DOM state', () => {
    expect(parseVideoViewerSessionSnapshot({
      ...validSnapshot,
      url: 'signed-video-url',
      subtitleCues: [{ text: 'temporary' }],
      consoleOpen: true, // Older snapshots carried the removed sidebar state.
      isRatePanelOpen: true,
    })).toEqual(validSnapshot);
  });
});
