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

it('rechecks open previews after external moves and retries independently of the tree in a visible detached window', async () => {
  documentState.hidden = true;
  const hostDocument = Object.assign(new EventTarget(), { hidden: false });
  const host = Object.assign(new EventTarget(), { closed: false, document: hostDocument }) as unknown as Window;
  const readRevision = vi.fn().mockResolvedValue(versions);
  const refreshTree = vi.fn().mockResolvedValue(true);
  const refreshOpenPreviews = vi.fn().mockResolvedValue(true);
  stop = watchLibraryTreeRevision({ readRevision, refreshTree, refreshOpenPreviews, refreshLabels: async () => {}, auxiliaryWindows: [host] });
  await flush();
  readRevision.mockResolvedValue({ ...versions, treeRevision: '2' });
  refreshOpenPreviews.mockRejectedValueOnce(new Error('offline'));
  await vi.advanceTimersByTimeAsync(5000);
  await vi.advanceTimersByTimeAsync(10000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(refreshTree).toHaveBeenCalledTimes(2);
  expect(refreshOpenPreviews.mock.calls.map(call => call[1])).toEqual(['1', '2', '2']);
  hostDocument.hidden = true;
  await vi.advanceTimersByTimeAsync(10000);
  readRevision.mockResolvedValue({ ...versions, treeRevision: '3' });
  hostDocument.hidden = false;
  hostDocument.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(refreshOpenPreviews).toHaveBeenCalledTimes(4);
});

it('combines bursts of window receipts, including a commit that arrives during a server read', async () => {
  let deliver!: () => void;
  class Channel {
    set onmessage(handler: (event: { data: unknown }) => void) {
      deliver = () => handler({ data: { source: 'peer', change: { kind: 'tree' } } });
    }
    close() {}
  }
  Object.assign(window, { BroadcastChannel: Channel });
  const readRevision = vi.fn().mockResolvedValue(versions);
  const refreshTree = vi.fn().mockResolvedValue(true);
  stop = watchLibraryTreeRevision({ windowScope: 'example', readRevision, refreshTree, refreshLabels: async () => {} });
  await flush();
  let firstRead!: (revision: typeof versions) => void;
  readRevision.mockImplementationOnce(() => new Promise(resolve => { firstRead = resolve; }));
  deliver();
  await vi.advanceTimersByTimeAsync(35);
  deliver();
  await vi.advanceTimersByTimeAsync(5);
  expect(readRevision).toHaveBeenCalledTimes(2);
  deliver(); deliver();
  firstRead(versions);
  await flush();
  readRevision.mockResolvedValue({ ...versions, treeRevision: '3' });
  await vi.advanceTimersByTimeAsync(40);
  expect(readRevision).toHaveBeenCalledTimes(3);
  expect(refreshTree).toHaveBeenCalledTimes(2);
});
