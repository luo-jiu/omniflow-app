import { describe, expect, it } from 'vitest';
import { matchesBrowserHistoryShortcut } from './browser-history-shortcut';

describe('browser history accelerator', () => {
  it('uses the platform shortcut and leaves application hiding and normal typing intact', () => {
    expect(matchesBrowserHistoryShortcut(true, 'Y', { meta: true })).toBe(true);
    expect(matchesBrowserHistoryShortcut(false, 'h', { control: true })).toBe(true);
    expect(matchesBrowserHistoryShortcut(true, 'h', { meta: true })).toBe(false);
    expect(matchesBrowserHistoryShortcut(true, 'h', { control: true })).toBe(false);
    expect(matchesBrowserHistoryShortcut(false, 'h', {})).toBe(false);
  });
  it.each(['shift', 'alt', 'control', 'isComposing', 'isAutoRepeat'])('ignores a Command-Y with %s', modifier => {
    expect(matchesBrowserHistoryShortcut(true, 'y', { meta: true, [modifier]: true })).toBe(false);
  });
});
