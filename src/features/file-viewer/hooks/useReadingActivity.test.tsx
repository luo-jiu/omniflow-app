import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import type { ActivityMark, ActivitySummary, ActivityTarget } from '@/features/personal-activity';
import { ApiResponseError } from '@/service/request/api-error';
import { ReaderWakeContext } from '../session/reader-wake';
import type { ActivityChange } from '@/features/personal-activity/services/changes';
import { inReadingViewport, useReadingActivity } from './useReadingActivity';

const api = vi.hoisted(() => ({
  load: vi.fn<() => Promise<ActivitySummary | undefined>>(), report: vi.fn(async () => {}),
  prepare: vi.fn<(target: ActivityTarget, id: string) => Promise<'ready' | 'retry' | 'blocked'>>(),
  consume: vi.fn(), warn: vi.fn(), jump: undefined as ActivityMark | undefined,
  listeners: new Set<() => void>(),
  change: undefined as ((change: ActivityChange) => void) | undefined,
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { warning: api.warn } }));
vi.mock('@/features/personal-activity', async () => {
  const { useSyncExternalStore } = await import('react');
  function subscribe(fn: () => void) {
    api.listeners.add(fn);
    return () => { api.listeners.delete(fn); };
  }
  return {
    useActivityJump: () => useSyncExternalStore(subscribe, () => api.jump),
    consumeActivityJump: api.consume,
    loadActivitySummary: api.load, prepareReadingActivity: api.prepare, reportActivity: api.report,
  };
});
vi.mock('@/features/personal-activity/services/changes', () => ({
  subscribeActivity: (_: number, fn: typeof api.change) => { api.change = fn; return () => { api.change = undefined; }; },
}));

const host = new EventTarget();
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => true, defaultView: host });
const stage = Object.assign(new EventTarget(), {
  clientWidth: 400, clientHeight: 500, isConnected: true, ownerDocument: doc,
  scrollTop: 0, scrollHeight: 2000, offsetWidth: 410, clientLeft: 0,
  getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 500, right: 400 }),
}) as unknown as HTMLElement;
const locate = vi.fn<() => 'located' | 'invalid'>(() => 'located');
const restartComic = vi.fn();
const initial = { workId: 101, version: 'v1', clearVersion: 0 };
const mark = {
  id: 3, itemId: 31, workId: 101, revision: 1, version: 'v1',
  anchor: { kind: 'comic', page: 5, totalPages: 18 },
} satisfies ActivityMark;
let page: number, generation: number, active: boolean, ready: boolean, manualOnly: boolean, restored: 'warm' | 'none';
let keepDwellOnSamePage: boolean;
let comic: boolean;
let waking: boolean;
let navigateComic: ReturnType<typeof useReadingActivity>['navigateComic'];
let resolveComicScroll: ReturnType<typeof useReadingActivity>['resolveComicScroll'];
let renderer: TestRenderer.ReactTestRenderer | undefined;
const wait = async () => restored;
function Reader() {
  ({ navigateComic, resolveComicScroll } = useReadingActivity({
    libraryId: 5, accountScope: 'test', workId: 101, itemId: page + 20, active, ready,
    pageKey: page, generation, manualOnly, keepDwellOnSamePage, viewport: () => stage,
    read: () => ({ kind: 'comic', page, totalPages: 18 }), locate, waitForInitialRestore: wait,
    restartComic: comic ? restartComic : undefined,
  }));
  return null;
}
async function render(concurrent = false) {
  const options = { unstable_isConcurrent: concurrent, createNodeMock: () => null };
  const element = <ViewerInputContext.Provider value={{ window: host as Window, focused: true, windowId: 'test' }}>
    <ReaderWakeContext.Provider value={waking}><Reader /></ReaderWakeContext.Provider>
  </ViewerInputContext.Provider>;
  await act(async () => {
    if (renderer) renderer.update(element);
    else renderer = TestRenderer.create(element, options);
  });
}
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const emit = (target: EventTarget, type: string) => act(() => { target.dispatchEvent(new Event(type)); });

