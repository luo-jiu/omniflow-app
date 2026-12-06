import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Button, Empty, Progress, Spin, Tag, Toast } from '@douyinfe/semi-ui';
import { I18nProvider } from '@/shared/i18n/react';
import { useViewerAccountScope } from '@/features/file-viewer/session/useViewerAccountScope';
import { libraryAccessApi } from '@/service/library-access.api';
import { cancelMigrationTask, listMigrationTasks, type MigrationTask } from '../services/migration.api';
import MigrationTaskList from './MigrationTaskList';

vi.mock('../services/migration.api', () => ({ listMigrationTasks: vi.fn(), cancelMigrationTask: vi.fn() }));
vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({ useViewerAccountScope: vi.fn() }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { onRelock: vi.fn() } }));
vi.mock('@/components/ui/outline-icon', () => ({ default: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  Empty: () => null, Spin: () => null, Progress: () => null, Tag: () => null, Toast: { success: vi.fn(), error: vi.fn() },
}));

let view: ReactTestRenderer | undefined;
const task: MigrationTask = {
  id: 'task-a', actorId: 'a', libraryId: 3, rootNodeId: 71, targetProvider: 'local', status: 'running',
  totalObjects: 4, completedObjects: 1, failedObjects: 0, skippedObjects: 0, totalBytes: 40, transferredBytes: 10,
  currentObjectKey: 'source.txt', errorMessage: '', createdAt: '', updatedAt: '', startedAt: null, finishedAt: null,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}
async function render(libraryId: number, locale: 'en-US' | 'zh-CN' = 'en-US') {
  const element = <I18nProvider locale={locale}><MigrationTaskList libraryId={libraryId} /></I18nProvider>;
  await act(async () => {
    if (view) view.update(element);
    else view = create(element);
  });
  return view!.root;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.mocked(useViewerAccountScope).mockReturnValue('user:1');
});
afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('loads only the requested library and discards late responses after a library or account change', async () => {
  const first = deferred<MigrationTask[]>();
  vi.mocked(listMigrationTasks).mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce([{ ...task, id: 'b', libraryId: 8, targetProvider: 'win' }])
    .mockResolvedValueOnce([]);
  let root = await render(3);
  expect(root.findByType(Spin)).toBeDefined();
  root = await render(8);
  expect(root.findAllByType('strong').map(item => item.props.title)).toEqual(['Item 71 → win']);
  await act(async () => first.resolve([task]));
  expect(root.findAllByType('strong').map(item => item.props.title)).toEqual(['Item 71 → win']);
  vi.mocked(useViewerAccountScope).mockReturnValue('user:2');
  root = await render(8);
  expect(root.findByType(Empty).props.description).toBe('No storage migration tasks');
  expect(listMigrationTasks).toHaveBeenCalledTimes(3);
  expect(vi.mocked(listMigrationTasks).mock.calls.map(([options]) => options.libraryId)).toEqual([3, 8, 8]);
});

it('shows an initial failure and recovers on the next poll; stops scheduling work on unmount', async () => {
  vi.mocked(listMigrationTasks).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([task]);
  const root = await render(3);
  expect(root.findByType(Empty).props.description).toBe('Couldn’t load migration tasks.');
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(root.findByType(Progress).props.percent).toBe(25);
  act(() => view!.unmount());
  view = undefined;
  await vi.advanceTimersByTimeAsync(10000);
  expect(listMigrationTasks).toHaveBeenCalledTimes(2);
});

it('refreshes on cancellation and keeps the newer result when an older poll completes last', async () => {
  const old = deferred<MigrationTask[]>();
  vi.mocked(listMigrationTasks).mockResolvedValueOnce([task]).mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([{ ...task, status: 'canceled' }]);
  vi.mocked(cancelMigrationTask).mockResolvedValue();
  const root = await render(3);
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  await act(async () => { root.findByType(Button).props.onClick(); });
  expect(cancelMigrationTask).toHaveBeenCalledWith('task-a');
  expect(Toast.success).toHaveBeenCalledWith('Canceled');
  await act(async () => old.resolve([task]));
  expect(root.findAllByType(Button)).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(1);
});

