import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/service/request/api-error';
import type { ActivityMark, ActivityProgress } from '../types';
import { controlActivity, loadActivitySummary, observeActivity } from './activity-store';
import { getPreparedVersion, prepareActivity, prepareReadingActivity, reportActivity } from './progress';
import { createActivityMark, deleteActivityMark, queryActivityMarks, updateActivityMark } from './marks';
import { consumeActivityJump, moveActivityJump, peekActivityJump, requestActivityJump } from './jump';

const request = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ owner: 0 }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => String(session.owner), getUserInfo: () => ({ id: session.owner }) } }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));

const mark: ActivityMark = {
  id: 1, revision: 1, itemId: 11, workId: 10, version: 'v11', anchor: { kind: 'audio', seconds: 0 },
};
const progress: ActivityProgress = {
  libraryId: 71, workId: 10, itemId: 11, sessionId: 'play', coverage: [[0, 12]],
  anchor: { kind: 'audio', seconds: 12 },
};
function page(ids: number[], generation = 2, enabled = true) {
  return { data: { enabled, generation, summaries: ids.map(workId => ({ workId, version: 'v' + workId, clearVersion: workId })) } };
}
const payloads = (op: string) => request.mock.calls.filter(([url]) => url === '/v1/activity/' + op).map(([, opts]) => JSON.parse(opts.body));
beforeEach(() => {
  session.owner++;
  vi.stubGlobal('localStorage', {});
  vi.stubGlobal('window', new EventTarget());
  request.mockImplementation(async (path, { body }) => {
    const req = JSON.parse(body);
    switch (path) {
      case '/v1/activity/query': return page(req.workIds);
      case '/v1/activity/event': return { data: { summary: { workId: req.workId } } };
      case '/v1/activity/control': return { data: { enabled: req.action !== 'pause', generation: 3 } };
      case '/v1/activity/mark': return { data: req.action === 'delete' ? {} : { mark: { ...mark, revision: (req.revision ?? 0) + 1 } } };
      default: throw new Error('Unexpected operation');
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  request.mockReset();
  vi.unstubAllGlobals();
});

it('coalesces 1,000 IDs into bounded pages, reuses pending calls and isolates work, account and library', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => loadActivitySummary(71, i + 1));
  const [first, again, track] = await Promise.all([rows[0], loadActivitySummary(71, 1), loadActivitySummary(71, 1, 44)]);
  expect(first).toEqual(again);
  expect(track?.workId).toBe(1);
  expect((await Promise.all(rows)).at(-1)?.workId).toBe(1000);
  expect(payloads('query')).toHaveLength(11);
  expect(payloads('query').at(-1)).toEqual({ libraryId: 71, workIds: [1], parentWorkId: 44 });
  await loadActivitySummary(72, 1);
  session.owner++;
  await loadActivitySummary(71, 1);
  expect(payloads('query')).toHaveLength(13);
});

it('checks a reopened work once, reuses its in-flight read and leaves other cards cached', async () => {
  await Promise.all([loadActivitySummary(71, 1), loadActivitySummary(71, 2)]);
  const reopen = () => loadActivitySummary(71, 1, undefined, true);
  request.mockResolvedValueOnce(page([1], 8));
  const [a, b] = await Promise.all([reopen(), reopen()]);
  expect([a?.generation, b?.generation]).toEqual([8, 8]);
  expect((await loadActivitySummary(71, 2))?.generation).toBe(2);
  expect(payloads('query').map(q => q.workIds)).toEqual([[1, 2], [1]]);
});

it('waits for the last checkpoint before reopening a chapter through its collection', async () => {
  const target = { ...progress, coverage: undefined, dwellMs: 2000,
    anchor: { kind: 'comic' as const, page: 3, offsetRatio: 0.4 }, sessionId: 'last-page' };
  await prepareReadingActivity(target, target.sessionId);
  let finish!: () => void;
  request.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: { summary: { workId: 10 }, parentWorkIds: [90] } });
  }));
  const write = reportActivity(target);
  const reopened = loadActivitySummary(71, 90, undefined, true);
  await vi.waitFor(() => expect(payloads('event')).toHaveLength(1));
  expect(payloads('query')).toHaveLength(1);
  expect(payloads('event')[0].anchor).toEqual(target.anchor);
  request.mockResolvedValueOnce(page([90], 9));
  finish();
  await write;
  expect((await reopened)?.generation).toBe(9);
});

