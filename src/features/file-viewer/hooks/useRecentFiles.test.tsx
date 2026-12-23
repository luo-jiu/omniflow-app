import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryLibraryNodeMetadata } from '@/features/file-labels/services/file-label-results.api';
import { readRecentFileVisits, recordRecentFileOpen } from '../services/recent-files';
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
    expect(readRecentFileVisits(scope)).toHaveLength(1);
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
