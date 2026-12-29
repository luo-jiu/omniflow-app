import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryLibraryNodeMetadata } from '@/features/file-labels/services/file-label-results.api';
import { invalidateRecentFileMetadata, readRecentFileVisits, recordRecentFileOpen } from '../services/recent-files';
import { useRecentFiles } from './useRecentFiles';

vi.mock('@/features/file-labels/services/file-label-results.api', () => ({ queryLibraryNodeMetadata: vi.fn() }));
const query = vi.mocked(queryLibraryNodeMetadata);
const scope = JSON.stringify(['user:7', 'local', 3]);
let view: ReactTestRenderer | undefined;
let model: ReturnType<typeof useRecentFiles>;
function Probe({ active, libraryId }: { active: boolean; libraryId: number }) {
  model = useRecentFiles('user:7', 'local', libraryId, active);
  return null;
}
async function show(active = true, libraryId = 3) {
  await act(async () => {
    const element = <Probe active={active} libraryId={libraryId} />;
    if (view) view.update(element);
    else view = create(element);
  });
}
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.stubGlobal('navigator', { locks: { request: async (_key: string, fn: () => void) => fn() } });
  query.mockReset();
  query.mockImplementation(async (libraryId, id) => ({ id, libraryId, parentId: 99, name: 'original', type: 'file', ext: 'jpg' }));
});
afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

