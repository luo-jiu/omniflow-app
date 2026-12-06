import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { createCatchToolkitState } from '../../../../../electron/service/embedded-browser/cat-catch-port/deep-search/toolkit-state';
import type { EmbeddedBrowserCapturedResource, EmbeddedBrowserCatchToolkitState } from '../types';
import CapturedBufferTrackGroup from './CapturedBufferTrackGroup';
import EmbeddedBrowserCatchToolkitCard from './EmbeddedBrowserCatchToolkitCard';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: vi.fn(), error: vi.fn() } }));

let view: TestRenderer.ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it('keeps local and library outputs separate and requires a choice between alternate audio tracks', () => {
  const video: EmbeddedBrowserCapturedResource = {
    id: 'video', tabId: 'tab', kind: 'media', source: 'probe', resourceType: 'mse-stream',
    url: 'mse:video', capturedAt: 0, contentLength: 4096, mseGroupId: 'player', streamType: 'video',
  };
  const audio: EmbeddedBrowserCapturedResource = { ...video, id: 'audio', streamType: 'audio' };
  const alternative = { ...audio, id: 'alt' };
  const local = vi.fn();
  const library = vi.fn();
  function render(items: EmbeddedBrowserCapturedResource[]) {
    return <I18nProvider locale="en-US"><CapturedBufferTrackGroup
      section={{ key: 'player', title: 'capture.section.playable.title', items }}
      disabled={false} lastSegmentOnly={false} onSave={local} onSaveToLibrary={library}
    /></I18nProvider>;
  }
  act(() => { view = TestRenderer.create(render([audio])); });
  const outputs = () => view.root.findByProps({ className: 'resource-track-destinations' }).findAllByType('button');
  act(() => outputs()[0].props.onClick());
  expect(library).toHaveBeenLastCalledWith('audio', undefined);
  expect(local).not.toHaveBeenCalled();
  act(() => view.update(render([video, audio, alternative])));
  expect(outputs().map(button => button.props.disabled)).toEqual([true, true]);
  const choices = view.root.findAllByProps({ type: 'radio' });
  expect(choices[0].props['aria-label']).not.toEqual(choices[1].props['aria-label']);
  act(() => view.root.findAllByProps({ type: 'radio' })[1].props.onChange());
  expect(outputs().map(button => button.props.disabled)).toEqual([false, false]);
  act(() => outputs()[0].props.onClick());
  expect(library).toHaveBeenLastCalledWith('video', 'alt');
  act(() => outputs()[1].props.onClick());
  expect(local).toHaveBeenCalledOnce();
  expect(local).toHaveBeenCalledWith('video', 'alt');
});

it.each([
  { locale: 'zh-CN' as const, progress: '分片 1/2' },
  { locale: 'en-US' as const, progress: 'Segments 1/2' },
])('shows the YouTube format and progress and enables saving when complete in $locale', ({ locale, progress }) => {
  const track: EmbeddedBrowserCapturedResource = {
    id: 'ump', tabId: 'tab', kind: 'media', source: 'probe', resourceType: 'mse-stream', streamType: 'video',
    url: 'mse://capturing/ump-video', capturedAt: 1, contentLength: 8192, mseGroupId: 'video-a',
    ump: { itag: 397, received: 1, total: 2 },
  };
  const save = vi.fn();
  function render(item: EmbeddedBrowserCapturedResource) {
    return <I18nProvider locale={locale}><CapturedBufferTrackGroup
      section={{ key: 'ump-video', title: 'capture.section.playable.title', items: [item] }}
      disabled={false} lastSegmentOnly={false} onSave={save}
    /></I18nProvider>;
  }
  act(() => { view = TestRenderer.create(render(track)); });
  const output = () => view.root.findByProps({ className: 'resource-track-destinations' }).findByType('button');
  expect(JSON.stringify(view.toJSON())).toContain('YouTube');
  expect(JSON.stringify(view.toJSON())).toContain(progress);
  expect(output().props.disabled).toBe(true);
  act(() => view.update(render({ ...track, mseComplete: true, ump: { itag: 397, received: 2, total: 2 } })));
  expect(output().props.disabled).toBe(false);
  act(() => output().props.onClick());
  expect(save).toHaveBeenCalledWith('ump', undefined);
});

function toolkitState(): EmbeddedBrowserCatchToolkitState {
  return {
    ...createCatchToolkitState().getState(),
    audioResourceKey: '', audioSizeBytes: 0, capturedMediaSizeBytes: 500,
    currentFileName: 'episode', isCaptureComplete: false, primaryResourceKey: '',
    streamCount: 1, videoResourceKey: 'mse-stream:1', videoSizeBytes: 500,
    playerCandidateCount: 2, playerTargetStatus: 'idle',
    diagnostics: { appendBufferCount: 1, frameUrl: '', hookErrors: 0, installedAt: 1, lastAppendAt: 1,
      lastError: '', mediaSourceAvailable: true, mediaSourceHooked: true, sourceBufferCount: 1 },
  };
}

