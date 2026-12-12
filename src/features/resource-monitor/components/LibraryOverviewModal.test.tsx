import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryOverviewModal } from './LibraryOverviewModal';
import { type LibraryOverview } from '../services/resource-monitor.api';

const { fetchOverview, listeners } = vi.hoisted(() => ({
  fetchOverview: vi.fn<(id: number) => Promise<LibraryOverview>>(),
  listeners: new Set<(ids: readonly number[]) => void>(),
}));
vi.mock('../services/resource-monitor.api', () => ({ fetchLibraryOverview: fetchOverview }));
vi.mock('@/service/library-access.api', () => ({
  libraryAccessApi: { onRelock(listener: (ids: readonly number[]) => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  } },
}));
vi.mock('@/components/ui/compact-modal', () => ({ CompactModal: ({ title, children }: { title: string; children: ReactNode }) => (
  <section role="dialog" aria-label={title}>{children}</section>
) }));

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.clearAllMocks(); });
const empty: LibraryOverview = { libraryId: 4, physicalBytes: 0, fileCount: 0, unreachableFileCount: 0,
  unknownFileCount: 0, generatedAt: '2026-12-01T00:00:00Z', buckets: [] };

it('keeps errors distinct from an empty library and retries on demand', async () => {
  fetchOverview.mockRejectedValueOnce(new Error('读取失败')).mockResolvedValueOnce(empty);
  await act(async () => { view = create(<LibraryOverviewModal libraryId={4} name="示例" accessReady onClose={vi.fn()} />); });
  expect(view.root.findByProps({ role: 'alert' }).children).toEqual(['读取仓库概览失败']);
  expect(view.root.findByType('button').children).toEqual(['重试']);
  await act(async () => { view.root.findByType('button').props.onClick(); });
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(JSON.stringify(view.toJSON())).toContain('暂无存储记录');
  expect(fetchOverview.mock.calls).toEqual([[4], [4]]);
});

it('shows the dialog before access and statistics settle', async () => {
  let finish!: (overview: LibraryOverview) => void;
  fetchOverview.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const onClose = vi.fn();
  const dialog = (accessReady: boolean) => <LibraryOverviewModal libraryId={4} name="示例" accessReady={accessReady} onClose={onClose} />;

  act(() => { view = create(dialog(false)); });
  expect(view.root.findByProps({ role: 'dialog' }).props['aria-label']).toBe('仓库概览 · 示例');
  expect(view.root.findByProps({ role: 'status' }).children).toContain('正在验证访问权限…');
  expect(fetchOverview).not.toHaveBeenCalled();

  act(() => { view.update(dialog(true)); });
  expect(view.root.findByProps({ role: 'status' }).children).toContain('正在计算…');
  expect(fetchOverview.mock.calls).toEqual([[4]]);

  await act(async () => { finish(empty); });
  expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(view.root.findByProps({ className: 'metrics' }).type).toBe('dl');
});

it('closes on relocking the displayed library and drops its subscription on exit', async () => {
  fetchOverview.mockResolvedValue(empty);
  const close = vi.fn();
  await act(async () => { view = create(<LibraryOverviewModal libraryId={4} name="示例" accessReady onClose={close} />); });
  for (const callback of listeners) callback([3]);
  expect(close).not.toHaveBeenCalled();
  for (const callback of listeners) callback([4]);
  expect(close).toHaveBeenCalledOnce();
  act(() => view.unmount());
  expect(listeners.size).toBe(0);
});