beforeEach(() => {
  vi.useFakeTimers();
  active = true;
  ready = true;
  generation = 0;
  stage.scrollTop = 0;
  page = 1;
  restored = 'none';
  manualOnly = false;
  keepDwellOnSamePage = false;
  comic = false;
  waking = false;
  doc.visibilityState = 'visible';
  api.jump = undefined;
  api.consume.mockImplementation(() => {
    api.jump = undefined;
    api.listeners.forEach(listener => listener());
  });
  api.load.mockResolvedValue(initial);
  api.prepare.mockResolvedValue('ready');
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('requires one foreground, painted anchor for the full dwell across rapid turns, scrolls and tab switches', async () => {
  await render();
  advance(1900);
  page = 2;
  await render();
  advance(1900);
  emit(stage, 'scroll');
  advance(1900);
  emit(host, 'blur');
  advance(4000);
  emit(host, 'focus');
  advance(1900);
  active = false;
  await render();
  advance(2500);
  expect(api.report).not.toHaveBeenCalled();
  active = true;
  await render();
  advance(2000);
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({
    workId: 101, itemId: 22, dwellMs: 2000, anchor: { kind: 'comic', page: 2, totalPages: 18 },
  }));
  emit(stage, 'scroll');
  advance(2200);
  expect(api.report).toHaveBeenCalledOnce();
});

it('keeps a tall comic page dwell separate from mark previews, neighboring pages and time spent hidden', async () => {
  keepDwellOnSamePage = true;
  api.jump = mark;
  page = 5;
  await render();
  advance(1500);
  act(() => { stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 10 })); });
  emit(stage, 'scroll');
  await act(async () => { resolveComicScroll(25); });
  advance(250);
  page++;
  await render();
  advance(1500);
  doc.visibilityState = 'hidden';
  emit(doc, 'visibilitychange');
  advance(3000);
  doc.visibilityState = 'visible';
  emit(doc, 'visibilitychange');
  advance(1000);
  emit(stage, 'scroll');
  advance(999);
  expect(api.report).not.toHaveBeenCalled();
  advance(1);
  expect(api.report).toHaveBeenCalledOnce();
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ itemId: 26, dwellMs: 2000 }));
});

it('does not replace a manual mark preview with wheel momentum, zoom or programmatic scrolling', async () => {
  keepDwellOnSamePage = true;
  api.jump = mark;
  await render();
  act(() => { stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 10 })); });
  advance(2000);
  act(() => { stage.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 1, ctrlKey: true })); });
  emit(stage, 'scroll');
  act(() => resolveComicScroll(21));
  advance(3000);
  expect(api.report).not.toHaveBeenCalled();
});

it('starts a new dwell only after recovering a missing source version', async () => {
  api.prepare.mockResolvedValue('retry');
  await render();
  advance(1700);
  api.prepare.mockResolvedValue('ready');
  await act(async () => { vi.advanceTimersByTime(300); });
  advance(1999);
  expect(api.report).not.toHaveBeenCalled();
  advance(1);
  expect(api.report).toHaveBeenCalledOnce();
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ dwellMs: 2000 }));
});

it('records the destination of a deliberate turn once and skips pages passed quickly', async () => {
  await render();
  act(() => { navigateComic(22); });
  page = 2;
  await render();
  advance(299);
  act(() => { navigateComic(23); });
  page = 3;
  await render();
  advance(299);
  expect(api.report).not.toHaveBeenCalled();
  advance(1);
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ itemId: 23, navigated: true, dwellMs: 300 }));
  advance(2000);
  expect(api.report).toHaveBeenCalledOnce();
});

it.each(['clear', 'pause', 'blur', 'inactive'])('cancels a pending comic navigation on %s', async action => {
  await render();
  act(() => { navigateComic(21); });
  advance(299);
  if (action === 'blur') emit(host, 'blur');
  else if (action === 'inactive') { active = false; await render(); }
  else act(() => api.change?.({ type: 'control', action: action === 'clear' ? 'clear' : 'pause' }));
  advance(3000);
  expect(api.report).not.toHaveBeenCalled();
});

it.each([400, 409])('uses only real dwell after an old server rejects navigation and never replays a conflict (%i)', async status => {
  api.report.mockRejectedValueOnce(new ApiResponseError('rejected', status));
  await render();
  act(() => { navigateComic(21); });
  await act(async () => { vi.advanceTimersByTime(300); });
  advance(1699);
  expect(api.report).toHaveBeenCalledOnce();
  advance(1);
  expect(api.report).toHaveBeenCalledTimes(status === 400 ? 2 : 1);
  if (status === 400) {
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ dwellMs: 2000 }));
    expect(api.report).not.toHaveBeenLastCalledWith(expect.objectContaining({ navigated: true }));
  }
});

it('records the same position under a fresh session after replacing content in place', async () => {
  await render();
  advance(2000);
  const first = api.prepare.mock.lastCall![1];
  ready = false;
  await render();
  generation++;
  ready = true;
  await render();
  const second = api.prepare.mock.lastCall![1];
  expect(second).not.toBe(first);
  advance(2000);
  expect(api.report).toHaveBeenCalledTimes(2);
  expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: second }));
});

it('waits for input after waking and does not carry the wake decision into another content generation', async () => {
  waking = true;
  restored = 'warm';
  await render();
  advance(3000);
  expect(api.prepare).not.toHaveBeenCalled();
  expect(api.report).not.toHaveBeenCalled();
  emit(stage, 'wheel');
  await act(async () => { emit(stage, 'scroll'); });
  advance(2000);
  expect(api.report).toHaveBeenCalledOnce();
  generation++;
  api.load.mockResolvedValue({ ...initial, itemId: 22, anchor: { kind: 'comic', page: 2 } });
  await render();
  expect(locate).toHaveBeenCalledWith(22, { kind: 'comic', page: 2 }, false);
});

