import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type { BrowserDownloadItem } from '../../downloads/types';
import type { EmbeddedBrowserHlsTaskProjection } from '../services/embedded-browser-resource.api';
import EmbeddedBrowserHlsDownloads from './EmbeddedBrowserHlsDownloads';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
const deliveries = vi.hoisted(() => ({
  getSnapshot: vi.fn<() => BrowserDownloadItem[]>(),
  subscribe: vi.fn<(listener: () => void) => () => void>(),
}));
vi.mock('../../workflows/captured-output-workflow-coordinator', () => ({ capturedOutputWorkflowCoordinator: deliveries }));

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const source: EmbeddedBrowserHlsTaskProjection = {
  tabId: 'a', requestId: 'hls-save-1', displayName: 'A.mp4', manifestUrl: 'https://fixture.test/a',
  mode: 'local-plan', stage: 'completed', revision: 1, status: 'success', outputPath: '/temporary/clip.mp4',
};

const delivery: BrowserDownloadItem = {
  capture: { kind: 'hls' }, status: 'importing',
  target: { id: 2, libraryId: 1, name: 'Videos', pathLabel: '/Videos' },
  download: { tabId: 'a', downloadId: 'hls-save-1', fileName: 'A.mp4', url: source.manifestUrl,
    state: 'progress', receivedBytes: 32, totalBytes: 0, streamReady: true },
};

async function showSnapshots(task = source) {
  vi.stubGlobal('window', { electronEmbeddedBrowser: {
    onHlsTask: () => () => {}, onHlsRetryReleased: () => () => {}, listHlsTaskSnapshots: async () => [task],
  } });
  await act(async () => {
    view = create(<I18nProvider locale="en-US">
      <EmbeddedBrowserHlsDownloads tabId="a" visible onCountChange={vi.fn()} onActivity={vi.fn()} />
    </I18nProvider>);
  });
}

