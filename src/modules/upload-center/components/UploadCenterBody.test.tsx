import type { PropsWithChildren } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

it('shows bytes and cancellation without a fictitious total or ETA until a stream reaches EOF', () => {
  const stream = task('clip.mp4', 'uploading', 40, 10);
  stream.meta = { ...stream.meta, streaming: true, fileSize: 0 };
  stream.progress.totalBytes = 0;
  vi.mocked(uploadManager.getTasks).mockReturnValue([stream]);
  act(() => { renderer = TestRenderer.create(<UploadCenterBody />); });
  expect(renderer.root.findAllByType('progress')).toHaveLength(0);
  expect(renderer.root.findByProps({ className: 'row-size' }).children).toEqual(['40 B']);
  expect(renderer.root.findByProps({ className: 'row-timing' }).children).toHaveLength(1);
  expect(renderer.root.findAllByType('button').some(button => button.children.includes('中断'))).toBe(true);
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
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('排队中');
  expect(renderer.root.findByProps({ 'aria-label': '删除记录' }).props.disabled).toBe(true);

  updateTasks([failed, task('b.png', 'paused', 50)], 'PAUSE');
  expect(renderer.root.findByType('progress').props.value).toBe(35);
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('已暂停');
  updateTasks([failed, task('b.png', 'success', 100)], 'SUCCESS');
  expect(renderer.root.findAllByType('progress')).toHaveLength(0);
  expect(renderer.root.findByProps({ className: 'status-tag' }).props.children).toBe('失败');
  expect(renderer.root.findAllByType('button').some(button => button.children.includes('重试'))).toBe(true);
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
