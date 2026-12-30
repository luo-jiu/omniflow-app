import { afterEach, expect, it, vi } from 'vitest';
import { loadActivitySummary } from '@/features/personal-activity/services/activity-cache';
import { subscribeActivity } from '@/features/personal-activity/services/changes';
import { loadMediaResume, validMediaPosition, waitForMediaDuration } from './media-resume';

vi.mock('@/features/personal-activity/services/activity-cache', () => ({ loadActivitySummary: vi.fn() }));
vi.mock('@/features/personal-activity/services/changes', () => ({ subscribeActivity: vi.fn() }));
const source = { kind: 'audio' as const, libraryId: 1, workId: 10, itemId: 12 };
const anchor = { kind: source.kind, seconds: 90 };
const summary = { workId: 10, itemId: 12, anchor, version: 'v', clearVersion: 0 };
afterEach(() => { vi.useRealTimers(); });

it('reads a work by card and a track by parent plus real file, ignoring mismatched projections', async () => {
  vi.mocked(loadActivitySummary).mockResolvedValueOnce(summary);
  expect(await loadMediaResume(source, 'work')).toEqual(anchor);
  expect(loadActivitySummary).toHaveBeenLastCalledWith(1, 10, undefined, true);
  vi.mocked(loadActivitySummary).mockResolvedValueOnce({ ...summary, workId: 12 });
  expect(await loadMediaResume(source, 'item')).toEqual(anchor);
  expect(loadActivitySummary).toHaveBeenLastCalledWith(1, 12, 10, true);
  vi.mocked(loadActivitySummary).mockResolvedValueOnce(summary);
  expect(await loadMediaResume(source, 'item')).toBeUndefined();
  vi.mocked(loadActivitySummary).mockResolvedValueOnce({ ...summary, itemId: 14 });
  expect(await loadMediaResume(source, 'work')).toBeUndefined();
  vi.mocked(loadActivitySummary).mockResolvedValueOnce(summary);
  expect(await loadMediaResume({ ...source, kind: 'video' }, 'work')).toBeUndefined();
});

it.each(['clear', 'complete'] as const)('withdraws an automatic seek on %s while waiting for metadata', async action => {
  const stop = vi.fn();
  vi.mocked(subscribeActivity).mockReturnValueOnce(stop);
  vi.mocked(loadActivitySummary).mockResolvedValueOnce({ ...summary, workId: 12 });
  const pending = new AbortController();
  const position = await loadMediaResume(source, 'item', pending);
  const change = vi.mocked(subscribeActivity).mock.lastCall![1];
  change({ type: 'control', workId: 111, action });
  change({ type: 'control', workId: 10, action: 'pause' });
  expect(validMediaPosition(position!, 100)).toBe(true);
  change({ type: 'control', workId: 10, action });
  expect(validMediaPosition(position!, 100)).toBe(false);
  expect(validMediaPosition(anchor, 100)).toBe(true);
  expect(stop).toHaveBeenCalledOnce();
});

it('drops a delayed query after the library is cleared', async () => {
  const stop = vi.fn();
  vi.mocked(subscribeActivity).mockReturnValueOnce(stop);
  vi.mocked(loadActivitySummary).mockResolvedValueOnce(summary);
  const result = loadMediaResume(source, 'work', new AbortController());
  vi.mocked(subscribeActivity).mock.lastCall![1]({ type: 'control', action: 'clear' });
  expect(await result).toBeUndefined();
  expect(stop).toHaveBeenCalledOnce();
});

it('allows playback to proceed when a personal summary never arrives', async () => {
  vi.useFakeTimers();
  vi.mocked(loadActivitySummary).mockRejectedValueOnce(new Error('offline'));
  await expect(loadMediaResume(source, 'work')).resolves.toBeUndefined();
  vi.mocked(loadActivitySummary).mockReturnValueOnce(new Promise(() => {}));
  const pending = loadMediaResume(source, 'work');
  await vi.advanceTimersByTimeAsync(1200);
  await expect(pending).resolves.toBeUndefined();
});

it('validates the entire interval at fractional precision and refuses a point at the end', () => {
  expect(validMediaPosition({ seconds: 0 }, 0.2)).toBe(true);
  expect(validMediaPosition({ seconds: 0.125, endSeconds: 0.2 }, 0.2)).toBe(true);
  expect(validMediaPosition({ seconds: 0.2 }, 0.2)).toBe(false);
  expect(validMediaPosition({ seconds: 0.125, endSeconds: 0.201 }, 0.2)).toBe(false);
  expect(validMediaPosition({ seconds: 0.125, endSeconds: 0.125 }, 0.2)).toBe(false);
  expect(validMediaPosition({ seconds: NaN }, 0.2)).toBe(false);
});

it('waits for the source duration and discards late metadata after cancellation', async () => {
  const media = Object.assign(new EventTarget(), { duration: NaN });
  const controller = new AbortController();
  const pending = waitForMediaDuration(media as HTMLMediaElement, controller.signal);
  controller.abort();
  const current = waitForMediaDuration(media as HTMLMediaElement, new AbortController().signal);
  media.duration = 100.5;
  media.dispatchEvent(new Event('loadedmetadata'));
  await expect(pending).resolves.toBe(0);
  await expect(current).resolves.toBe(100.5);
});
