import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type { EmbeddedBrowserHlsTaskProjection } from '../services/embedded-browser-resource.api';
import EmbeddedBrowserHlsDownloads from './EmbeddedBrowserHlsDownloads';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.unstubAllGlobals(); });

it('merges snapshots by revision, pages large jobs, filters failures and retries the owning job', async () => {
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
