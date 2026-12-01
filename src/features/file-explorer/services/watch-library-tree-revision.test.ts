import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchLibraryTreeRevision } from './watch-library-tree-revision';
import type { LibraryTreeRevision } from './file.api';

let documentState: EventTarget & { hidden: boolean };
let stop: (() => void) | undefined;
const versions = { treeRevision: '1', labelRevision: '1' };
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  documentState = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', documentState);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
});

afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('reconciles the initial snapshot, checks visible windows and only reloads changed domains', async () => {
  const readRevision = vi.fn().mockResolvedValue(versions);
  const refreshTree = vi.fn().mockResolvedValue(true);
  const refreshLabels = vi.fn().mockResolvedValue(undefined);
  stop = watchLibraryTreeRevision({ readRevision, refreshTree, refreshLabels });
  await flush();
  await vi.advanceTimersByTimeAsync(5000);
  expect(readRevision).toHaveBeenCalledTimes(2);
  expect(refreshTree).toHaveBeenCalledTimes(1);
  expect(refreshLabels).toHaveBeenCalledTimes(1);

  readRevision.mockResolvedValue({ treeRevision: '2', labelRevision: '1' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(refreshTree).toHaveBeenCalledTimes(2);
  expect(refreshLabels).toHaveBeenCalledTimes(1);
  documentState.hidden = true;
  documentState.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(20000);
  expect(readRevision).toHaveBeenCalledTimes(3);
  readRevision.mockResolvedValue({ treeRevision: '2', labelRevision: '2' });
  documentState.hidden = false;
  documentState.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  await flush();
  expect(readRevision).toHaveBeenCalledTimes(4);
  expect(refreshTree).toHaveBeenCalledTimes(2);
  expect(refreshLabels).toHaveBeenCalledTimes(2);
});

it('retries a failed lookup, a deferred tree edit and failed label reload without losing either version', async () => {
  const readRevision = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(versions);
  const refreshTree = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const refreshLabels = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  stop = watchLibraryTreeRevision({ readRevision, refreshTree, refreshLabels });
  await flush();
  expect(refreshTree).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('online'));
  await flush();
  await vi.advanceTimersByTimeAsync(20000);
  expect(refreshTree).toHaveBeenCalledTimes(2);
  expect(refreshLabels).toHaveBeenCalledTimes(2);

  readRevision.mockResolvedValue({ treeRevision: '3', labelRevision: '2' });
  refreshTree.mockRejectedValueOnce(new Error('failed to read children'));
  await vi.advanceTimersByTimeAsync(15000);
  expect(refreshTree).toHaveBeenCalledTimes(4);
  expect(refreshLabels).toHaveBeenCalledTimes(3);
});

it('drops a late read after the workspace closes and never interleaves requests', async () => {
  let finish!: (revision: LibraryTreeRevision) => void;
  const readRevision = vi.fn(() => new Promise<LibraryTreeRevision>(resolve => { finish = resolve; }));
  const refreshTree = vi.fn(), refreshLabels = vi.fn();
  stop = watchLibraryTreeRevision({ readRevision, refreshTree, refreshLabels });
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(readRevision).toHaveBeenCalledTimes(1);
  stop();
  finish(versions);
  await flush();
  window.dispatchEvent(new Event('focus'));
  expect(refreshTree).not.toHaveBeenCalled();
  expect(refreshLabels).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
