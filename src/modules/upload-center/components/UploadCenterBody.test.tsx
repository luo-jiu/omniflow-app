import type { PropsWithChildren } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TransferRow } from '@/modules/transfer-center/components/TransferList';
import { createUploadTask } from '@/modules/upload-center/model/upload-task.state-machine';
import type { UploadTask, UploadTaskEvent } from '@/modules/upload-center/model/upload-task.types';
import { uploadManager } from '@/utils/uploadManager';
import { I18nProvider } from '@/shared/i18n/react';
import UploadCenterBody from './UploadCenterBody';

vi.mock('@/utils/uploadManager', () => ({
  uploadManager: {
    getTasks: vi.fn(),
    getSummary: () => ({ total: 2, uploading: 0, queued: 0, failed: 0 }),
    subscribe: vi.fn(),
    formatSize: (bytes: number) => `${bytes} B`,
  },
}));

vi.mock('@douyinfe/semi-ui', () => ({
  Empty: ({ description }: { description: string }) => <p>{description}</p>,
  Button: ({ children }: PropsWithChildren) => <button>{children}</button>,
  Tag: ({ children }: PropsWithChildren) => <span>{children}</span>,
  Progress: ({ percent }: { percent: number }) => <progress max={100} value={percent} />,
}));

let renderer: TestRenderer.ReactTestRenderer;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.mocked(uploadManager.subscribe).mockReturnValue(() => {});
});

