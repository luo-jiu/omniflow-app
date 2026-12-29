import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MediaActivityRecorder, queueMediaSession, type MediaActivitySource } from './media-activity';
import { subscribeActivity } from '@/features/personal-activity/services/changes';
import { getPreparedVersion, prepareActivity, reportActivity } from '@/features/personal-activity/services/progress';

vi.mock('@/features/personal-activity/services/activity.api', () => ({ activityScope: (id: number) => 'scope-' + id }));
vi.mock('@/features/personal-activity/services/changes', () => ({
  checkRecordingResume: vi.fn(), subscribeActivity: vi.fn(() => () => {}),
}));
vi.mock('@/features/personal-activity/services/progress', () => ({
  getPreparedVersion: vi.fn(() => 'v1'), prepareActivity: vi.fn(), reportActivity: vi.fn(async () => undefined),
}));

const source: MediaActivitySource = { libraryId: 8, workId: 78, itemId: 80, kind: 'audio', index: 2, totalItems: 8 };
const recorder = new MediaActivityRecorder();
const player = Object.assign(new EventTarget(), {
  paused: true, currentTime: 0, playbackRate: 1, seeking: false, ended: false, duration: 60,
});
function emit(name: string, seconds: number, elapsed = 0) {
  if (name === 'playing') player.paused = false;
  if (name === 'pause') player.paused = true;
  if (name === 'ended') player.ended = true;
  player.seeking = name === 'seeking';
  vi.advanceTimersByTime(elapsed * 1000);
  player.currentTime = seconds;
  player.dispatchEvent(new Event(name));
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  vi.clearAllMocks();
  Object.assign(player, { paused: true, currentTime: 0, seeking: false, ended: false, duration: 60 });
  recorder.bind(player as unknown as HTMLMediaElement, source);
});
afterEach(() => { recorder.release(); vi.useRealTimers(); });

it('requires a playing clock and excludes preloads, buffering, hidden seeks and skips', () => {
  emit('timeupdate', 12, 12);
  emit('seeking', 55);
  emit('pause', 55);
  expect(prepareActivity).not.toHaveBeenCalled();
  emit('playing', 0);
  emit('timeupdate', 12, 12);
  emit('waiting', 12);
  emit('timeupdate', 17, 10);
  emit('seeking', 40);
  emit('playing', 40);
  emit('timeupdate', 59);
  emit('pause', 59);
  expect(reportActivity).toHaveBeenCalledOnce();
  expect(reportActivity).toHaveBeenCalledWith(expect.objectContaining({
    workId: 78, itemId: 80, totalItems: 8, coverage: [[0, 12]], anchor: { kind: 'audio', index: 2, seconds: 12 },
  }));
});

it('retains identity through checkpoints, pause, loop, source refresh and native handoff', () => {
  emit('playing', 0);
  emit('timeupdate', 15, 15);
  emit('pause', 16, 1);
  emit('seeking', 0);
  emit('playing', 0);
  recorder.bind(player as unknown as HTMLMediaElement, { ...source, index: 5 });
  emit('timeupdate', 4, 4);
  recorder.setExternal(true);
  emit('timeupdate', 9, 5);
  emit('pause', 9);
  const clock = { currentTime: 4, duration: 60, volume: 1, muted: false, ended: false, isPlaying: true, audioClockActive: true };
  recorder.acceptExternal(clock);
  vi.advanceTimersByTime(2000);
  recorder.acceptExternal({ ...clock, currentTime: 6 });
  recorder.acceptExternal({ ...clock, currentTime: 58, audioClockActive: false });
  recorder.acceptExternal({ ...clock, currentTime: 58 });
  vi.advanceTimersByTime(2000);
  recorder.acceptExternal({ ...clock, currentTime: 60, isPlaying: false, ended: true });
  recorder.setExternal(false);
  recorder.release();
  const events = vi.mocked(reportActivity).mock.calls.map(([progress]) => progress);
  expect(prepareActivity).toHaveBeenCalledOnce();
  expect(new Set(events.map(item => item.sessionId)).size).toBe(1);
  expect(events.map(item => item.coverage)).toEqual([[[0, 15]], [[15, 16]], [[0, 4]], [[4, 6], [58, 60]]]);
  expect(events[3]).toMatchObject({ ended: true, duration: 60, anchor: { index: 5, seconds: 60 } });
});

it.each([0.2, 15])('reports the actual natural end once at %s seconds', seconds => {
  player.duration = seconds;
  emit('playing', 0);
  emit('ended', seconds, seconds);
  emit('pause', seconds);
  recorder.release();
  expect(reportActivity).toHaveBeenCalledOnce();
  expect(reportActivity).toHaveBeenCalledWith(expect.objectContaining({ duration: seconds, ended: true, coverage: [[0, seconds]] }));
});

