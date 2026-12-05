import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type {
  EmbeddedBrowserCapturedResource, EmbeddedBrowserResourceCaptureSnapshot, EmbeddedBrowserResourceStateChange,
} from '../types';
import EmbeddedBrowserResourcePanel from './EmbeddedBrowserResourcePanel';

vi.mock('@douyinfe/semi-ui', () => ({ Popover: 'div', Toast: {} }));

const tabId = 'fixture-tab';
let view: TestRenderer.ReactTestRenderer;

function resource(file: string, kind: EmbeddedBrowserCapturedResource['kind'] = 'media'): EmbeddedBrowserCapturedResource {
  return { id: file, tabId, capturedAt: 1, kind, source: 'network', ext: file.split('.').pop(), url: `https://fixture.test/${file}` };
}

async function mount(resources: EmbeddedBrowserCapturedResource[], captureMode: EmbeddedBrowserResourceCaptureSnapshot['captureMode']) {
  const setCaptureFeature = vi.fn();
  const onOpenMediaProcessing = vi.fn();
  let revision = 1;
  let notify: (change: EmbeddedBrowserResourceStateChange) => void;
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: vi.fn() },
    addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn(),
    electronEmbeddedBrowser: {
      listCapturedResources: async () => ({ status: 'active', tabId, revision, incarnation: 1, captureMode, resources }),
      onResourceStateChange: (listener: typeof notify) => { notify = listener; return () => {}; },
      listEnabledExternalTools: async () => [],
      getCatchToolkitState: async () => null,
      setCaptureFeature,
    },
  });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <EmbeddedBrowserResourcePanel activeTabId={tabId} onOpenMediaProcessing={onOpenMediaProcessing} />
    </I18nProvider>);
  });
  return {
    setCaptureFeature,
    onOpenMediaProcessing,
    receive(row: EmbeddedBrowserCapturedResource) {
      act(() => notify({ type: 'upsert', tabId, revision: ++revision, incarnation: 1, resources: [row] }));
    },
  };
}

function button(label: string) {
  return view.root.find(node => node.type === 'button' && (node.props['aria-label'] === label || node.children.includes(label)));
}

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it.each([true, false])('keeps list state and opens an existing buffer session without restarting it (recording=%s)', async recording => {
  const tracks: EmbeddedBrowserCapturedResource[] = recording ? [] : [
    { ...resource('buffer.mp4'), source: 'probe', resourceType: 'mse-stream', contentLength: 64 },
  ];
  const { setCaptureFeature } = await mount([resource('clip.mp4'), resource('poster.jpg', 'image'), ...tracks], recording ? 'network+buffered' : 'network');
  act(() => button('Filters and actions').props.onClick());
  const filter = () => view.root.findByProps({ className: 'resource-panel-filter-input' });
  const select = () => view.root.findByProps({ 'aria-label': 'Select clip.mp4' });
  const details = () => view.root.findByProps({ className: 'resource-card-details' });
  act(() => filter().props.onChange({ target: { value: 'clip' } }));
  act(() => select().props.onChange());
  act(() => details().props.onToggle({ currentTarget: { open: true } }));
  for (let visit = 0; visit < 2; visit++) {
    act(() => button(recording ? 'Buffer capture on' : 'Capture buffer').props.onClick());
    expect(button(recording ? 'Stop buffer capture' : 'Resume buffer capture')).toBeDefined();
    act(() => button('Back to resources').props.onClick());
    expect(button('Stop capture')).toBeDefined();
    expect(filter().props.value).toBe('clip');
    expect(view.root.findAllByProps({ 'aria-label': 'Select poster.jpg' })).toHaveLength(0);
    expect(select().props.checked).toBe(true);
    expect(details().props.open).toBe(true);
  }
  expect(setCaptureFeature).not.toHaveBeenCalled();
});