it.each([
  { locale: 'en-US' as const, heading: 'Buffer write failure', reason: 'This track reached its capture limit.' },
  { locale: 'zh-CN' as const, heading: '缓存写入失败', reason: '这条轨道已达到单轨暂存上限。' },
])('keeps write failures visible and incomplete tracks out of exports in $locale', async ({ locale, heading, reason }) => {
  const getCatchToolkitState = vi.fn(async () => ({
    ...toolkitState(), capturedMediaSizeBytes: 1_693_363, isCaptureComplete: true,
  }));
  vi.stubGlobal('window', { setInterval: vi.fn(), clearInterval: vi.fn(), electronEmbeddedBrowser: { getCatchToolkitState } });
  const video: EmbeddedBrowserCapturedResource = { id: 'v', tabId: 'tab-a', kind: 'media', source: 'probe',
    resourceType: 'mse-stream', url: 'mse:v', capturedAt: 1, mseGroupId: 'player', streamType: 'video',
    contentLength: 524_288, mseComplete: false, mseWriteFailure: { code: 'MSE_SPOOL_TRACK_LIMIT', writtenBytes: 524_288 } };
  const audio: EmbeddedBrowserCapturedResource = { ...video, id: 'a', url: 'mse:a', streamType: 'audio', contentLength: 1024,
    mseComplete: true, mseWriteFailure: undefined };
  const render = (items: EmbeddedBrowserCapturedResource[]) => <I18nProvider locale={locale}>
    <EmbeddedBrowserCatchToolkitCard active disabled={false} resources={items} tabId="tab-a" onSaveToLibrary={vi.fn()} />
  </I18nProvider>;
  const staging = { ...video, mseWriteFailure: undefined };
  await act(async () => { view = TestRenderer.create(render([staging, audio])); });
  const header = () => view.root.findByType('header');
  expect(header().props.className).not.toContain('is-complete');
  await act(async () => { view.update(render([video, audio])); });
  expect(header().findByProps({ className: 'resource-toolkit-status' }).children).toContain(heading);
  expect(header().findByType('strong').children).toEqual(['513 KB']);
  const rows = view.root.findAllByType('li');
  expect(rows[0].findByProps({ role: 'alert' }).children).toEqual([reason]);
  expect(rows[0].findAllByType('button').every(button => button.props.disabled)).toBe(true);
  expect(rows[1].findAllByType('button').every(button => !button.props.disabled)).toBe(true);
  const destinations = () => view.root.findByProps({ className: 'resource-track-destinations' }).findAllByType('button');
  expect(destinations().map(button => button.props.disabled)).toEqual([true, true]);
  await act(async () => { view.update(render([{ ...video, contentLength: 0, mseWriteFailure: { code: 'MSE_SPOOL_TRACK_LIMIT', writtenBytes: 0 } }])); });
  expect(header().findByType('strong').children.join('')).toMatch(/^0\D/);
  expect(view.root.findByProps({ className: 'resource-list-select' }).props.disabled).toBeFalsy();
  expect(destinations().map(button => button.props.disabled)).toEqual([true, true]);
  await act(async () => { view.update(render([audio])); });
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(destinations().map(button => button.props.disabled)).toEqual([false, false]);
});

it.each(['before', 'after'])('loads playback preferences when a missing-probe reply arrives %s the first track', async order => {
  const ready = { ...toolkitState(), autoSeekToBufferedEnd: true };
  const missing = toolkitState();
  missing.diagnostics.installedAt = 0;
  let finishActivation!: (value: EmbeddedBrowserCatchToolkitState) => void;
  const getCatchToolkitState = vi.fn()
    .mockResolvedValueOnce(toolkitState())
    .mockImplementationOnce(() => new Promise(resolve => { finishActivation = resolve; }))
    .mockResolvedValueOnce(ready);
  vi.stubGlobal('window', { setInterval: vi.fn(), clearInterval: vi.fn(), electronEmbeddedBrowser: { getCatchToolkitState } });
  const track: EmbeddedBrowserCapturedResource = { id: 'v', tabId: 'tab-a', kind: 'media', source: 'probe',
    resourceType: 'mse-stream', url: 'mse:v', capturedAt: 1, mseGroupId: 'player', streamType: 'video' };
  const render = (active: boolean, resources: EmbeddedBrowserCapturedResource[]) => <I18nProvider locale="en-US">
    <EmbeddedBrowserCatchToolkitCard active={active} disabled={false} resources={resources} tabId="tab-a" />
  </I18nProvider>;
  const seek = () => view.root.findAll(node => node.type === 'label' &&
    node.findAll(child => child.type === 'span' && child.children.includes('Skip ahead through buffered media')).length > 0);
  await act(async () => { view = TestRenderer.create(render(false, [])); });
  await act(async () => { view.update(render(true, [])); });
  expect(seek()).toHaveLength(0);
  expect(getCatchToolkitState).toHaveBeenCalledTimes(2);
  if (order === 'before') {
    await act(async () => { finishActivation(missing); });
    expect(seek()).toHaveLength(0);
  }
  await act(async () => { view.update(render(true, [track])); });
  expect(seek()[0].findByType('input').props.checked).toBe(true);
  if (order === 'after') await act(async () => { finishActivation(missing); });
  await act(async () => { view.update(render(true, [{ ...track, contentLength: 8000 }])); });
  expect(seek()[0].findByType('input').props.checked).toBe(true);
  expect(getCatchToolkitState).toHaveBeenCalledTimes(3);
});

