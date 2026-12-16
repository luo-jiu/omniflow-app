import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { toBrowserDownloadDisplayItem } from './browser-download-display';
import { getTranslator } from '@/shared/i18n';
import { BrowserDownloadsButton, BrowserDownloadsPanel } from './BrowserDownloadsPanel';
import type { BrowserDownloadItem } from '../types';

function item(downloadId: string, status: BrowserDownloadItem['status'], extra?: Partial<BrowserDownloadItem>) {
  return {
    download: { downloadId, fileName: downloadId + '.mp4', receivedBytes: 256, totalBytes: 1024, url: 'https://example.test/file',
      state: status === 'downloading' ? 'progress' : 'completed' },
    status,
    ...extra,
  } satisfies BrowserDownloadItem;
}

let view: TestRenderer.ReactTestRenderer;
const noop = () => undefined;
const actions = {
  onChooseDirectory: vi.fn(), onClearTarget: vi.fn(), onSaveLocal: vi.fn(), onDiscard: vi.fn(), onCancel: vi.fn(),
  onRetryImport: vi.fn(), onRetryCapture: vi.fn(), onReveal: vi.fn(), onClose: vi.fn(),
};

afterEach(() => {
  act(() => view.unmount());
  vi.clearAllMocks();
});

function renderPanel(items: BrowserDownloadItem[]) {
  act(() => { view = TestRenderer.create(<BrowserDownloadsPanel items={items.map(toBrowserDownloadDisplayItem)} {...actions} />); });
}

function clickText(text: string) {
  const match = view.root.findAllByType('button').find(button => button.children[0] === text);
  if (!match) throw new Error('Missing button: ' + text);
  act(() => match.props.onClick());
}

it('shows measured fragment progress and retries the failed capture from the toolbar', () => {
  const capture = { kind: 'hls', totalFragments: 4, completedFragments: 2 } as const;
  renderPanel([
    item('segments', 'downloading', { capture: { ...capture, stage: 'downloading-fragments' } }),
    item('mux', 'downloading', { capture: { ...capture, stage: 'ffmpeg' } }),
    item('failed', 'failed', { capture: { ...capture, stage: 'error', canRetry: true }, error: 'HLS_FFMPEG_UNAVAILABLE' }),
  ]);
  const [segments, mux, failed] = view.root.findAllByType('li');
  expect(segments.findByType('progress').props.value).toBe(50);
  expect(segments.findByProps({ className: 'item-status' }).children.join('')).toMatch(/2\s*\/\s*4/);
  expect(mux.findByType('progress').props.value).toBeUndefined();
  expect(failed.findByProps({ className: 'error' }).children).toEqual([getTranslator()('capture.hls.needsFfmpeg')]);
  act(() => failed.findByProps({ className: 'text-action primary-action' }).props.onClick());
  expect(actions.onRetryCapture).toHaveBeenCalledWith('failed');
});

it('targets a specific download and only discards a staged file on the explicit action', () => {
  renderPanel([item('first', 'downloading'), item('second', 'pending')]);
  const rows = view.root.findAllByType('li');
  expect(rows[0].findByType('progress').props.value).toBe(25);
  act(() => rows[1].findByProps({ className: 'text-action primary-action' }).props.onClick());
  expect(actions.onChooseDirectory).toHaveBeenCalledWith('second');
  act(() => view.root.findByProps({ 'aria-label': '收起下载列表' }).props.onClick());
  expect(actions.onDiscard).not.toHaveBeenCalled();

  act(() => rows[1].findByProps({ title: '更多操作' }).props.onClick());
  clickText('另存到本机…');
  expect(actions.onSaveLocal).toHaveBeenCalledWith('second');
  act(() => rows[1].findByProps({ title: '更多操作' }).props.onClick());
  clickText('丢弃暂存文件');
  expect(actions.onDiscard).toHaveBeenCalledWith('second');
  act(() => rows[0].findByProps({ title: '更多操作' }).props.onClick());
  clickText('取消下载');
  expect(actions.onCancel).toHaveBeenCalledWith('first');
});