it('falls back once to the same comic page on older servers without changing the evidence', async () => {
  const checkpoint: ActivityProgress = {
    libraryId: 71, workId: 10, itemId: 11, sessionId: 'old-server', navigated: true, dwellMs: 300,
    anchor: { kind: 'comic', page: 3, totalPages: 8, offsetRatio: 0.6 },
  };
  await prepareReadingActivity(checkpoint, checkpoint.sessionId);
  request.mockRejectedValueOnce(new ApiResponseError('unsupported', 400));
  await reportActivity(checkpoint);
  const events = payloads('event');
  expect(events).toHaveLength(2);
  expect(events[0].anchor.offsetRatio).toBe(0.6);
  expect(events[1]).toEqual({ ...events[0], anchor: { kind: 'comic', page: 3, totalPages: 8 } });
  expect(checkpoint.anchor.offsetRatio).toBe(0.6);
  request.mockRejectedValueOnce(new ApiResponseError('unsupported', 400))
    .mockRejectedValueOnce(new ApiResponseError('invalid', 400));
  await expect(reportActivity(checkpoint)).rejects.toMatchObject({ status: 400 });
  expect(payloads('event')).toHaveLength(4);
});

it('does not block reopening forever on an unresponsive checkpoint', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await prepareReadingActivity(progress, 'slow');
  let finish!: () => void;
  request.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: { summary: { workId: 10 } } });
  }));
  const write = reportActivity({ ...progress, sessionId: 'slow' });
  const reopened = loadActivitySummary(71, 11, 10, true);
  await vi.advanceTimersByTimeAsync(500);
  expect((await reopened)?.workId).toBe(11);
  finish();
  await write;
});

it('ignores stale or misdirected responses and lets the next visible page recover', async () => {
  let resolve!: (data: unknown) => void;
  request.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const pending = loadActivitySummary(71, 1);
  await Promise.resolve();
  await controlActivity(71, 'clear', 1);
  resolve(page([1]));
  expect(await pending).toBeUndefined();
  request.mockResolvedValueOnce(page([5]));
  expect(await loadActivitySummary(71, 1)).toBeUndefined();
  expect((await loadActivitySummary(71, 1))?.workId).toBe(1);
  const apply = vi.fn();
  const stop = observeActivity(71, [2], undefined, apply);
  stop();
  await loadActivitySummary(71, 2);
  expect(apply).not.toHaveBeenCalled();
});

it('allows a fresh reading interval after a missing baseline, but never revives a cleared session', async () => {
  const id = 'reading';
  request.mockRejectedValueOnce(new Error('offline'));
  await expect(Promise.all([prepareReadingActivity(progress, id), prepareReadingActivity(progress, id)]))
    .resolves.toEqual(['retry', 'retry']);
  expect(getPreparedVersion(progress, id)).toBeUndefined();
  await expect(prepareReadingActivity(progress, id)).resolves.toBe('ready');
  expect(getPreparedVersion(progress, id)).toBe('v11');
  await controlActivity(71, 'clear', 10);
  await expect(prepareReadingActivity(progress, id)).resolves.toBe('blocked');
  expect(payloads('event')).toHaveLength(0);
});

it('freezes source version, generation, event ID and time for offline retries across a clear', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const checkpoint = { ...progress, sessionId: 'retry' };
  prepareActivity(checkpoint, checkpoint.sessionId);
  await loadActivitySummary(71, checkpoint.itemId);
  request.mockRejectedValueOnce(new Error('offline'));
  await reportActivity(checkpoint);
  await controlActivity(71, 'clear', 10);
  request.mockRejectedValueOnce(new ApiResponseError('stale', 409));
  await vi.advanceTimersByTimeAsync(60_000);
  const events = payloads('event');
  expect(events).toHaveLength(2);
  expect(events[0]).toEqual(events[1]);
  expect(events[0]).toMatchObject({ generation: 2, clearVersion: 10, version: 'v11', eventId: expect.any(String) });
});