it('guides player selection, respects a mute opt-out, and only confirms clearing the buffer', async () => {
  let state = toolkitState();
  let poll!: () => Promise<void>;
  const bridge = {
    getCatchToolkitState: vi.fn(async () => state),
    updateCatchToolkitState: vi.fn(async (_tab: string, change: Partial<EmbeddedBrowserCatchToolkitState>) => {
      state = { ...state, ...change };
      if (change.autoSeekToBufferedEnd) state.playerTargetStatus = 'picking';
      return state;
    }),
    pickCatchMediaPlayer: vi.fn(async (_tab: string, picking: boolean) => { state = { ...state, playerTargetStatus: picking ? 'picking' : 'released' }; return true; }),
    restartCatchMediaCapture: vi.fn(async () => true), clearCatchMediaCache: vi.fn(async () => true),
  };
  vi.stubGlobal('window', {
    setInterval: (update: typeof poll) => { poll = update; return 1; }, clearInterval: vi.fn(),
    electronEmbeddedBrowser: bridge,
  });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <EmbeddedBrowserCatchToolkitCard active disabled={false} resources={[]} tabId="tab-a" />
    </I18nProvider>);
  });
  const button = (label: string) => view.root.findByProps({ children: label, type: 'button' });
  const toggle = (text: string) => view.root.find(node => node.type === 'label' &&
    node.findAll(child => child.type === 'span' && child.children.includes(text)).length === 1).findByType('input');
  const click = async (label: string) => { await act(async () => { button(label).props.onClick(); }); };
  expect(button('Play from start').props.disabled).toBe(true);
  expect(toggle('Export only the last segment').props.checked).toBe(false);
  await act(async () => { toggle('Skip ahead through buffered media').props.onChange({ target: { checked: true } }); });
  expect(view.root.findByProps({ role: 'status' }).children).toEqual(['Click the player you want to control on the page.']);
  expect(toggle('Mute the player while skipping ahead').props.checked).toBe(true);

  let finishOldPoll!: (old: EmbeddedBrowserCatchToolkitState) => void;
  const old = state;
  bridge.getCatchToolkitState.mockImplementationOnce(() => new Promise(resolve => { finishOldPoll = resolve; }));
  poll();
  await act(async () => { toggle('Mute the player while skipping ahead').props.onChange({ target: { checked: false } }); });
  await act(async () => { finishOldPoll(old); });
  expect(toggle('Mute the player while skipping ahead').props.checked).toBe(false);
  state = { ...state, playerTargetStatus: 'locked' };
  await act(async () => { poll(); });
  await click('Play from start');
  expect(bridge.restartCatchMediaCapture).toHaveBeenCalledWith('tab-a');
  expect(bridge.clearCatchMediaCache).not.toHaveBeenCalled();
  await click('Change player');
  expect(bridge.pickCatchMediaPlayer).toHaveBeenCalledWith('tab-a', true);
  await click('Cancel selection');
  expect(bridge.pickCatchMediaPlayer).toHaveBeenCalledWith('tab-a', false);
  expect(view.root.findByProps({ role: 'status' }).children).toEqual(['Player control stopped. Choose a player to continue.']);
  expect(button('Play from start').props.disabled).toBe(true);
  await click('Clear page buffer');
  expect(view.root.findByProps({ className: 'resource-toolkit-confirm' })).toBeDefined();
  expect(bridge.clearCatchMediaCache).not.toHaveBeenCalled();
  const rules = view.root.findAllByProps({ className: 'resource-toolkit-input' });
  act(() => {
    rules[0].props.onChange({ target: { value: 'episode' } });
    rules[1].props.onChange({ target: { value: 'h1' } });
    rules[2].props.onChange({ target: { value: 'ep(.*)' } });
  });
  await click('Apply rules');
  expect(bridge.updateCatchToolkitState).toHaveBeenLastCalledWith('tab-a', {
    manualFileName: 'episode', selectorRule: 'h1', regexRule: 'ep(.*)',
  });
  await click('Clear rules');
  expect(rules.map(rule => rule.props.value)).toEqual(['', '', '']);
});