describe('recent library files', () => {
  it('reconciles tree changes without republishing stable visits or showing a loading state', async () => {
    await recordRecentFileOpen(scope, 12);
    await recordRecentFileOpen(scope, 13);
    await show();
    const rows = model.entries;
    let finish!: () => void;
    query.mockImplementationOnce((libraryId, id) => new Promise(resolve => {
      finish = () => resolve({ id, libraryId, parentId: 99, name: 'original', type: 'file', ext: 'jpg' });
    }));
    await act(async () => invalidateRecentFileMetadata(scope, 'reconcile'));
    expect(model.entries).toBe(rows);
    expect(model.loading).toBe(false);
    await act(async () => finish());
    expect(model.entries).toBe(rows);
    query.mockResolvedValueOnce({ ...rows[0], name: 'renamed' });
    await act(async () => invalidateRecentFileMetadata(scope, 'reconcile'));
    expect(model.entries[0].name).toBe('renamed');
    expect(model.entries[1]).toBe(rows[1]);
    query.mockResolvedValueOnce(null);
    await act(async () => invalidateRecentFileMetadata(scope, 'reconcile'));
    expect(model.entries).toEqual([rows[1]]);
    expect(readRecentFileVisits(scope).map(row => row.id)).toEqual([12]);
  });

  it('skips requests for a load superseded in the same turn', async () => {
    await recordRecentFileOpen(scope, 12);
    await show();
    query.mockClear();
    await act(async () => { model.refresh(); model.refresh(); });
    expect(query.mock.calls).toEqual([[3, 12]]);
    expect(model.entries.map(row => row.id)).toEqual([12]);
  });

  it('fills each available slot and paints out-of-order results in visit order once per frame', async () => {
    for (let id = 1; id <= 7; id++) await recordRecentFileOpen(scope, id);
    let frame!: FrameRequestCallback;
    const requestFrame = vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1; });
    vi.stubGlobal('requestAnimationFrame', requestFrame);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const finish = new Map<number, () => void>();
    query.mockImplementation((libraryId, id) => new Promise(resolve => {
      finish.set(id, () => resolve({ libraryId, id, parentId: 99, name: String(id), type: 'file' }));
    }));
    await show();
    expect([...finish.keys()]).toEqual([7, 6, 5, 4]);
    expect(model.loading).toBe(true);
    await act(async () => { finish.get(4)!(); finish.get(6)!(); });
    expect([...finish.keys()]).toEqual([7, 6, 5, 4, 3, 2]);
    expect(requestFrame).toHaveBeenCalledOnce();
    act(() => frame(0));
    expect(model.entries.map(row => row.id)).toEqual([6, 4]);
    await act(async () => { finish.get(3)!(); });
    await act(async () => { finish.get(1)!(); finish.get(2)!(); finish.get(5)!(); });
    act(() => frame(16));
    expect(model.entries.map(row => row.id)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(model.loading).toBe(true);
    await act(async () => { finish.get(7)!(); });
    expect(model.entries.map(row => row.id)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(model.loading).toBe(false);
  });

  it('counts outstanding reads on refresh and ignores obsolete missing-node replies', async () => {
    const finish: Array<() => void> = [];
    for (let id = 1; id <= 4; id++) {
      await recordRecentFileOpen(scope, id);
      query.mockImplementationOnce(() => new Promise(resolve => { finish.push(() => resolve(null)); }));
    }
    await show();
    await act(async () => { model.refresh(); });
    expect(query).toHaveBeenCalledTimes(4);
    await act(async () => { finish[0](); });
    expect(model.entries.map(row => row.id)).toEqual([4, 3, 2, 1]);
    expect(model.loading).toBe(false);
    await act(async () => { finish.slice(1).forEach(done => done()); });
    expect(query).toHaveBeenCalledTimes(8);
    expect(readRecentFileVisits(scope)).toHaveLength(4);
    expect(model.entries).toHaveLength(4);
  });

  it('keeps the same rows while hidden and reconciles changes only on return', async () => {
    await recordRecentFileOpen(scope, 12);
    await show();
    const rows = model.entries;
    await show(false);
    expect(model.entries).toBe(rows);
    await act(async () => recordRecentFileOpen(scope, 13));
    expect(query).toHaveBeenCalledTimes(1);
    await show();
    expect(model.entries.map(row => row.id)).toEqual([13, 12]);
    expect(query.mock.calls).toEqual([[3, 12], [3, 13]]);
    await show(false);
    act(() => model.refresh());
    expect(query).toHaveBeenCalledTimes(2);
    await show();
    expect(query).toHaveBeenCalledTimes(4);
    await show(false, 4);
    expect(model.entries).toEqual([]);
  });

  it('persists removal and preserves newer opens during a stale removal', async () => {
    await recordRecentFileOpen(scope, 12);
    await recordRecentFileOpen(scope, 13);
    await show(false);
    expect(query).not.toHaveBeenCalled();
    await show();
    expect(model.entries.map(row => row.id)).toEqual([13, 12]);
    const original = model.entries[1];
    await act(() => model.remove([original]));
    expect(model.entries.map(row => row.id)).toEqual([13]);
    expect(readRecentFileVisits(scope).map(row => row.id)).toEqual([13]);
    await act(() => recordRecentFileOpen(scope, 12));
    await act(() => recordRecentFileOpen(scope, 12));
    await act(() => model.remove([original]));
    expect(model.entries.map(row => row.id)).toEqual([12, 13]);
    expect(model.entries[0].openedAt).toBeGreaterThan(original.openedAt);
    expect(readRecentFileVisits(scope)[0]).toEqual({ id: 12, openedAt: model.entries[0].openedAt });
    await show(true, 4);
    expect(model.entries).toEqual([]);
    expect(query.mock.calls.every(([libraryId]) => libraryId === 3)).toBe(true);
  });

  it('rereads changed metadata, prunes only confirmed missing nodes and keeps failures available for retry', async () => {
    await recordRecentFileOpen(scope, 55);
    await recordRecentFileOpen(scope, 56);
    await show();
    query.mockImplementation(async (libraryId, id) => {
      if (id === 55) return null;
      return { libraryId, id, parentId: 88, name: 'moved', path: '/new/moved', type: 'file' };
    });
    await act(async () => { model.refresh(); });
    expect(model.entries.map(row => [row.name, row.path])).toEqual([['moved', '/new/moved']]);
    expect(readRecentFileVisits(scope).map(row => row.id)).toEqual([56]);
    query.mockRejectedValue(new Error('服务暂不可用'));
    await act(async () => { model.refresh(); });
    expect(model.error).toBe('服务暂不可用');
    expect(model.entries.map(row => [row.name, row.path])).toEqual([['moved', '/new/moved']]);
    expect(readRecentFileVisits(scope)).toHaveLength(1);
  });

  it('preserves rows when the visit store temporarily fails during refresh', async () => {
    await recordRecentFileOpen(scope, 12);
    await show();
    const previous = model.entries;
    vi.spyOn(localStorage, 'getItem').mockImplementationOnce(() => { throw new Error('storage'); });
    await act(async () => { model.refresh(); });
    expect(model.error).toBe('storage');
    expect(model.entries).toBe(previous);
    await act(async () => { model.refresh(); });
    expect(model.error).toBeNull();
    expect(model.entries.map(row => row.id)).toEqual([12]);
  });

  it('consumes visits from a peer window and drops its pending metadata on a switch to another library', async () => {
    const record = { id: 77, openedAt: 1234 };
    const sourceKey = 'omniflow.recent-files.v1.' + scope;
    await show();
    localStorage.setItem(sourceKey, JSON.stringify([record]));
    const announce = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: localStorage }));
    await act(async () => { announce('another-account'); });
    expect(query).not.toHaveBeenCalled();
    let finish!: () => void;
    query.mockImplementationOnce((libraryId, id) => new Promise(resolve => {
      finish = () => resolve({ libraryId, id, parentId: 88, name: '旧库记录', type: 'file' });
    }));
    await act(async () => { announce(sourceKey); });
    expect(query).toHaveBeenCalledWith(3, 77);
    await show(true, 4);
    await act(async () => { finish(); });
    expect(model.entries).toEqual([]);
    await show();
    expect(model.entries.map(row => row.id)).toEqual([77]);
  });
});
