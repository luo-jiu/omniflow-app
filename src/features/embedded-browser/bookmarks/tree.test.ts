import { describe, expect, it } from 'vitest';
import { resolveVisibleBookmarkCount } from './tree';

describe('single-row bookmark overflow', () => {
  it('shows all items at the exact fit even when the last bookmark is narrower than More', () => {
    expect(resolveVisibleBookmarkCount([80, 10], 94)).toBe(2);
    expect(resolveVisibleBookmarkCount([80, 10], 93)).toBe(0);
    expect(resolveVisibleBookmarkCount([80], 80)).toBe(1);
    expect(resolveVisibleBookmarkCount([], 240)).toBe(0);
  });

  it('leaves room for More and the gap and recovers the longest prefix when resized', () => {
    const widths = [40, 35, 52];
    const viewportWidths = [135, 134, 109, 108, 70, 69, 26, 0, 70, 109, 135, 200];
    expect(viewportWidths.map(width => resolveVisibleBookmarkCount(widths, width)))
      .toEqual([3, 2, 2, 1, 1, 0, 0, 0, 1, 2, 3, 3]);
  });

  it('reserves More when the measured prefix fits but there are further bookmarks', () => {
    const prefix = [40, 35];
    expect(resolveVisibleBookmarkCount(prefix, 79)).toBe(2);
    expect(resolveVisibleBookmarkCount(prefix, 79, 3)).toBe(1);
    expect(resolveVisibleBookmarkCount(prefix, 109, 3)).toBe(2);
    expect(resolveVisibleBookmarkCount([], 109, 10_000)).toBe(0);
  });
});