it('keeps the task on screen when streaming switches to temporary files', async () => {
  let notify!: () => void;
  deliveries.subscribe.mockImplementation(listener => { notify = listener; return vi.fn(); });
  deliveries.getSnapshot.mockReturnValue([delivery]);
  await showSnapshots({ ...source, stage: 'downloading-fragments', status: 'running' });
  expect(view.root.findByType('small').children).toEqual(['Streaming to library']);
  deliveries.getSnapshot.mockReturnValue([{ ...delivery, status: 'downloading', capture: { kind: 'hls', fallback: true },
    download: { ...delivery.download, streamReady: false } }]);
  act(() => notify());
  expect(view.root.findByType('small').children).toEqual(['Using temporary files']);
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

it('observes one existing job from source completion through its actual library result', async () => {
  let notify!: () => void;
  const unsubscribe = vi.fn();
  deliveries.subscribe.mockImplementation(listener => { notify = listener; return unsubscribe; });
  deliveries.getSnapshot.mockReturnValue([delivery]);
  await showSnapshots();
  const label = () => view.root.findByType('small').children;
  expect(label()).toEqual(['Saving to library']);
  act(() => view.root.findByProps({ className: 'hls-task-summary' }).props.onClick());
  expect(view.root.findAllByType('p')).toHaveLength(0);
  const update = (state: Partial<BrowserDownloadItem>) => {
    deliveries.getSnapshot.mockReturnValue([{ ...delivery, ...state }]);
    act(() => notify());
  };
  update({ status: 'unavailable', unavailableFrom: 'unknown' });
  expect(label()).toEqual(['Save result unconfirmed']);
  expect(view.root.findByProps({ role: 'alert' })).toBeTruthy();
  update({ status: 'imported', nodeId: 44 });
  expect(label()).toEqual(['Saved to library']);
  expect(deliveries.subscribe).toHaveBeenCalledOnce();
  act(() => view.unmount());
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('keeps cancellation and upload failure separate from an encoder error', async () => {
  const notify = vi.fn();
  deliveries.subscribe.mockImplementation(listener => { notify.mockImplementation(listener); return () => {}; });
  deliveries.getSnapshot.mockReturnValue([{ ...delivery, status: 'cancelled' }]);
  await showSnapshots({ ...source, status: 'error', stage: 'error', canRetry: true });
  act(() => view.root.findByProps({ className: 'hls-task-summary' }).props.onClick());
  expect(view.root.findByType('small').children).toEqual(['Download canceled']);
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(view.root.findAllByType('button')).toHaveLength(1);
  deliveries.getSnapshot.mockReturnValue([{ ...delivery, status: 'failed' }]);
  act(() => { notify(); });
  expect(view.root.findByType('small').children).toEqual(['Couldn’t save to library']);
  expect(view.root.findAllByType('button')).toHaveLength(1);
});

it('leaves a standalone sidebar passive and does not borrow a receipt from another tab', async () => {
  deliveries.getSnapshot.mockReturnValue([{ ...delivery, status: 'imported', download: { ...delivery.download, tabId: 'b' } }]);
  await showSnapshots();
  expect(view.root.findByType('small').children).toEqual(['Downloaded']);
  expect(deliveries.subscribe).not.toHaveBeenCalled();
});

it('merges snapshots by revision, pages large jobs, filters failures and retries the owning job', async () => {
  deliveries.getSnapshot.mockReturnValue([]);
  const base: EmbeddedBrowserHlsTaskProjection = {
    tabId: 'a', requestId: 'hls-save-1', displayName: 'A.mp4', manifestUrl: 'https://fixture.test/a',
    mode: 'local-plan', stage: 'preparing', revision: 1, status: 'running',
  };
  let deliver!: (event: typeof base) => void;
  let hydrate!: (events: typeof base[]) => void;
  let release!: (event: { requestId: string; tabId: string }) => void;
  const retryHlsPlanFailed = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('window', { electronEmbeddedBrowser: {
    onHlsTask: (listener: typeof deliver) => { deliver = listener; return () => {}; },
    onHlsRetryReleased: (listener: typeof release) => { release = listener; return () => {}; },
    listHlsTaskSnapshots: () => new Promise<typeof base[]>(resolve => { hydrate = resolve; }),
    retryHlsPlanFailed,
  } });
  const onActivity = vi.fn();
  await act(async () => {
    view = create(<I18nProvider locale="en-US">
      <EmbeddedBrowserHlsDownloads tabId="a" visible onCountChange={vi.fn()} onActivity={onActivity} />
    </I18nProvider>);
  });
  await act(async () => {
    deliver({ ...base, tabId: 'b' });
    deliver({ ...base, requestId: 'hls-workspace' });
    deliver({ ...base, revision: 3, stage: 'error', status: 'error', canRetry: true,
      fragmentStates: '2'.repeat(99) + '3', completedFragments: 99, totalFragments: 100 });
    hydrate([base]);
  });
  expect(onActivity.mock.calls).toEqual([['a']]);
  const one = (name: string) => view.root.findByProps({ className: name });
  const segments = () => view.root.findAllByProps({ className: 'hls-fragment' });
  const button = (text: string) => view.root.findAllByType('button').find(item => item.children.includes(text));
  act(() => one('hls-task-summary').props.onClick());
  expect(segments()).toHaveLength(24);
  act(() => button('Failed segments (1)')!.props.onClick());
  expect(segments()).toHaveLength(1);
  expect(segments()[0].findAllByType('span')[0].children).toEqual(['Segment 100']);
  await act(async () => button('Retry failed segments')!.props.onClick());
  expect(retryHlsPlanFailed).toHaveBeenCalledWith('a', { requestId: 'hls-save-1' });
  act(() => release({ tabId: 'a', requestId: 'hls-save-1' }));
  expect(button('Retry failed segments')).toBeUndefined();
});