it('opens the processing workspace for two selected M4S tracks with the same generic content type', async () => {
  const tracks = ['43678044001-1-30232.m4s', '43678044001-1-100028.m4s'].map(file => ({
    ...resource(file), mimeType: 'application/octet-stream', resourceType: 'media', statusCode: 206,
  }));
  const { onOpenMediaProcessing } = await mount(tracks, 'network');
  act(() => view.root.findByProps({ 'aria-label': 'Select ' + tracks[1].id }).props.onChange());
  expect(button('Process selected').props.disabled).toBe(true);
  act(() => view.root.findByProps({ 'aria-label': 'Select ' + tracks[0].id }).props.onChange());
  expect(button('Process selected').props.disabled).toBe(false);
  expect(button('Merge selected').props.disabled).toBe(false);
  act(() => button('Process selected').props.onClick());
  expect(onOpenMediaProcessing).toHaveBeenCalledOnce();
  expect(onOpenMediaProcessing.mock.calls[0][0].map((item: EmbeddedBrowserCapturedResource) => item.id).sort())
    .toEqual(tracks.map(item => item.id).sort());
});

it('collapses existing segments when a playlist arrives, then respects a manual expansion as more results arrive', async () => {
  const { receive } = await mount([resource('first.m4s')], 'network');
  const expanded = () => button('Media segments').props['aria-expanded'];
  expect(expanded()).toBe(true);
  receive(resource('master.m3u8', 'manifest'));
  expect(expanded()).toBe(false);
  expect(view.root.findAllByProps({ 'aria-label': 'Select first.m4s' })).toHaveLength(0);
  act(() => button('Media segments').props.onClick());
  receive(resource('second.m4s'));
  receive(resource('alternate.m3u8', 'manifest'));
  expect(expanded()).toBe(true);
  expect(view.root.findByProps({ 'aria-label': 'Select second.m4s' })).toBeDefined();
});

it('shows distinct headings for short lists and preserves selection when one group is collapsed', async () => {
  const { receive } = await mount([resource('video.m4s'), resource('audio.m4s'), resource('512.png', 'image')], 'network');
  act(() => button('Filters and actions').props.onClick());
  const showImages = view.root.findAllByType('label').find(label => label.children.includes('Show webpage images'))!;
  act(() => showImages.findByType('input').props.onChange({ target: { checked: true } }));

  const groups = () => view.root.findAllByProps({ className: 'resource-section' });
  const heading = (group: TestRenderer.ReactTestInstance) => group.findByProps({ className: 'resource-section-disclosure' });
  const count = (group: TestRenderer.ReactTestInstance) => group.findByProps({ className: 'resource-section-count' }).children.join('');
  const [segments, images] = groups();
  expect(groups().map(group => heading(group).children.at(-1))).toEqual(['Media segments', 'Webpage images']);
  expect(groups().map(count)).toEqual(['2', '1']);
  const selectAudio = () => segments.findByProps({ 'aria-label': 'Select audio.m4s' });
  act(() => selectAudio().props.onChange());
  act(() => heading(segments).props.onClick());
  expect(segments.findAllByProps({ 'aria-label': 'Select audio.m4s' })).toHaveLength(0);
  expect(images.findByProps({ 'aria-label': 'Select 512.png' })).toBeDefined();
  act(() => heading(images).props.onClick());
  receive(resource('playing.gif', 'image'));
  expect(count(images)).toBe('2');
  expect(heading(images).props['aria-expanded']).toBe(false);
  act(() => heading(segments).props.onClick());
  expect(selectAudio().props.checked).toBe(true);
  expect(images.findAllByProps({ 'aria-label': 'Select playing.gif' })).toHaveLength(0);
});

it('keeps extension filter buttons in place when the number of matching resources changes', async () => {
  const { receive } = await mount([resource('clip.mp4'), resource('first.m4s')], 'network');
  act(() => button('Filters and actions').props.onClick());
  const toggle = view.root.findAllByType('label').find(label => label.children.includes('Filter this list'))!.findByType('input');
  act(() => toggle.props.onChange({ target: { checked: true } }));
  const options = () => view.root.findByProps({ className: 'resource-extension-filter' })
    .findAllByType('button').slice(1).map(option => option.children.join(''));
  expect(options()).toEqual(['mp4 1', 'm4s 1']);
  receive(resource('second.m4s'));
  expect(options()).toEqual(['mp4 1', 'm4s 2']);
});