it('does not publish a retained position after clear or let an in-flight timer recreate it', async () => {
  restored = 'warm';
  api.load.mockResolvedValue({ ...initial, generation: 2 });
  await render();
  advance(3000);
  expect(api.report).not.toHaveBeenCalled();
  emit(stage, 'wheel');
  advance(1900);
  act(() => api.change?.({ type: 'control', action: 'clear' }));
  advance(3000);
  expect(api.report).not.toHaveBeenCalled();
  emit(stage, 'wheel');
  page = 3;
  await render();
  advance(2000);
  expect(api.report).toHaveBeenCalledOnce();
});

it.each(['completed', 'clear', 'removed', 'resume'])('does not rewrite a retained book after %s until an active turn', async scenario => {
  comic = true;
  restored = 'warm';
  const anchor = { kind: 'comic' as const, page: 2, offsetRatio: 0.43 };
  if (scenario === 'clear') api.load.mockResolvedValue({ ...initial, clearVersion: 1 });
  else if (scenario === 'completed') api.load.mockResolvedValue({ ...initial, completed: true });
  else api.load.mockResolvedValue({ ...initial, itemId: 22, anchor });
  if (scenario === 'removed') locate.mockReturnValueOnce('invalid');
  await render();
  expect(api.load).toHaveBeenCalledWith(5, 101, undefined, true);
  expect(restartComic).toHaveBeenCalledTimes(scenario === 'resume' ? 0 : 1);
  advance(3000);
  expect(api.report).not.toHaveBeenCalled();
  act(() => { navigateComic(23); });
  page = 3;
  await render();
  advance(300);
  expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ itemId: 23, navigated: true }));
});

it('gives a mark priority over resume without writing its position until navigation', async () => {
  comic = true;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  ready = false;
  api.jump = mark;
  api.load.mockResolvedValue({ ...initial, itemId: 22, anchor: { kind: 'comic', page: 2 } });
  // A cached resume can be available before the viewer finishes painting a requested mark.
  await render(true);
  ready = true;
  await render();
  expect(locate).toHaveBeenCalledOnce();
  expect(locate).toHaveBeenCalledWith(31, mark.anchor, true);
  expect(api.consume).toHaveBeenCalledWith(mark);
  advance(5000);
  expect(api.report).not.toHaveBeenCalled();
  emit(stage, 'wheel');
  advance(2500);
  expect(api.report).not.toHaveBeenCalled();
  act(() => { navigateComic(26); });
  page = 6;
  await render();
  advance(2000);
  expect(api.report).toHaveBeenCalledOnce();
});

it.each(['scrollbar', 'wheel', 'PageDown'])('requires navigation after a jump, then records one stable position via %s', async input => {
  api.jump = mark;
  await render();
  const press = (clientX: number) => act(() => {
    stage.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, clientX }));
  });
  // Native scroll events also fire during programmatic jumps. An unmoved thumb is not a drag.
  press(398);
  emit(host, 'pointerup');
  stage.scrollTop = 500;
  emit(stage, 'scroll');
  advance(2200);
  expect(api.report).not.toHaveBeenCalled();
  if (input === 'scrollbar') press(398);
  if (input === 'wheel') emit(stage, 'wheel');
  if (input === 'PageDown') act(() => {
    stage.dispatchEvent(Object.assign(new Event('keydown'), { key: 'PageDown' }));
  });
  stage.scrollTop = 600;
  emit(stage, 'scroll');
  advance(1000);
  stage.scrollTop = 950;
  emit(stage, 'scroll');
  emit(host, 'pointerup');
  advance(1900);
  expect(api.report).not.toHaveBeenCalled();
  advance(3000);
  expect(api.report).toHaveBeenCalledOnce();
});

it('protects manual selection from a late initial response and ignores unselected items', async () => {
  let resolve!: (value: ActivitySummary) => void;
  manualOnly = true;
  api.load.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  await render();
  advance(5000);
  expect(api.report).not.toHaveBeenCalled();
  emit(stage, 'wheel');
  await act(async () => resolve({ ...initial, itemId: 73, anchor: { kind: 'comic', page: 15 } }));
  advance(2000);
  expect(locate).not.toHaveBeenCalled();
  expect(api.report).toHaveBeenCalledOnce();
});

it('does not reinterpret a removed source as the item now at its old ordinal', async () => {
  api.jump = mark;
  locate.mockReturnValueOnce('invalid');
  await render();
  expect(api.warn).toHaveBeenCalledOnce();
  expect(api.consume).toHaveBeenCalledWith(mark);
  expect(api.report).not.toHaveBeenCalled();
});

it('excludes offscreen pre-rendering and disconnected pages', () => {
  function page(top: number, isConnected: boolean) {
    return { isConnected, getBoundingClientRect: () => ({ top, bottom: top + 300, left: 0, right: 120 }) } as HTMLElement;
  }
  expect(inReadingViewport(page(10, false), stage)).toBe(false);
  expect(inReadingViewport(page(500, true), stage)).toBe(false);
  expect(inReadingViewport(page(200, true), stage)).toBe(true);
});