afterEach(() => {
  act(() => renderer.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function task(id: string, status: UploadTask['status'], uploadedBytes: number, speedBps = 0): UploadTask {
  const task = createUploadTask({
    id,
    meta: { fileName: id, relativePath: `photos/${id}`, fileSize: 100, libraryId: 3, parentId: 7 },
  });
  return {
    ...task,
    status,
    progress: { ...task.progress, uploadedBytes, speedBps },
    error: status === 'failed' ? { message: 'failed', retriable: true } : null,
  };
}

function updateTasks(tasks: UploadTask[], reason: UploadTaskEvent['type']) {
  vi.mocked(uploadManager.getTasks).mockReturnValue(tasks);
  act(() => {
    const notify = vi.mocked(uploadManager.subscribe).mock.calls[0][0];
    notify({ type: 'task', reason, task: tasks[tasks.length - 1], summary: uploadManager.getSummary() });
    vi.runOnlyPendingTimers();
  });
}

it('keeps single-file details available when the inline row hides secondary columns', () => {
  const file = task('clip.mkv', 'uploading', 40, 10);
  file.meta.relativePath = file.id;
  vi.mocked(uploadManager.getTasks).mockReturnValue([file]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(renderer.root.findByProps({ 'data-single-line': true })).toBeTruthy();
  expect(renderer.root.findAllByProps({ className: 'row-count' })).toHaveLength(0);
  const details = renderer.root.findByProps({ className: 'task-info' }).props.title;
  expect(details).toContain('clip.mkv');
  expect(details).toContain('40 B / 100 B');
  expect(details).toContain('10 B/s');
  expect(details).toContain('剩余 6s');
  expect(renderer.root.findByType('article').props['aria-description']).toBe(details);
});

it('shows bytes and cancellation without a fictitious total or ETA until a stream reaches EOF', () => {
  const stream = task('clip.mp4', 'uploading', 40, 10);
  stream.meta = { ...stream.meta, streaming: true, fileSize: 0 };
  stream.progress.totalBytes = 0;
  vi.mocked(uploadManager.getTasks).mockReturnValue([stream]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(renderer.root.findAllByType('progress')).toHaveLength(0);
  expect(renderer.root.findByProps({ className: 'row-size' }).children).toEqual(['40 B']);
  expect(renderer.root.findByProps({ className: 'row-timing' }).children).toHaveLength(1);
  expect(renderer.root.findByProps({ 'aria-label': '中断' }).type).toBe('button');
  updateTasks([task('clip.mp4', 'success', 100)], 'SUCCESS');
  expect(renderer.root.findByProps({ className: 'row-size' }).children).toEqual(['100 B']);
});

it.each(['success', 'failed', 'canceled'] as const)('removes live transfer details once a task is %s', status => {
  vi.mocked(uploadManager.getTasks).mockReturnValue([task('photo.png', 'uploading', 40, 10)]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(renderer.root.findByType('progress').props.value).toBe(40);
  expect(renderer.root.findByProps({ className: 'row-timing' }).children).toHaveLength(2);

  const reasons = { success: 'SUCCESS', failed: 'FAIL', canceled: 'CANCEL' } as const;
  updateTasks([task('photo.png', status, status === 'success' ? 100 : 40)], reasons[status]);
  expect(renderer.root.findAllByType('progress')).toHaveLength(0);
  expect(renderer.root.findAllByProps({ className: 'row-timing' })).toHaveLength(0);
  expect(renderer.root.findByProps({ className: 'row-size' }).children)
    .toEqual([status === 'success' ? '100 B' : '40 B / 100 B']);
  expect(renderer.root.findByProps({ 'aria-label': '删除记录' }).props.disabled).toBe(false);
});

it('keeps progress for unfinished siblings of a failed upload until the folder settles', () => {
  const failed = task('a.png', 'failed', 20);
  vi.mocked(uploadManager.getTasks).mockReturnValue([failed, task('b.png', 'queued', 0)]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(renderer.root.findByType('progress').props.value).toBe(10);
  expect(renderer.root.findByProps({ className: 'error-count' }).children).toEqual(['失败 1 个']);
  expect(renderer.root.findByProps({ className: 'error' }).children.join('')).toContain('photos/a.png');
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('排队中');
  expect(renderer.root.findByProps({ 'aria-label': '删除记录' }).props.disabled).toBe(true);

  updateTasks([failed, task('b.png', 'paused', 50)], 'PAUSE');
  expect(renderer.root.findByType('progress').props.value).toBe(35);
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('已暂停');
  updateTasks([failed, task('b.png', 'success', 100)], 'SUCCESS');
  expect(renderer.root.findAllByType('progress')).toHaveLength(0);
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('失败');
  expect(renderer.root.findByProps({ 'aria-label': '重试' }).type).toBe('button');
});

it('renders English zero, one, and two uploads while preserving their task state', () => {
  const failed = task('文件.png', 'failed', 20);
  vi.mocked(uploadManager.getTasks).mockReturnValue([]);
  act(() => { renderer = TestRenderer.create(<I18nProvider locale="en-US"><UploadCenterBody /></I18nProvider>); });
  expect(renderer.root.findByType('p').children).toEqual(['No uploads yet']);

  updateTasks([failed], 'FAIL');
  expect(renderer.root.findByProps({ className: 'row-count' }).children).toEqual(['1 item']);
  updateTasks([failed, task('恢复.md', 'queued', 0)], 'RETRY');
  expect(renderer.root.findByProps({ className: 'row-count' }).children).toEqual(['2 items']);
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('Queued');
  expect(renderer.root.findByProps({ 'aria-label': 'Clear record' }).props.disabled).toBe(true);
});

function toggleFolder(name: string) {
  act(() => renderer.root.findByProps({ 'aria-label': name }).props.onClick());
}

function treeRows() {
  return renderer.root.findAllByProps({ className: 'tree-row' }).map(row => [
    row.findByProps({ className: 'tree-name' }).props.title,
    ...row.findByProps({ className: 'tree-meta' }).findAllByType('span').map(span => span.children.join('')),
  ]);
}

it('keeps the first name and counts repeated paths when a fallback file also appears in a folder', () => {
  const tasks = ['photos', 'photos/d/a', 'photos\\d//a'].map((path, i) => {
    const item = task(String(i), 'queued', 0);
    item.meta = { ...item.meta, relativePath: path, fileName: i === 0 ? 'd/a' : 'a' };
    return item;
  });
  vi.mocked(uploadManager.getTasks).mockReturnValue(tasks);
  act(() => { renderer = TestRenderer.create(<I18nProvider locale="en-US"><UploadCenterBody /></I18nProvider>); });
  toggleFolder('photos');
  const folder = ['d', '2 items', '200 B'];
  const file = ['d/a', '3 items', '300 B'];
  expect(treeRows()).toEqual([folder, file]);
  toggleFolder('d');
  expect(treeRows()).toEqual([folder, file, file]);
});

it('preserves folder priority, natural order and stable ties after collapsing and reopening', () => {
  const tasks = ['d/项目10', 'd/项目2', 'd/项目02', 'd/a10', 'd/inner/child', 'd/A2', 'd/a02'].map(id => task(id, 'queued', 0));
  vi.mocked(uploadManager.getTasks).mockReturnValue(tasks);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  toggleFolder('photos');
  const names = () => treeRows().map(([name]) => name);
  expect(names()).toEqual(['d']);
  toggleFolder('d');
  const expected = ['d', 'inner', '项目2', '项目02', '项目10', 'A2', 'a02', 'a10'];
  expect(names()).toEqual(expected);
  toggleFolder('d');
  expect(names()).toEqual(['d']);
  toggleFolder('d');
  expect(names()).toEqual(expected);
});

it('reports an uncertain receipt without exposing internal details or suggesting a second upload', () => {
  const failed = task('a.png', 'failed', 100);
  failed.error = { code: 'commit_unknown', message: 'timeout https://example.invalid/object?token=fixture', retriable: false };
  vi.mocked(uploadManager.getTasks).mockReturnValue([failed]);
  act(() => { renderer = TestRenderer.create(<I18nProvider locale="en-US"><UploadCenterBody /></I18nProvider>); });
  expect(renderer.root.findByProps({ className: 'error' }).children.join('')).toContain('Check the destination folder first.');
  expect(JSON.stringify(renderer.toJSON())).not.toContain('token=fixture');
  expect(renderer.root.findAllByProps({ 'aria-label': 'Retry' })).toHaveLength(0);
});

it('keeps the newest groups first across alternating progress, completion and remounts', () => {
  const first = task('one.mkv', 'uploading', 10);
  const second = task('two.mkv', 'uploading', 5);
  for (const item of [first, second]) {
    item.meta.relativePath = item.id;
    item.createdAt = 100;
    item.updatedAt = 100;
  }
  const names = () => renderer.root.findAllByType(TransferRow).map(row => row.props.name);
  vi.mocked(uploadManager.getTasks).mockReturnValue([first, second]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(names()).toEqual(['two.mkv', 'one.mkv']);

  const advanced = { ...first, updatedAt: 101, progress: { ...first.progress, uploadedBytes: 30 } };
  updateTasks([advanced, second], 'PROGRESS');
  expect(names()).toEqual(['two.mkv', 'one.mkv']);
  const next = { ...second, updatedAt: 102, progress: { ...second.progress, uploadedBytes: 15 } };
  updateTasks([advanced, next], 'PROGRESS');
  expect(names()).toEqual(['two.mkv', 'one.mkv']);
  updateTasks([{ ...advanced, updatedAt: 103, status: 'success' }, next], 'SUCCESS');
  expect(names()).toEqual(['two.mkv', 'one.mkv']);
  act(() => renderer.unmount());
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(names()).toEqual(['two.mkv', 'one.mkv']);
});

it('places new groups at the top without moving a folder when another chunk arrives', () => {
  const folder = task('a.jpg', 'uploading', 20);
  const video = task('clip.mkv', 'uploading', 10);
  video.meta.relativePath = video.id;
  const names = () => renderer.root.findAllByType(TransferRow).map(row => row.props.name);
  vi.mocked(uploadManager.getTasks).mockReturnValue([folder]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  updateTasks([folder, video], 'START');
  expect(names()).toEqual(['clip.mkv', 'photos']);
  updateTasks([folder, video, task('b.jpg', 'queued', 0)], 'START');
  expect(names()).toEqual(['clip.mkv', 'photos']);
});