it('blocks paused recording and still supports creating, editing and deleting a mark with its original revision', async () => {
  request.mockResolvedValueOnce(page([10, 11], 2, false));
  await reportActivity({ ...progress, sessionId: 'paused' });
  expect(payloads('event')).toHaveLength(0);
  const saved = await createActivityMark(progress, mark.anchor, 'v11');
  const next = await updateActivityMark(71, saved, { anchor: { ...saved.anchor, endSeconds: 2.5 }, note: '' });
  await deleteActivityMark(71, next);
  expect(payloads('mark')).toMatchObject([
    { action: 'create', itemId: 11, workId: 10, version: 'v11', anchor: { seconds: 0 } },
    { action: 'update', revision: 1, note: '', anchor: { endSeconds: 2.5 } },
    { action: 'delete', revision: 2, workId: 10 },
  ]);
  for (const [, options] of request.mock.calls) expect(options.privateDiagnosticLabel).toBeTruthy();
  request.mockResolvedValueOnce({ data: { groups: [{ workId: 13, marks: [mark] }], hasMore: false } });
  await expect(queryActivityMarks(71, { workId: 10 })).rejects.toThrow();
});

it('never replays an in-flight query after account change, and a jump cannot consume a newer jump', async () => {
  const pending = loadActivitySummary(71, 11);
  await Promise.resolve();
  session.owner++;
  expect(await pending).toBeUndefined();
  const cancel = requestActivityJump(71, mark);
  const newer = { ...mark, revision: 2 };
  requestActivityJump(71, newer);
  cancel();
  expect(peekActivityJump(72, 10)).toBeUndefined();
  expect(peekActivityJump(71, 10)).toBe(newer);
  expect(peekActivityJump(71, 11)).toBe(newer);
  consumeActivityJump(newer);
  expect(peekActivityJump(71, 10)).toBeUndefined();
  expect(() => requestActivityJump(71, { ...mark, invalid: true })).toThrow();
  expect(payloads('event')).toHaveLength(0);
});

it('rejects late callbacks and only rechecks a remote generation for future coverage', async () => {
  const old = { ...progress, sessionId: 'cleared' };
  prepareActivity(old, old.sessionId);
  await loadActivitySummary(71, 10);
  await controlActivity(71, 'clear', 10);
  await reportActivity(old);
  expect(payloads('event')).toHaveLength(0);
  const next = { ...progress, sessionId: 'new' };
  prepareActivity(next, next.sessionId);
  await loadActivitySummary(71, 10);
  request.mockRejectedValueOnce(new ApiResponseError('generation', 409)).mockResolvedValueOnce(page([10, 11], 7));
  await expect(reportActivity(next)).rejects.toMatchObject({ status: 409 });
  await reportActivity({ ...next, coverage: [[12, 18]] });
  expect(payloads('event')).toMatchObject([
    { coverage: [[0, 12]], generation: 2 },
    { coverage: [[12, 18]], generation: 7 },
  ]);
});

it('keeps the original file identity on a conflict instead of copying a position to its replacement', async () => {
  const playing = { ...progress, sessionId: 'replaced' };
  prepareActivity(playing, playing.sessionId);
  await loadActivitySummary(71, 10);
  const replaced = page([10, 11]);
  replaced.data.summaries[1].version = 'new-file';
  request.mockRejectedValueOnce(new ApiResponseError('replacement', 409)).mockResolvedValueOnce(replaced);
  await expect(reportActivity(playing)).rejects.toMatchObject({ status: 409 });
  await reportActivity(playing);
  await reportActivity(playing);
  expect(payloads('event')).toHaveLength(1);
});

it('rejects a preview or a receipt for another item without notifying marks subscribers', async () => {
  const { subscribeActivityMarks } = await import('./marks');
  const listener = vi.fn();
  const stop = subscribeActivityMarks(71, listener);
  request.mockResolvedValueOnce({ data: { mark: { ...mark, itemId: 12 } } });
  await expect(createActivityMark(progress, mark.anchor, 'v11')).rejects.toThrow();
  request.mockResolvedValueOnce({ data: { mark: { ...mark, revision: undefined } } });
  await expect(updateActivityMark(71, mark, { note: 'draft' })).rejects.toThrow();
  for (const data of [null, [], { dryRun: true, result: {} }, { mark }]) {
    request.mockResolvedValueOnce({ data });
    await expect(deleteActivityMark(71, mark)).rejects.toThrow();
  }
  expect(listener).not.toHaveBeenCalled();
  stop();
});