it('only offers cancellation for a live stream before commit and never offers to save a consumed body', () => {
  const live = item('clip', 'importing', { uploadPercent: 25, capture: { kind: 'file' } });
  const download = { ...live.download, streamReady: true, state: 'progress' as const };
  renderPanel([
    { ...live, download },
    { ...live, download: { ...download, downloadId: 'commit' }, committing: true },
    item('uncertain', 'unavailable', { unavailableFrom: 'unknown', error: 'reply lost' }),
  ]);
  const [active, committing, uncertain] = view.root.findAllByType('li');
  act(() => active.findByProps({ title: '更多操作' }).props.onClick());
  clickText('取消下载');
  expect(actions.onCancel).toHaveBeenCalledWith('clip');
  expect(committing.findAllByType('button')).toHaveLength(0);
  expect(uncertain.findByProps({ className: 'item-status' }).children[0]).toBe(getTranslator()('browser.download.status.unknown'));
  act(() => uncertain.findByProps({ title: '更多操作' }).props.onClick());
  expect(uncertain.findAllByType('button').map(button => button.children[0])).not.toContain('另存到本机…');
});

it('clears an early destination only while its download is still running', () => {
  const target = { libraryId: 9, id: 33, name: '视频', pathLabel: '/视频' };
  renderPanel([item('auto', 'downloading', { target }), item('manual', 'downloading'), item('done', 'pending', { target })]);
  const [auto, manual, done] = view.root.findAllByType('li');
  for (const row of [manual, done]) {
    act(() => row.findByProps({ title: '更多操作' }).props.onClick());
    expect(row.findAllByType('button').map(button => button.children[0])).not.toContain('取消自动存入');
  }
  act(() => auto.findByProps({ title: '更多操作' }).props.onClick());
  clickText('取消自动存入');
  expect(actions.onClearTarget).toHaveBeenCalledWith('auto');
  expect(actions.onCancel).not.toHaveBeenCalled();
  expect(actions.onDiscard).not.toHaveBeenCalled();
});

it('offers retry on a known upload failure and reveal on a successful node receipt', () => {
  const target = { libraryId: 9, id: 33, name: '视频', pathLabel: '/视频' };
  renderPanel([item('failed-import', 'import-failed', { target }), item('uncertain', 'unknown', { target }),
    item('success', 'imported', { target, nodeId: 66 })]);
  clickText('重试存入');
  expect(actions.onRetryImport).toHaveBeenCalledWith('failed-import');
  clickText('在目录树中显示');
  expect(actions.onReveal).toHaveBeenCalledWith('success');
  const uncertainRow = view.root.findAllByType('li')[1];
  expect(uncertainRow.findAllByProps({ className: 'text-action primary-action' })).toHaveLength(0);
  act(() => uncertainRow.findByProps({ title: '更多操作' }).props.onClick());
  clickText('另存到本机…');
  expect(actions.onSaveLocal).toHaveBeenCalledWith('uncertain');
});

it('shows measured bytes when size is unknown, and separate progress for import', () => {
  const nativeDownload = item('receiving', 'downloading');
  nativeDownload.download.totalBytes = 0;
  renderPanel([nativeDownload, item('upload', 'importing', { uploadPercent: 72 })]);
  const progress = view.root.findAllByType('progress');
  expect(progress[0].props.value).toBeUndefined();
  expect(progress[1].props.value).toBe(72);
  expect(JSON.stringify(view.toJSON())).toContain('正在下载 · 256 B');
  expect(JSON.stringify(view.toJSON())).toContain('正在存入资料库 · 72%');
});

it('indicates background activity without opening the panel', () => {
  const render = (items: BrowserDownloadItem[]) => <BrowserDownloadsButton open={false} items={items} onToggle={noop} />;
  act(() => { view = TestRenderer.create(render([item('first', 'downloading')])); });
  expect(view.root.findByType('button').props['aria-expanded']).toBe(false);
  expect(view.root.findByType('button').props['aria-haspopup']).toBe('dialog');
  expect(view.root.findByProps({ className: 'download-ring-value' }).props.strokeDasharray).toBe('25 100');
  act(() => view.update(render([item('first', 'pending')])));
  expect(view.root.findByType('button').props['aria-label']).toBe('下载列表，1 项待处理');
  expect(view.root.findByProps({ className: 'download-indicator' })).toBeDefined();
});

it('shows the staging deadline and only allows removing an expired record', () => {
  const pending = item('waiting', 'pending') as BrowserDownloadItem;
  pending.download.expiresAt = Date.UTC(2026, 10, 30, 1, 30);
  renderPanel([pending, item('old', 'expired'), item('missing', 'unavailable')]);
  expect(view.root.findByType('time').props.dateTime).toBe('2026-11-30T01:30:00.000Z');
  const oldRow = view.root.findAllByType('li')[1];
  expect(oldRow.findAllByProps({ className: 'text-action primary-action' })).toHaveLength(0);
  act(() => oldRow.findByProps({ title: '更多操作' }).props.onClick());
  clickText('移除记录');
  expect(actions.onDiscard).toHaveBeenCalledWith('old');
  const missingRow = view.root.findAllByType('li')[2];
  expect(missingRow.findAllByProps({ className: 'text-action primary-action' })).toHaveLength(0);
  act(() => missingRow.findByProps({ title: '更多操作' }).props.onClick());
  clickText('移除记录');
  expect(actions.onDiscard).toHaveBeenCalledWith('missing');
});

