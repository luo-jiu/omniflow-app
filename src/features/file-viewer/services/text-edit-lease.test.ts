import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { openTextEditLease } from './text-edit-lease';

type LeaseModule = typeof import('./text-edit-lease');
type Lease = ReturnType<typeof openTextEditLease>;
type LockCallback = (lock: Lock | null) => Promise<void>;

const openHandles = new Set<Lease>();

beforeEach(() => {
  // A browser reserves the lock before dispatching the granted callback.
  // Two same-turn ifAvailable probes can therefore receive a grant and a miss.
  const tails = new Map<string, Promise<void>>();
  vi.stubGlobal('navigator', { locks: {
    request(name: string, options: LockOptions, callback: LockCallback) {
      const prior = tails.get(name);
      if (prior && options.ifAvailable) return Promise.resolve().then(() => callback(null));
      const settled = (prior ?? Promise.resolve()).then(() => {
        options.signal?.throwIfAborted();
        return callback({ name, mode: 'exclusive' });
      }).finally(() => {
        if (tails.get(name) === settled) tails.delete(name);
      });
      tails.set(name, settled);
      return settled;
    },
  } });
});

afterEach(() => {
  for (const lease of openHandles) lease.close();
  openHandles.clear();
  vi.unstubAllGlobals();
});

async function newWindow() {
  // Window-local module state is isolated; the Web Locks manager and broadcast
  // channels are shared by open windows in the same browser storage partition.
  vi.resetModules();
  return import('./text-edit-lease');
}

function openEditor(service: LeaseModule, name: string, flush = async () => true) {
  const changed = vi.fn<(writer: boolean) => void>();
  const lease = service.openTextEditLease(name, {
    changed, flush, canHandOff: () => true, busy: vi.fn(),
  });
  openHandles.add(lease);
  return {
    changed,
    request: lease.request,
    close() {
      openHandles.delete(lease);
      lease.close();
    },
  };
}

it.each(['in the same turn', 'after the probe starts'])('reopens %s without reporting a competing editor', async timing => {
  const service = await newWindow();
  const first = openEditor(service, 'strict-mode');
  if (timing === 'after the probe starts') await Promise.resolve();
  first.close();
  const replay = openEditor(service, 'strict-mode');

  await vi.waitFor(() => expect(replay.changed).toHaveBeenCalled());
  expect(replay.changed.mock.calls).toEqual([[true]]);
  expect(first.changed).not.toHaveBeenCalled();
});

it('waits for a closing local writer to finish persisting its draft on reopen', async () => {
  const service = await newWindow();
  let finishFlush!: (ok: boolean) => void;
  const pendingFlush = new Promise<boolean>(resolve => { finishFlush = resolve; });
  const flush = vi.fn(() => pendingFlush);
  const first = openEditor(service, 'slow-draft', flush);
  await vi.waitFor(() => expect(first.changed).toHaveBeenCalledWith(true));
  first.close();
  const reopened = openEditor(service, 'slow-draft');
  try {
    await vi.waitFor(() => expect(flush).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(reopened.changed).not.toHaveBeenCalled();
  } finally {
    finishFlush(true);
  }

  await vi.waitFor(() => expect(reopened.changed).toHaveBeenCalledWith(true));
  expect(reopened.changed).not.toHaveBeenCalledWith(false);
});

it('reports a real peer and transfers editing to the requesting window', async () => {
  const first = openEditor(await newWindow(), 'hand-off');
  await vi.waitFor(() => expect(first.changed).toHaveBeenCalledWith(true));
  const second = openEditor(await newWindow(), 'hand-off');
  await vi.waitFor(() => expect(second.changed).toHaveBeenCalledWith(false));
  expect(second.changed).not.toHaveBeenCalledWith(true);

  second.request();
  await vi.waitFor(() => expect(second.changed).toHaveBeenCalledWith(true));
  expect(first.changed).toHaveBeenLastCalledWith(false);
});