it('refreshes the parent comic in another window and accepts committed writes if the channel closes', async () => {
  let receive!: (event: { data: object }) => void;
  class Channel {
    set onmessage(handler: typeof receive) { receive = handler; }
    postMessage() { throw new Error('closing'); }
    close() {}
  }
  Object.assign(window, { BroadcastChannel: Channel });
  const apply = vi.fn();
  const stop = observeActivity(71, [31, 32], undefined, apply);
  await loadActivitySummary(71, 31);
  receive({ data: { type: 'progress', workId: 31 } });
  await vi.waitFor(() => expect(payloads('query')).toHaveLength(2));
  expect(payloads('query').at(-1)).toMatchObject({ workIds: [31] });
  await expect(createActivityMark(progress, mark.anchor, 'v11')).resolves.toEqual(mark);
  await expect(deleteActivityMark(71, mark)).resolves.toBeUndefined();
  stop();
});

it('transfers only verified playback sessions and never attaches one to a replacement file', async () => {
  const current = { ...progress, sessionId: 'transferred' };
  prepareActivity(current, current.sessionId, 'v11');
  expect(getPreparedVersion(current, current.sessionId)).toBeUndefined();
  await reportActivity(current);
  expect(getPreparedVersion(current, current.sessionId)).toBe('v11');
  const old = { ...progress, sessionId: 'transferred-old' };
  prepareActivity(old, old.sessionId, 'previous-file');
  await reportActivity(old);
  await reportActivity(old);
  expect(getPreparedVersion(old, old.sessionId)).toBeUndefined();
  expect(payloads('event')).toHaveLength(1);
  await controlActivity(71, 'clear', current.workId);
  expect(getPreparedVersion(current, current.sessionId)).toBeUndefined();
});

it('keeps each pending seek with its intended split tab, including an explicit in-player episode change', () => {
  const b = { ...mark, itemId: 12, anchor: { kind: 'video' as const, seconds: 3.5 } };
  const a = { ...mark, anchor: { kind: 'video' as const, seconds: 2 } };
  const cancelB = requestActivityJump(71, b, 'node:12');
  expect(peekActivityJump(71, 10, 'node:11')).toBeUndefined();
  expect(peekActivityJump(71, 12)).toBeUndefined();
  requestActivityJump(71, a, 'node:11');
  expect(peekActivityJump(71, 10, 'node:11')).toBe(a);
  expect(peekActivityJump(71, 12, 'node:12')).toBe(b);
  consumeActivityJump(a);
  expect(peekActivityJump(71, 10, 'node:12')).toBe(b);
  moveActivityJump(b, 'node:13');
  expect(peekActivityJump(71, 12, 'node:12')).toBeUndefined();
  expect(peekActivityJump(71, 12, 'node:13')).toBe(b);
  cancelB();
  expect(peekActivityJump(71, 12, 'node:13')).toBeUndefined();
});

it('refreshes all projected archive cards together after a nested event or correction without clearing ancestors', async () => {
  const parents = { parentWorkId: 21, parentWorkIds: [21, 31, 21] };
  const apply = vi.fn();
  const stop = observeActivity(71, [21, 31, 41], undefined, apply);
  const event = { ...progress, sessionId: 'nested' };
  try {
    prepareActivity(event, event.sessionId);
    await loadActivitySummary(71, 11);
    request.mockResolvedValueOnce({ data: { summary: { workId: event.workId }, ...parents } });
    await reportActivity(event);
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    expect(payloads('query').at(-1)?.workIds).toEqual([21, 31]);
    request.mockResolvedValueOnce({ data: { ...parents, generation: 2, enabled: true } });
    await controlActivity(71, 'clear', 10);
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(3));
    expect(payloads('query').at(-1)?.workIds).toEqual([21, 31]);
    expect(payloads('control')).toEqual([{ libraryId: 71, action: 'clear', workId: 10 }]);
  } finally { stop(); }
});

it('rechecks the visible page after the last cross-window subscription was closed', async () => {
  Object.assign(window, { BroadcastChannel: class { close() {} } });
  const stop = observeActivity(71, [101, 102], undefined, vi.fn());
  await loadActivitySummary(71, 101);
  stop();
  await Promise.resolve();
  const apply = vi.fn();
  request.mockResolvedValueOnce(page([101, 102], 5));
  const close = observeActivity(71, [101, 102], undefined, apply);
  try {
    await vi.waitFor(() => expect(apply).toHaveBeenCalledOnce());
    expect(apply.mock.calls[0][0].get(102).generation).toBe(5);
    expect(payloads('query').map(q => q.workIds)).toEqual([[101, 102], [101, 102]]);
  } finally { close(); }
});