it('uses playlist progress in both the toolbar ring and panel for an unknown size import', () => {
  const row = item('film', 'importing') as BrowserDownloadItem;
  row.download.streamReady = true;
  row.download.totalBytes = 0;
  row.uploadPercent = 0;
  row.capture = { kind: 'hls', stage: 'downloading-fragments', totalFragments: 8, completedFragments: 3 };
  act(() => { view = TestRenderer.create(<BrowserDownloadsButton items={[row]} open={false} onToggle={vi.fn()} />); });
  expect(view.root.findByProps({ className: 'download-ring-value' }).props.strokeDasharray).toBe('37.5 100');
  act(() => view.unmount());
  renderPanel([row]);
  expect(view.root.findByType('progress').props.value).toBe(37.5);
  expect(view.root.findByProps({ className: 'item-status' }).children.join('')).toContain(getTranslator()('capture.downloads.streaming'));
});

it('shows a quiet fallback only until the local video starts finalizing', () => {
  const capture = { kind: 'hls', fallback: true, totalFragments: 4, completedFragments: 1 } as const;
  renderPanel([
    item('staging', 'downloading', { capture: { ...capture, stage: 'downloading-fragments' } }),
    item('finishing', 'downloading', { capture: { ...capture, stage: 'ffmpeg' } }),
  ]);
  const [staging, finishing] = view.root.findAllByProps({ className: 'item-status' });
  expect(staging.children.join('')).toContain(getTranslator()('capture.downloads.staging'));
  expect(staging.children.join('')).toMatch(/1\s*\/\s*4/);
  expect(finishing.children.join('')).toContain(getTranslator()('capture.downloads.finalizing'));
  expect(view.root.findAllByProps({ className: 'error' })).toHaveLength(0);
});

it('projects only display fields across the popup boundary', () => {
  const row = item('film', 'import-failed', {
    error: 'request failed: https://files.test/item?signed=example /tmp/private-source',
    target: { libraryId: 8, id: 9, name: '节选', pathLabel: '/视频/节选' },
  }) as BrowserDownloadItem;
  row.download.url = 'https://download.test/private-download?signed=example';
  row.download.pageUrl = 'https://origin.test/private-page?user=example';
  row.download.tempPath = '/tmp/private-source';
  row.download.tabId = 'source-tab';
  const display = toBrowserDownloadDisplayItem(row);
  expect(display.sourceHost).toBe('origin.test');
  expect(display.destination).toBe('/视频/节选');
  expect(display.errorKey).toBe('browser.download.error.importFailed');
  const serialized = JSON.stringify(display);
  for (const privateValue of ['private-', 'signed=', 'source-tab', 'libraryId', 'tempPath', 'download.test', 'nodeId']) {
    expect(serialized).not.toContain(privateValue);
  }
  renderPanel([row]);
  expect(view.root.findByProps({ className: 'error' }).children).toEqual([getTranslator()('browser.download.error.importFailed')]);
  expect(view.root.findByProps({ className: 'file-name' }).props.title).toBe('film.mp4\n来源：origin.test');
});

it('focuses the popup on open and handles Escape inside More before closing', () => {
  const focusClose = vi.fn();
  const focusMore = vi.fn();
  const file = toBrowserDownloadDisplayItem(item('file', 'pending'));
  act(() => {
    view = TestRenderer.create(<BrowserDownloadsPanel items={[file]} {...actions} />, {
      createNodeMock: node => node.type === 'button' && node.props['aria-label'] === '收起下载列表' ? { focus: focusClose } : null,
    });
  });
  expect(focusClose).toHaveBeenCalledOnce();
  act(() => view.root.findByProps({ title: '更多操作' }).props.onClick());
  const escape = () => {
    const dialog = view.root.findByType('section');
    act(() => dialog.props.onKeyDown({
      key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn(),
      currentTarget: { querySelector: () => ({ focus: focusMore }) },
    }));
  };
  escape();
  expect(actions.onClose).not.toHaveBeenCalled();
  expect(focusMore).toHaveBeenCalledOnce();
  escape();
  expect(actions.onClose).toHaveBeenCalledOnce();
});