it('does not report a natural end after a seek straight to the last frame', () => {
  emit('playing', 0);
  emit('timeupdate', 55, 55);
  emit('seeking', 60);
  emit('ended', 60);
  expect(reportActivity).toHaveBeenCalledOnce();
  expect(reportActivity).toHaveBeenCalledWith(expect.objectContaining({ ended: false, coverage: [[0, 55]] }));
});

it('flushes the old item when changing tracks and detaches on release', () => {
  emit('playing', 0);
  emit('timeupdate', 12, 12);
  recorder.bind(player as unknown as HTMLMediaElement, { ...source, itemId: 89 });
  emit('playing', 0);
  emit('pause', 7, 7);
  recorder.release();
  emit('playing', 0);
  emit('pause', 9, 9);
  const events = vi.mocked(reportActivity).mock.calls.map(([progress]) => progress);
  expect(events.map(item => item.itemId)).toEqual([80, 89]);
  expect(events[0].sessionId).not.toBe(events[1].sessionId);
});

it('discards unsent audio across per-work clears and library recording pauses', async () => {
  const listener = vi.mocked(subscribeActivity).mock.calls[0][1];
  emit('playing', 0);
  emit('timeupdate', 4, 4);
  listener({ type: 'control', workId: 79, action: 'clear' });
  emit('pause', 5, 1);
  emit('playing', 5);
  emit('timeupdate', 7, 2);
  listener({ type: 'control', workId: 78, action: 'clear' });
  await Promise.resolve();
  emit('pause', 11, 4);
  emit('playing', 11);
  emit('timeupdate', 13, 2);
  listener({ type: 'control', action: 'pause' });
  await Promise.resolve();
  emit('playing', 13);
  emit('timeupdate', 34, 21);
  listener({ type: 'control', action: 'resume' });
  await Promise.resolve();
  emit('pause', 39, 5);
  const events = vi.mocked(reportActivity).mock.calls.map(([progress]) => progress);
  expect(events.map(event => event.coverage)).toEqual([[[0, 5]], [[7, 11]], [[34, 39]]]);
  expect(new Set(events.map(event => event.sessionId)).size).toBe(3);
});

it('records a playing source adopted after a window transfer only from its live clock', () => {
  recorder.release();
  emit('playing', 20);
  recorder.bind(player as unknown as HTMLMediaElement, source, null, true);
  emit('pause', 24, 4);
  expect(reportActivity).toHaveBeenCalledWith(expect.objectContaining({ itemId: 80, coverage: [[20, 24]] }));
});

it('transfers only a verified session to the matching paused tab and samples no time in transit', () => {
  emit('playing', 0);
  emit('pause', 12, 12);
  vi.mocked(getPreparedVersion).mockReturnValueOnce(undefined);
  expect(recorder.captureForTransfer()).toBeUndefined();
  const session = recorder.captureForTransfer()!;
  recorder.release();
  queueMediaSession('node:78', session);
  recorder.bind(player as unknown as HTMLMediaElement, source, 'node:78');
  emit('timeupdate', 36, 24);
  expect(prepareActivity).toHaveBeenCalledOnce();
  emit('playing', 36);
  emit('pause', 39, 3);
  expect(prepareActivity).toHaveBeenLastCalledWith({ libraryId: 8, workId: 78, itemId: 80 }, session.sessionId, 'v1');
  const events = vi.mocked(reportActivity).mock.calls.map(([event]) => event);
  expect(new Set(events.map(event => event.sessionId)).size).toBe(1);
  expect(events.map(event => event.coverage)).toEqual([[[0, 12]], [[36, 39]]]);
});

it('does not give an unrelated file or a cleared recording the previous window’s session', async () => {
  emit('playing', 0);
  emit('pause', 8, 8);
  const session = recorder.captureForTransfer()!;
  recorder.release();
  queueMediaSession('node:78', session);
  recorder.bind(player as unknown as HTMLMediaElement, { ...source, itemId: 83 }, 'node:78');
  emit('playing', 0);
  emit('pause', 9, 9);
  recorder.release();
  queueMediaSession('node:78', session);
  recorder.bind(player as unknown as HTMLMediaElement, source, 'node:78');
  vi.mocked(subscribeActivity).mock.lastCall![1]({ action: 'clear', type: 'control', workId: 78 });
  await Promise.resolve();
  emit('playing', 8);
  emit('pause', 12, 4);
  const events = vi.mocked(reportActivity).mock.calls.map(([event]) => event);
  expect(new Set(events.map(event => event.sessionId)).size).toBe(3);
  expect(events[2].coverage).toEqual([[8, 12]]);
});