it('toggles TS independently of hidden images in counts and bulk selection', async () => {
  const segments = Array.from({ length: 600 }, (_, i) => resource(`part-${i}.ts`));
  const { receive } = await mount(segments, 'network');
  const toggle = () => view.root.findByType('section').findAllByType('label')
    .find(label => label.children.includes('Show TS media'))!.findByType('input');
  expect(button('Show 600 hidden TS items')).toBeDefined();
  receive(resource('playlist.m3u8', 'manifest'));
  receive(resource('video.m4s'));
  receive(resource('poster.jpg', 'image'));
  act(() => button('Select all').props.onClick());
  const total = () => view.root.findByProps({ className: 'resource-bulk-summary' }).children.join('');
  expect(total()).toBe('2 selected');
  act(() => button('Filters and actions').props.onClick());
  act(() => toggle().props.onChange({ target: { checked: true } }));
  expect(toggle().props.checked).toBe(true);
  act(() => button('Select all 602').props.onClick());
  expect(total()).toBe('602 selected');
  act(() => toggle().props.onChange({ target: { checked: false } }));
  expect(total()).toBe('2 selected');
});

it('hides webpage images before pagination and selection, while keeping media with image-looking URLs', async () => {
  const images = Array.from({ length: 125 }, (_, i) => resource(`thumb-${i}.webp`, 'image'));
  const { receive } = await mount([...images, resource('chunk.ts')], 'network');
  expect(button('Show 125 hidden images')).toBeDefined();
  expect(button('Show 1 hidden TS item')).toBeDefined();
  receive({ ...resource('stream.png', 'manifest'), mimeType: 'application/vnd.apple.mpegurl' });
  receive({ ...resource('movie.webp'), mimeType: 'video/mp4' });
  receive(resource('sound.m4s'));
  const selected = () => view.root.findByProps({ className: 'resource-bulk-summary' }).children.join('');
  act(() => button('Select all').props.onClick());
  expect(selected()).toBe('3 selected');
  expect(view.root.findByProps({ 'aria-label': 'Select stream.png' })).toBeDefined();
  expect(view.root.findByProps({ 'aria-label': 'Select movie.webp' })).toBeDefined();
  expect(view.root.findAllByProps({ 'aria-label': 'Select thumb-0.webp' })).toHaveLength(0);
  act(() => button('Filters and actions').props.onClick());
  const imagesToggle = () => view.root.findAllByType('label')
    .find(label => label.children.includes('Show webpage images'))!.findByType('input');
  act(() => imagesToggle().props.onChange({ target: { checked: true } }));
  expect(window.localStorage.setItem).toHaveBeenCalledWith('embedded-browser:resource-show-images', 'true');
  act(() => button('Select all 128').props.onClick());
  expect(selected()).toBe('128 selected');
  act(() => imagesToggle().props.onChange({ target: { checked: false } }));
  expect(selected()).toBe('3 selected');
});

it('keeps ordinary and MIME-only playlists in the default optional filter, with preview and original save actions', async () => {
  const playlists = [
    resource('plain.m3u8', 'manifest'),
    ...['application/mpegurl', 'application/octet-stream-m3u8'].map((mimeType, index) => ({
      ...resource(`opaque-${index}`, 'manifest'), mimeType, ext: mimeType.split('/')[1],
      name: 'index.m3u8', contentLength: 4096, url: `https://fixture.test/${index ? '1080p' : '720p'}/play`,
    })),
  ];
  await mount([...playlists, resource('poster.jpg', 'image')], 'network');
  act(() => button('Filters and actions').props.onClick());
  const toggle = view.root.findAllByType('label').find(label => label.children.includes('Filter this list'))!.findByType('input');
  act(() => toggle.props.onChange({ target: { checked: true } }));
  expect(view.root.findByProps({ 'aria-label': 'Select plain.m3u8' })).toBeDefined();
  expect(view.root.findAllByProps({ 'aria-label': 'Select index.m3u8' })).toHaveLength(2);
  expect(view.root.findAllByType('button').some(b => b.children.join('') === 'm3u8 3')).toBe(true);
  expect(view.root.findAllByType('button').filter(b => b.children.includes('Preview'))).toHaveLength(3);
  expect(view.root.findAllByType('button').filter(b => b.children.includes('Save original playlist as…'))).toHaveLength(3);
  expect(view.root.findAllByProps({ 'aria-label': 'Select poster.jpg' })).toHaveLength(0);
});