it('advances a single file by bytes while it is transferring and reserves 100% for completion', async () => {
  const single = { ...task, totalObjects: 1, completedObjects: 0, transferredBytes: 0 };
  vi.mocked(listMigrationTasks)
    .mockResolvedValueOnce([{ ...single, status: 'pending' }])
    .mockResolvedValueOnce([{ ...single, transferredBytes: 20 }])
    .mockResolvedValueOnce([{ ...single, transferredBytes: 40 }])
    .mockResolvedValueOnce([{ ...single, transferredBytes: 40, completedObjects: 1, status: 'completed' }]);
  const root = await render(3);
  expect(root.findByType(Progress).props.percent).toBe(0);
  for (const expected of [50, 99, 100]) {
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(root.findByType(Progress).props.percent).toBe(expected);
  }
});

it('shows a canceled zero-byte task without classifying skipped files as transferred or cancellation as an error', async () => {
  vi.mocked(listMigrationTasks).mockResolvedValue([{
    ...task, status: 'canceled', completedObjects: 0, skippedObjects: 4,
    transferredBytes: 0, totalBytes: 0, errorMessage: 'canceled by user',
  }]);
  const root = await render(3);
  expect(root.findByType(Progress).props.percent).toBe(0);
  expect(root.findAllByProps({ className: 'error' })).toHaveLength(0);
});

it('preserves the recorded outcome and presents an earlier cancellation request separately', async () => {
  vi.mocked(listMigrationTasks).mockResolvedValue([
    { ...task, status: 'failed', failedObjects: 1, skippedObjects: 2, errorMessage: 'canceled by user' },
    { ...task, id: 'b', status: 'completed', skippedObjects: 3, errorMessage: 'canceled by user' },
  ]);
  const root = await render(3, 'zh-CN');
  const [failed, completed] = root.findAllByType('article');
  expect(failed.findByType(Tag).props.children).toBe('失败');
  expect(failed.findAllByType('span').map(el => el.props.children)).toEqual(expect.arrayContaining([
    '已完成 1 / 4 个对象', '失败 1', '跳过 2', '曾请求取消',
  ]));
  expect(completed.findByType(Tag).props.children).toBe('已完成');
  expect(completed.findAllByType('span').map(el => el.props.children)).toContain('曾请求取消');
  expect(completed.findByType(Progress).props.percent).toBe(25);
  expect(root.findAllByProps({ className: 'error' })).toHaveLength(0);
});

it('retains mixed item counts and genuine error details on a canceled task', async () => {
  vi.mocked(listMigrationTasks).mockResolvedValue([{
    ...task, status: 'canceled', failedObjects: 1, skippedObjects: 2, errorMessage: 'upload: connection reset',
  }]);
  const root = await render(3);
  expect(root.findByType(Tag).props.children).toBe('Canceled');
  expect(root.findAllByType('span').map(el => el.props.children)).toEqual(expect.arrayContaining([
    'Objects completed 1 / 4', 'Failed 1', 'Skipped 2',
  ]));
  expect(root.findByProps({ className: 'error' }).props.children).toBe('Error: upload: connection reset');
});

it('clears only on a relevant relock and ignores a late cancel acknowledgement', async () => {
  const ack = deferred<void>();
  vi.mocked(listMigrationTasks).mockResolvedValue([task]);
  vi.mocked(cancelMigrationTask).mockReturnValue(ack.promise);
  const root = await render(3);
  const relock = vi.mocked(libraryAccessApi.onRelock).mock.calls[0][0];
  act(() => relock([8]));
  const button = root.findByType(Button);
  act(() => { button.props.onClick(); button.props.onClick(); });
  expect(cancelMigrationTask).toHaveBeenCalledTimes(1);
  act(() => relock([3]));
  expect(root.findAllByType('article')).toHaveLength(0);
  await act(async () => ack.resolve());
  expect(Toast.success).not.toHaveBeenCalled();
  expect(listMigrationTasks).toHaveBeenCalledTimes(1);
});

it('never falls back to an unscoped query for a missing library or account', async () => {
  await render(0);
  vi.mocked(useViewerAccountScope).mockReturnValue(null);
  await render(3);
  expect(listMigrationTasks).not.toHaveBeenCalled();
});
