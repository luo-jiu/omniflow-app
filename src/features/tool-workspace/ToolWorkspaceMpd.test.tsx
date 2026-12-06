import type { ComponentProps } from 'react';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select';
import ToolWorkspaceMpd from './ToolWorkspaceMpd';
import MpdPlaylistWorkspace from './MpdPlaylistWorkspace';

vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button', Toast: {} }));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null, CompactActionSelect: () => null }));

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); });

const url = 'https://media.test/movie.mpd';

function sampleProps(): ComponentProps<typeof ToolWorkspaceMpd> {
  return {
    mpdRequest: { id: 1, kind: 'mpd-download',
      manifest: { baseUrl: url, hasDrm: false, representations: [], protections: [] },
      resource: { capturedAt: 1, id: 'manifest', kind: 'manifest', tabId: 'tab', source: 'network', url },
      plan: { hasDrm: false, headers: {}, manifestUrl: url, protections: [], durationSeconds: 63, representations: [
        { id: 'v1', contentType: 'video', segmentCount: 1, segments: [{ index: 0, url: 'https://media.test/video.m4s' }] },
        { id: 'a1', contentType: 'audio', segmentCount: 1, segments: [{ index: 0, url: 'https://media.test/audio.m4s' }] },
      ] } },
    mpdTaskStatus: { state: 'idle' }, savingMpd: false,
    videoRepresentationOptions: [{ label: '1080p', value: 'v1' }], selectedVideoRepresentationId: 'v1',
    audioRepresentationOptions: [{ label: 'English', value: 'a1' }], selectedAudioRepresentationId: 'a1',
    externalToolOptions: [{ label: 'aria2 RPC', key: 'aria2' }], onDispatchExternalTool: vi.fn(async () => {}),
    onSetSelectedAudioRepresentationId: vi.fn(), onSetSelectedVideoRepresentationId: vi.fn(),
  };
}

it('labels both DASH track selectors, keeps the empty audio choice, and dispatches tools only for HTTP resources', () => {
  const props = sampleProps();
  const content = () => <I18nProvider locale="en-US"><ToolWorkspaceMpd {...props} /></I18nProvider>;
  act(() => { view = create(content()); });
  const [video, audio] = view.root.findAllByType(CompactSelect);
  expect(view.root.findByProps({ id: video.props['aria-labelledby'] }).children).toEqual(['Video track']);
  expect(view.root.findByProps({ id: audio.props['aria-labelledby'] }).children).toEqual(['Audio track']);
  expect(audio.props.optionList[0]).toEqual({ label: 'No separate audio track', value: '' });
  audio.props.onChange('');
  expect(props.onSetSelectedAudioRepresentationId).toHaveBeenCalledWith('');
  const tool = view.root.findByType(CompactActionSelect);
  expect(tool.props.options).toEqual([{ label: 'aria2 RPC', value: 'aria2' }]);
  tool.props.onChoose('aria2');
  expect(props.onDispatchExternalTool).toHaveBeenCalledWith('aria2');
  props.mpdRequest = { ...props.mpdRequest, resource: { ...props.mpdRequest.resource, url: 'blob:https://media.test/0' } };
  act(() => view.update(content()));
  expect(view.root.findAllByType(CompactActionSelect)).toHaveLength(0);
});


it('shows track and execution details below the list and locks both selectors while saving', () => {
  const props = sampleProps();
  const content = () => <I18nProvider locale="zh-CN"><ToolWorkspaceMpd {...props} /></I18nProvider>;
  const headings = () => view.root.findAllByType('h3').map(heading => heading.children.join(''));
  act(() => { view = create(content()); });
  expect(headings()).toEqual(['基础信息', '分片清单']);
  expect(view.root.findAllByType('progress')).toHaveLength(0);
  props.savingMpd = true;
  props.mpdTaskStatus = { state: 'running', stage: 'preparing' };
  act(() => view.update(content()));
  expect(headings()).toEqual(['基础信息', '分片清单']);
  expect(view.root.findAllByType('progress')).toHaveLength(0);
  expect(view.root.findAllByType(CompactSelect).every(selector => selector.props.disabled)).toBe(true);
  props.mpdTaskStatus = { state: 'running', stage: 'merging', completedSegments: 4, totalSegments: 4 };
  act(() => view.update(content()));
  expect(view.root.findAllByType('progress')).toHaveLength(0);
  props.mpdTaskStatus = { state: 'error', error: 'Failed segment 2' };
  act(() => view.update(content()));
  expect(view.root.findByProps({ role: 'alert' }).children).toEqual(['Failed segment 2']);
});

it('explains why a DRM-protected or unsupported manifest cannot start a download', () => {
  const props = sampleProps();
  const request = props.mpdRequest;
  const content = () => <I18nProvider locale="en-US"><ToolWorkspaceMpd {...props} /></I18nProvider>;
  props.mpdRequest = { ...request, plan: { ...request.plan, hasDrm: true } };
  act(() => { view = create(content()); });
  expect(view.root.findByProps({ className: 'hls-error' }).children.join('')).toMatch(/DRM/);
  props.mpdRequest = { ...request, plan: { ...request.plan, unsupportedReasons: ['multi-period-not-expanded'] } };
  act(() => view.update(content()));
  expect(view.root.findByProps({ className: 'hls-error' }).children.join('')).toContain('segment format');
});

it('allows direct save for each supported collapsed playlist and disables only the protected or unsupported rows', () => {
  const { mpdRequest } = sampleProps();
  const requests = ['vod', 'protected', 'unsupported', 'audio'].map((name, id) => ({
    ...mpdRequest, id, resource: { ...mpdRequest.resource, id: name, name: name + '.mpd' },
    plan: { ...mpdRequest.plan, hasDrm: name === 'protected',
      unsupportedReasons: name === 'unsupported' ? ['multi-period-not-expanded'] : undefined,
      representations: mpdRequest.plan.representations.filter(track => name !== 'audio' || track.contentType === 'audio') },
  }));
  act(() => { view = create(<I18nProvider locale="en-US">
    <MpdPlaylistWorkspace requests={requests} visible activeKey={null} onSelect={vi.fn()} onRemove={vi.fn()}
      destination={{ kind: 'local', path: '/downloads' }} loadingDestination={false} createOutputTargetSnapshot={vi.fn()}
      externalTools={[]} onExternalTool={vi.fn()} />
  </I18nProvider>); });
  const rows = view.root.findAll(node => node.type === 'tr' && Boolean(node.props['data-mpd-key']));
  expect(rows.map(row => row.findByProps({ theme: 'light' }).props.disabled)).toEqual([false, true, true, false]);
  expect(view.root.findAllByType('progress')).toHaveLength(4);
  expect(view.root.findAllByType(CompactSelect)).toHaveLength(0);
});
