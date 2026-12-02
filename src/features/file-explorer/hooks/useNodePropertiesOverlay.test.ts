import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useNodePropertiesOverlay } from './useNodePropertiesOverlay';
import { getNodeBucketUsage } from '../services/node-storage.api';
import { getTranslator, type AppLocale } from '@/shared/i18n';
import { formatNodePropertyText } from './node-property-text';
import type { NodePropertiesOverlayProps, NodePropertyText } from '@/service/overlay/types';
import { resolveFolderStatisticsValues } from './node-properties-statistics';

const { request, open, session } = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), session: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));
vi.mock('@/service/overlay/overlay.api', () => ({ openOverlay: open, openOverlaySession: session }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn(), warning: vi.fn() } }));

let show: ReturnType<typeof useNodePropertiesOverlay>['showNodeProperties'];
let view: ReactTestRenderer;
function Fixture() {
  show = useNodePropertiesOverlay({ libraryId: 3 }).showNodeProperties;
  return null;
}

afterEach(() => {
  if (view) act(() => view.unmount());
  vi.resetAllMocks();
});

function renderSections(sections: NodePropertiesOverlayProps['sections'], locale: AppLocale = 'zh-CN') {
  const display = (value: NodePropertyText) => formatNodePropertyText(value, locale, getTranslator(locale));
  return sections.map(section => ({
    ...section,
    title: display(section.title),
    message: section.message === undefined ? undefined : display(section.message),
    items: section.items.map(item => ({ label: display(item.label), value: display(item.value) })),
  }));
}

function renderStatistics(stats: ReturnType<typeof resolveFolderStatisticsValues>) {
  return {
    count: formatNodePropertyText(stats.count, 'zh-CN', getTranslator()),
    size: formatNodePropertyText(stats.size, 'zh-CN', getTranslator()),
    distribution: renderSections([stats.distribution])[0],
  };
}

const group = { provider: 'mac-minio', bucket: 'photos', fileCount: 2, totalBytes: 1024, unknownSizeFileCount: 0 };
const groupURL = '/v1/libraries/3/storage-distribution?nodeId=71&groupBy=bucket';

it('uses a scoped server aggregate and updates the existing folder overlay', async () => {
  const updateProps = vi.fn().mockResolvedValue(true);
  session.mockReturnValue({ updateProps, result: Promise.resolve({ type: 'close' }) });
  request.mockResolvedValueOnce({ data: { id: 71, name: '素材', type: 'dir', libraryId: 3 } });
  let finish!: (reply: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 71 }); });
  expect(renderSections(session.mock.calls[0][1].sections)).toContainEqual(expect.objectContaining({ title: '存储分布', message: '正在计算...' }));
  expect(request.mock.calls.map(call => call[0])).toEqual(['/v1/nodes/71', groupURL]);
  await act(async () => { finish({ data: { byBucket: [group, { ...group, bucket: 'videos', fileCount: 1, totalBytes: 0 }] } }); });
  const { sections }: NodePropertiesOverlayProps = updateProps.mock.calls[0][0];
  expect(renderSections(sections)[0].items).toEqual(expect.arrayContaining([{ label: '文件数量', value: '3 个' }, { label: '大小', value: '1 KB' }]));
  expect(renderSections(sections)[1].items).toEqual([
    { label: 'mac-minio / photos', value: '2 个文件 · 1 KB' },
    { label: 'mac-minio / videos', value: '1 个文件 · 0 B' },
  ]);
  const english = renderSections(sections, 'en-US');
  expect(english[0].items).toContainEqual({ label: 'File count', value: '3 files' });
  expect(english[1].items).toEqual([
    { label: 'mac-minio / photos', value: '2 files · 1 KB' },
    { label: 'mac-minio / videos', value: '1 file · 0 B' },
  ]);
});

it.each([false, true])('shows the recorded bucket only and keeps the object key (inferred=%s)', async inferred => {
  request.mockResolvedValueOnce({ data: { id: 71, name: 'readme', type: 'file', ext: 'txt', libraryId: 3,
    storageProvider: 'mac-minio', storageBucket: 'photos', storageBucketInferred: inferred, storageKey: 'object-71' } });
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 71 }); });
  const { sections }: NodePropertiesOverlayProps = open.mock.calls[0][1];
  expect(renderSections(sections)[1]).toMatchObject({ title: '存储位置', items: expect.arrayContaining([
    { label: '存储桶', value: inferred ? '未记录' : 'photos' }, { label: '对象键', value: 'object-71' },
  ]) });
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([[0, '0 B'], [undefined, '未记录'], ['', '未记录']] as const)('prefers current recorded size %s to a stale listing', async (size, display) => {
  request.mockResolvedValueOnce({ data: { id: 71, name: '空文件', type: 'file', libraryId: 3,
    ...(size === undefined ? {} : { fileSize: size, storageKey: 'zero-byte-object' }) } });
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 71, fileSize: 256 }); });
  const { sections }: NodePropertiesOverlayProps = open.mock.calls[0][1];
  expect(renderSections(sections)[0].items).toContainEqual({ label: '大小', value: display });
});

it('distinguishes empty folders, absent bindings, partial sizes and unavailable statistics', () => {
  expect(renderStatistics(resolveFolderStatisticsValues({ status: 'ready', buckets: [] }))).toMatchObject({
    count: '0 个', size: '0 B', distribution: { message: '此文件夹中没有文件', items: [] },
  });
  const partial = resolveFolderStatisticsValues({ status: 'ready', buckets: [
    { ...group, unknownSizeFileCount: 1 }, { provider: '', bucket: '', fileCount: 1, totalBytes: 0, unknownSizeFileCount: 1 },
  ] });
  expect(renderStatistics(partial)).toMatchObject({ count: '3 个', size: '无法计算', distribution: { items: [
    { label: 'mac-minio / photos', value: '2 个文件 · 已知 1 KB（1 个大小未知）' },
    { label: '未记录存储位置', value: '1 个文件 · 大小未知' },
  ] } });
  expect(renderStatistics(resolveFolderStatisticsValues({ status: 'error' }))).toMatchObject({
    count: '统计暂不可用', size: '统计暂不可用', distribution: { message: '统计暂不可用' },
  });
});

it.each([{ byProvider: [] }, { byBucket: null }, { byBucket: [{ ...group, totalBytes: null }] },
  { byBucket: [{ ...group, unknownSizeFileCount: 3 }] }])('rejects unsupported and malformed payloads', async data => {
  request.mockResolvedValue({ data });
  await expect(getNodeBucketUsage(3, 71)).rejects.toThrow('存储分布数据异常');
});
