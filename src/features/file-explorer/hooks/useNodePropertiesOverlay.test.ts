import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useNodePropertiesOverlay } from './useNodePropertiesOverlay';
import { getNodeBucketUsage, type NodeBucketUsage } from '../services/node-storage.api';
import { StorageDistribution } from '../components/storage-distribution/StorageDistribution';
import { getTranslator, type AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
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

function distributionMarkup(buckets: NodeBucketUsage[], locale: AppLocale = 'zh-CN') {
  return renderToStaticMarkup(createElement(I18nProvider, { locale, children: createElement(StorageDistribution, { buckets }) }));
}

const group = { provider: 'mac-minio', bucket: 'photos', fileCount: 2, totalBytes: 1024, unknownSizeFileCount: 0 };
const groupURL = '/v1/libraries/3/storage-distribution?nodeId=71&groupBy=bucket';

it('uses a scoped server aggregate and updates the existing folder overlay', async () => {
  const updateProps = vi.fn().mockResolvedValue(true);
  session.mockReturnValue({ updateProps, result: Promise.resolve({ type: 'close' }) });
  request.mockResolvedValueOnce({ data: { id: 71, name: '音乐', parentId: 70, type: 'dir', libraryId: 3 } });
  request.mockResolvedValueOnce({ data: { id: 70, name: 'Win', parentId: 0, type: 'dir', libraryId: 3 } });
  let finish!: (reply: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 71 }); });
  expect(renderSections(session.mock.calls[0][1].sections)).toContainEqual(expect.objectContaining({ title: '存储分布', message: '正在计算...' }));
  expect(request.mock.calls.map(call => call[0])).toEqual(['/v1/nodes/71', '/v1/nodes/70', groupURL]);
  await act(async () => { finish({ data: { subfolderCount: 1, byBucket: [group, { ...group, bucket: 'videos', fileCount: 1, totalBytes: 0 }] } }); });
  const { sections }: NodePropertiesOverlayProps = updateProps.mock.calls[0][0];
  expect(renderSections(sections)[0].items).toEqual(expect.arrayContaining([
    { label: '位置', value: '/音乐' }, { label: '包含', value: '3 个文件，1 个子文件夹' }, { label: '大小', value: '1 KB' },
  ]));
  expect(renderSections(sections)[0].items).not.toContainEqual(expect.objectContaining({ label: '所属类型' }));
  const buckets = sections[1].buckets!;
  const chineseMarkup = distributionMarkup(buckets);
  for (const value of ['mac-minio', 'photos', 'videos', '100%', '3 个文件 · 1 KB', '2 个文件 · 1 KB', '1 个文件 · 0 B']) {
    expect(chineseMarkup).toContain(value);
  }
  const english = renderSections(sections, 'en-US');
  expect(english[0].items).toContainEqual({ label: 'Contains', value: '3 files, 1 subfolder' });
  const englishMarkup = distributionMarkup(buckets, 'en-US');
  expect(englishMarkup).toContain('2 files · 1 KB');
  expect(englishMarkup).toContain('1 file · 0 B');
});

it('shows the library root as a slash', async () => {
  session.mockReturnValue({ updateProps: vi.fn().mockResolvedValue(true), result: Promise.resolve({ type: 'close' }) });
  request.mockResolvedValueOnce({ data: { id: 70, name: 'Win', parentId: 0, type: 'dir', libraryId: 3 } });
  request.mockResolvedValueOnce({ data: { byBucket: [] } });
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 70 }); });
  expect(renderSections(session.mock.calls[0][1].sections)[0].items).toContainEqual({ label: '位置', value: '/' });
});

it.each(['片段 01', '片段 01.mp3'])('resolves the full path for %s with only a viewer node ID', async name => {
  request.mockResolvedValueOnce({ data: { id: 73, parentId: 72, name, ext: 'mp3', type: 'file', libraryId: 3 } });
  request.mockResolvedValueOnce({ data: { id: 72, parentId: 71, name: '现场', type: 'dir', libraryId: 3 } });
  request.mockResolvedValueOnce({ data: { id: 71, parentId: 70, name: '音乐', type: 'dir', libraryId: 3 } });
  request.mockResolvedValueOnce({ data: { id: 70, parentId: 0, name: 'Win', type: 'dir', libraryId: 3 } });
  act(() => { view = create(createElement(Fixture)); });
  await act(async () => { await show({ id: 73 }); });
  const { sections }: NodePropertiesOverlayProps = open.mock.calls[0][1];
  expect(renderSections(sections)[0].items).toContainEqual({ label: '位置', value: '/音乐/现场/片段 01.mp3' });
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
  expect(renderStatistics(resolveFolderStatisticsValues({ status: 'ready', buckets: [], subfolderCount: 0 }))).toMatchObject({
    count: '0 个文件，0 个子文件夹', size: '0 B', distribution: { buckets: [], items: [] },
  });
  expect(distributionMarkup([])).toContain('此文件夹中没有文件');
  const partial = resolveFolderStatisticsValues({ status: 'ready', buckets: [
    { ...group, unknownSizeFileCount: 1 }, { provider: '', bucket: '', fileCount: 1, totalBytes: 0, unknownSizeFileCount: 1 },
  ] });
  expect(renderStatistics(partial)).toMatchObject({ count: '3 个文件', size: '无法计算' });
  const markup = distributionMarkup(partial.distribution.buckets!);
  for (const value of ['2 个文件 · 已知 1 KB（1 个大小未知）', '未记录存储位置', '1 个文件 · 大小未知', '部分文件大小未知']) {
    expect(markup).toContain(value);
  }
  expect(renderStatistics(resolveFolderStatisticsValues({ status: 'error' }))).toMatchObject({
    count: '统计暂不可用', size: '统计暂不可用', distribution: { message: '统计暂不可用' },
  });
});

it('counts subfolders even when the subtree contains no files', () => {
  const { count } = resolveFolderStatisticsValues({ status: 'ready', buckets: [], subfolderCount: 2 });
  expect(formatNodePropertyText(count, 'en-US', getTranslator('en-US'))).toBe('0 files, 2 subfolders');
});

it.each([{ byProvider: [] }, { byBucket: null }, { byBucket: [{ ...group, totalBytes: null }] },
  { byBucket: [{ ...group, unknownSizeFileCount: 3 }] }])('rejects unsupported and malformed payloads', async data => {
  request.mockResolvedValue({ data });
  await expect(getNodeBucketUsage(3, 71)).rejects.toThrow('存储分布数据异常');
});
