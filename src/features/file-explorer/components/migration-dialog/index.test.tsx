import { Toast } from '@douyinfe/semi-ui';
import { I18nProvider } from '@/shared/i18n/react';
import { type AppLocale } from '@/shared/i18n';
import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompactModal } from '@/components/ui/compact-modal';
import { CompactSelect } from '@/components/ui/compact-select';
import { StorageDistribution } from '@/features/file-explorer/components/storage-distribution/StorageDistribution';
import { getNodeBucketUsage } from '@/features/file-explorer/services/node-storage.api';
import { enqueueMigration, enqueueMigrationBatch, getStorageDistribution } from '@/modules/transfer-center/services/migration.api';
import { StorageProviderSelect } from '../directory-tree/modals/StorageProviderSelect';
import { useStorageProviderDirectory } from '@/features/storage-config/use-storage-provider-directory';
import MigrationDialog from './index';

vi.mock('@/components/ui/compact-modal', () => ({ CompactModal: ({ children }: { children: ReactNode }) => <section>{children}</section> }));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null }));
vi.mock('@/features/storage-config/use-storage-provider-directory', () => ({ useStorageProviderDirectory: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({
  Spin: () => null, Toast: { error: vi.fn(), success: vi.fn() },
  Typography: { Text: ({ children }: { children: ReactNode }) => <span>{children}</span> },
}));
vi.mock('@/features/file-explorer/services/node-storage.api', () => ({ getNodeBucketUsage: vi.fn() }));
vi.mock('@/modules/transfer-center/services/migration.api', () => ({ enqueueMigration: vi.fn(), enqueueMigrationBatch: vi.fn(), getStorageDistribution: vi.fn() }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { error: vi.fn() } }));

let view: ReactTestRenderer;
const props = { libraryId: 3, nodes: [{ id: 71, name: '图集' }], onCancel: vi.fn(), onSuccess: vi.fn() };
const directory = {
  state: 'ready' as const, defaultProvider: 'mac', preferred: 'mac', retry: vi.fn(),
  providers: ['mac', 'win'].map(alias => ({
    alias, label: alias, type: 'MINIO', bucket: 'files', endpoint: '', useSSL: false, healthStatus: 'ok' as const,
  })),
};
const objects = [{ provider: 'win', fileCount: 1, totalBytes: 300 }];
const buckets = [
  { provider: 'win', bucket: 'photos', fileCount: 2, totalBytes: 600, unknownSizeFileCount: 0 },
  { provider: '', bucket: '', fileCount: 1, totalBytes: 25, unknownSizeFileCount: 0 },
];
async function openDialog(nodes = props.nodes, locale: AppLocale = 'zh-CN') {
  await act(async () => {
    view = create(<I18nProvider locale={locale}><MigrationDialog {...props} nodes={nodes} /></I18nProvider>);
  });
  return view.root;
}

beforeEach(() => { vi.mocked(useStorageProviderDirectory).mockReturnValue(directory); });
afterEach(() => {
  if (view) act(() => view.unmount());
  vi.resetAllMocks();
});

it('uses file distribution for the bars and physical objects for selecting and queuing a destination', async () => {
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  vi.mocked(getNodeBucketUsage).mockResolvedValue(buckets);
  vi.mocked(enqueueMigration).mockResolvedValue({ plannedObjects: 1, plannedBytes: 300, targetProvider: 'mac', targetBucket: 'files', storageObjectIds: [1] });
  const root = await openDialog();
  expect(getNodeBucketUsage).toHaveBeenCalledWith(3, 71);
  expect(getStorageDistribution).toHaveBeenCalledWith(3, 71);
  expect(root.findByType(StorageDistribution).props.buckets).toEqual(buckets);
  expect(root.findByType(StorageProviderSelect).props.defaultProvider).toBe('mac');
  const select = root.findByType(CompactSelect);
  expect(select.props.optionList.map((item: { value: string; disabled: boolean }) => [item.value, item.disabled]))
    .toEqual([['mac', false], ['win', true]]);
  expect(select.props.optionList[1].label.props.disabledReason).toBeTruthy();
  expect(select.props.optionList[0].label.props.provider.healthStatus).toBe('ok');
  act(() => select.props.onSelect('win'));
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(true);
  act(() => select.props.onSelect('mac'));
  await act(async () => { await root.findByType(CompactModal).props.onOk(); });
  expect(enqueueMigration).toHaveBeenCalledWith({ libraryId: 3, rootNodeId: 71, targetProvider: 'mac' });
});

it('disables the standard bucket picker and exposes an error when the provider directory is unavailable', async () => {
  vi.mocked(useStorageProviderDirectory).mockReturnValue({ ...directory, state: 'failed', providers: [] });
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  vi.mocked(getNodeBucketUsage).mockResolvedValue(buckets);
  const root = await openDialog();
  const select = root.findByType(CompactSelect);
  expect(select.props.disabled).toBe(true);
  expect(select.props['aria-errormessage']).toBeTruthy();
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(true);
});

it('shows files with missing storage while keeping migration unavailable when there are no physical objects', async () => {
  vi.mocked(getStorageDistribution).mockResolvedValue([]);
  vi.mocked(getNodeBucketUsage).mockResolvedValue([buckets[1]]);
  const root = await openDialog();
  expect(root.findByType(StorageDistribution).props.buckets).toEqual([buckets[1]]);
  expect(root.findByType(CompactSelect).props.disabled).toBe(true);
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(true);
  await act(async () => { await root.findByType(CompactModal).props.onOk(); });
  expect(enqueueMigration).not.toHaveBeenCalled();
});

it('allows a destination when only file statistics are unavailable, without presenting a false empty distribution', async () => {
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  vi.mocked(getNodeBucketUsage).mockRejectedValue(new Error('file statistics unavailable'));
  const root = await openDialog();
  expect(root.findAllByType(StorageDistribution)).toHaveLength(0);
  act(() => root.findByType(CompactSelect).props.onSelect('mac'));
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(false);
});

it('keeps file statistics visible when the migration object query fails', async () => {
  vi.mocked(getStorageDistribution).mockRejectedValue(new Error('objects unavailable'));
  vi.mocked(getNodeBucketUsage).mockResolvedValue(buckets);
  const root = await openDialog();
  expect(root.findByType(StorageDistribution).props.buckets).toEqual(buckets);
  expect(root.findByType(CompactSelect).props.disabled).toBe(true);
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(true);
});

const mixedNodes = [...props.nodes, { id: 72, name: '一张照片.jpg' }, { id: 73, name: '空文件夹' }];
const batchReceipt = {
  plannedObjects: 1, plannedBytes: 300,
  tasks: [{
    id: 'task-71', actorId: 'a', libraryId: 3, rootNodeId: 71, targetProvider: 'mac', status: 'pending',
    totalObjects: 1, completedObjects: 0, failedObjects: 0, skippedObjects: 0, totalBytes: 300, transferredBytes: 0,
    currentObjectKey: '', errorMessage: '', createdAt: '', updatedAt: '', startedAt: null, finishedAt: null,
  }],
};

it('merges file counts for the same bucket and submits mixed roots once without reporting duplicate object totals', async () => {
  vi.mocked(getNodeBucketUsage).mockResolvedValueOnce(buckets).mockResolvedValueOnce([buckets[0]]).mockResolvedValueOnce([]);
  vi.mocked(getStorageDistribution).mockResolvedValueOnce(objects).mockResolvedValueOnce(objects).mockResolvedValueOnce([]);
  vi.mocked(enqueueMigrationBatch).mockResolvedValue(batchReceipt);
  const root = await openDialog(mixedNodes);
  expect(root.findByType(StorageDistribution).props.buckets).toEqual([
    { ...buckets[0], fileCount: 4, totalBytes: 1200 }, buckets[1],
  ]);
  expect(root.findAllByType('li').map(item => item.children).flat()).toEqual(expect.arrayContaining(mixedNodes.map(node => node.name)));
  expect(JSON.stringify(view.toJSON())).not.toContain('共 2 个存储对象');
  const select = root.findByType(CompactSelect);
  expect(select.props.optionList[1].disabled).toBe(true);
  act(() => select.props.onSelect('mac'));
  const confirm = root.findByType(CompactModal).props.onOk;
  await act(async () => { await Promise.all([confirm(), confirm()]); });
  expect(enqueueMigrationBatch).toHaveBeenCalledTimes(1);
  expect(enqueueMigrationBatch).toHaveBeenCalledWith({ libraryId: 3, rootNodeIds: [71, 72, 73], targetProvider: 'mac' });
  expect(enqueueMigration).not.toHaveBeenCalled();
  expect(Toast.success).toHaveBeenCalledWith('已入队迁移 1 个对象');
  expect(props.onSuccess).toHaveBeenCalledOnce();
});

it('keeps a failed batch open and retries only when the user submits again', async () => {
  vi.mocked(getNodeBucketUsage).mockResolvedValue([]);
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  vi.mocked(enqueueMigrationBatch).mockRejectedValueOnce(new Error('disconnected'))
    .mockResolvedValueOnce(batchReceipt);
  const root = await openDialog(mixedNodes);
  act(() => root.findByType(CompactSelect).props.onSelect('mac'));
  await act(async () => { await root.findByType(CompactModal).props.onOk(); });
  expect(enqueueMigrationBatch).toHaveBeenCalledOnce();
  expect(Toast.error).toHaveBeenCalledWith(expect.stringContaining('核对'));
  expect(props.onSuccess).not.toHaveBeenCalled();
  await act(async () => { await root.findByType(CompactModal).props.onOk(); });
  expect(enqueueMigrationBatch).toHaveBeenCalledTimes(2);
  expect(props.onSuccess).toHaveBeenCalledOnce();
});

it('does not use an incomplete set of object statistics to enable migration or show partial file totals', async () => {
  vi.mocked(getNodeBucketUsage).mockResolvedValue(buckets).mockRejectedValueOnce(new Error('file statistics unavailable'));
  vi.mocked(getStorageDistribution).mockResolvedValue(objects).mockRejectedValueOnce(new Error('objects unavailable'));
  const root = await openDialog(mixedNodes);
  expect(root.findAllByType(StorageDistribution)).toHaveLength(0);
  expect(root.findByType(CompactSelect).props.disabled).toBe(true);
  expect(root.findByType(CompactModal).props.okButtonProps.disabled).toBe(true);
});

it('renders English selection and no-op feedback when the objects already moved before submission', async () => {
  vi.mocked(getNodeBucketUsage).mockResolvedValue([]);
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  vi.mocked(enqueueMigrationBatch).mockResolvedValue({ plannedObjects: 0, plannedBytes: 0, tasks: [] });
  const root = await openDialog(mixedNodes, 'en-US');
  expect(root.findByType('summary').findByType('span').children).toContain('3 selected items');
  expect(JSON.stringify(view.toJSON())).toContain('The selected items contain no files.');
  act(() => root.findByType(CompactSelect).props.onSelect('mac'));
  await act(async () => { await root.findByType(CompactModal).props.onOk(); });
  expect(Toast.success).toHaveBeenCalledWith('No objects need to move to this bucket.');
  expect(props.onSuccess).toHaveBeenCalledOnce();
});

it('discards a late batch response after leaving the selection scope', async () => {
  vi.mocked(getNodeBucketUsage).mockResolvedValue(buckets);
  vi.mocked(getStorageDistribution).mockResolvedValue(objects);
  let finish!: (receipt: typeof batchReceipt) => void;
  vi.mocked(enqueueMigrationBatch).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const root = await openDialog(mixedNodes);
  act(() => root.findByType(CompactSelect).props.onSelect('mac'));
  let submitted!: Promise<void>;
  act(() => { submitted = root.findByType(CompactModal).props.onOk(); });
  act(() => view.update(<></>));
  await act(async () => { finish(batchReceipt); await submitted; });
  expect(Toast.success).not.toHaveBeenCalled();
  expect(props.onSuccess).not.toHaveBeenCalled();
});
