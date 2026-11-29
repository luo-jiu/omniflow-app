import { expect, it, vi } from 'vitest';
import { readNodeFileLabelBadges } from '@/features/tag-management/services/tag.api';
import { createFileLabelBadgeStore } from './file-label-badge-store';

vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: vi.fn() }));

it('batches nearby IDs and keeps a refreshed badge when an older batch finishes late', async () => {
  const read = vi.mocked(readNodeFileLabelBadges);
  type ReadResult = Awaited<ReturnType<typeof readNodeFileLabelBadges>>;
  const red = { id: 11, name: '红色', color: '#FF6566', presetKey: 'red' } as const;
  const blue = { id: 15, name: '蓝色', color: '#4CA0FF', presetKey: 'blue' } as const;
  let finishOld!: (result: ReadResult) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }));
  read.mockResolvedValueOnce([]);
  read.mockResolvedValueOnce([{ nodeId: 1, tags: [blue] }]);

  const store = createFileLabelBadgeStore(42);
  const ids = Array.from({ length: 101 }, (_, index) => index + 1);
  store.ensure(ids.slice(0, 68));
  store.ensure(ids.slice(52));
  await Promise.resolve();
  expect(read.mock.calls).toEqual([[42, ids.slice(0, 100)], [42, [101]]]);

  expect(store.invalidate(1)).toBe(true);
  store.ensure([1]);
  await vi.waitFor(() => expect(store.badgesByNode.get(1)).toEqual([blue]));
  finishOld([{ nodeId: 1, tags: [red] }, { nodeId: 2, tags: [red] }]);
  await vi.waitFor(() => expect(store.badgesByNode.get(2)).toEqual([red]));
  expect(store.badgesByNode.get(1)).toEqual([blue]);
  expect(store.badgesByNode.get(3)).toEqual([]);

  store.ensure([1, 2, 3, 101]);
  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(3);
});
