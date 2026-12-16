import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type {
  EmbeddedBrowserCapturedResource, EmbeddedBrowserResourceCaptureSnapshot, EmbeddedBrowserResourceStateChange,
} from '../types';
import EmbeddedBrowserResourcePanel from './EmbeddedBrowserResourcePanel';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';
import BrowserLibraryPicker from '@/features/embedded-browser/components/BrowserLibraryPicker';
import * as actions from '../services/embedded-browser-resource-panel-actions';
import * as manifests from '../services/embedded-browser-resource-manifest-actions';

vi.mock('@/features/embedded-browser/components/BrowserLibraryPicker', () => ({ default: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Popover: 'div', Select: () => null, Toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));

const tabId = 'fixture-tab';
let view: TestRenderer.ReactTestRenderer;

function resource(file: string, kind: EmbeddedBrowserCapturedResource['kind'] = 'media'): EmbeddedBrowserCapturedResource {
  return { id: file, tabId, capturedAt: 1, kind, source: 'network', ext: file.split('.').pop(), url: `https://fixture.test/${file}` };
}

async function mount(resources: EmbeddedBrowserCapturedResource[], captureMode: EmbeddedBrowserResourceCaptureSnapshot['captureMode'], preferences: Record<string, string> = {}, owner?: string) {
  const setCaptureFeature = vi.fn();
  const reloadWithDeepSearch = vi.fn().mockResolvedValue('reloaded');
  const inspectCapturedResource = vi.fn().mockResolvedValue({ body: '', status: 404 });
  const cancelCapturedResourcePreview = vi.fn().mockResolvedValue(1);
  const onOpenMediaProcessing = vi.fn();
  const onOpenHlsDownloadWorkspace = vi.fn();
  const onOpenMpdDownloadWorkspace = vi.fn();
  let revision = 1;
  let notify: (change: EmbeddedBrowserResourceStateChange) => void;
  vi.stubGlobal('window', {
    localStorage: { getItem: (key: string) => preferences[key] ?? null, setItem: vi.fn() },
    addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn(),
    electronEmbeddedBrowser: {
      listCapturedResources: async (id: string) => ({ status: 'active', tabId: id, revision, incarnation: 1, captureMode,
        resources: resources.filter(row => row.tabId === id) }),
      onResourceStateChange: (listener: typeof notify) => { notify = listener; return () => {}; },
      listEnabledExternalTools: async () => [],
      getCatchToolkitState: async () => null,
      clearCacheAndReload: vi.fn(), resetPageStorageAndReload: vi.fn(), clearCapturedResources: vi.fn(),
      setCaptureFeature, reloadWithDeepSearch, inspectCapturedResource, cancelCapturedResourcePreview,
    },
  });
  const panel = (id: string) => (
    <I18nProvider locale="en-US">
      <EmbeddedBrowserResourcePanel libraryId={3} savePreferenceKey={owner} activeTabId={id} currentPageUrl="https://fixture.test/" onOpenMediaProcessing={onOpenMediaProcessing}
        onOpenHlsDownloadWorkspace={onOpenHlsDownloadWorkspace} onOpenMpdDownloadWorkspace={onOpenMpdDownloadWorkspace} />
    </I18nProvider>
  );
  await act(async () => { view = TestRenderer.create(panel(tabId)); });
  return {
    inspectCapturedResource,
    setCaptureFeature,
    reloadWithDeepSearch,
    onOpenMediaProcessing,
    onOpenHlsDownloadWorkspace,
    onOpenMpdDownloadWorkspace,
    switchTab: (id: string) => act(async () => { view.update(panel(id)); }),
    players(inventory: NonNullable<EmbeddedBrowserResourceCaptureSnapshot['playerInventory']>) {
      act(() => notify({ type: 'upsert', tabId, revision: ++revision, incarnation: 1, playerInventory: inventory, resources: [] }));
    },
    receive(row: EmbeddedBrowserCapturedResource) {
      act(() => notify({ type: 'upsert', tabId, revision: ++revision, incarnation: 1, resources: [row] }));
    },
  };
}

function button(label: string) {
  const region = label === 'Save' ? view.root.findByProps({ className: 'resource-bulk-bar' }) : view.root;
  return region.find(node => node.type === 'button' && (node.props['aria-label'] === label || node.children.includes(label)));
}

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it('sends one page-bound reload action independently of the in-place deep search switch', async () => {
  const { reloadWithDeepSearch, setCaptureFeature } = await mount([], 'network');
  act(() => button('Filters and actions').props.onClick());
  expect(button('Reload and deep search').props.disabled).toBe(false);
  await act(async () => button('Reload and deep search').props.onClick());
  expect(reloadWithDeepSearch.mock.calls).toEqual([[tabId, 'https://fixture.test/']]);
  expect(setCaptureFeature).not.toHaveBeenCalled();
  await act(async () => button('Deep search').props.onClick());
  expect(setCaptureFeature).toHaveBeenCalledWith(tabId, 'search', true);
  expect(reloadWithDeepSearch).toHaveBeenCalledTimes(1);
});

it('restores capture selection and details after returning to the same owner and drops them for a different owner', async () => {
  const clip = resource('draft.mp4');
  const checkbox = () => view.root.findByProps({ 'aria-label': 'Select draft.mp4' });
  const details = () => view.root.findByProps({ className: 'resource-card-details' });
  await mount([clip], 'network', {}, 'owner-a');
  act(() => checkbox().props.onChange());
  act(() => details().props.onToggle({ currentTarget: { open: true } }));
  act(() => view.unmount());
  await mount([clip], 'network', {}, 'owner-a');
  expect(checkbox().props.checked).toBe(true);
  expect(details().props.open).toBe(true);
  act(() => view.unmount());
  await mount([clip], 'network', {}, 'owner-b');
  expect(checkbox().props.checked).toBe(false);
  expect(details().props.open).toBe(false);
});

it('keeps bulk actions below capture controls and outside the scrollable results, including when nothing is selected', async () => {
  const { receive } = await mount([], 'network');
  const header = view.root.findByProps({ className: 'resource-panel-header' });
  const bar = header.findByProps({ className: 'resource-bulk-bar' });
  const actions = () => bar.findByProps({ className: 'resource-bulk-actions' }).findAllByType('button');
  expect(actions().map(node => node.children.join(''))).toEqual(['Select all', 'Invert selection', 'Clear selection', 'Copy', 'Save', 'Process selected']);
  expect(actions().every(node => node.props.disabled)).toBe(true);
  receive(resource('clip.mp4'));
  expect(actions().map(node => node.props.disabled)).toEqual([false, false, true, true, true, true]);
  act(() => button('Invert selection').props.onClick());
  expect(button('Select all').props.disabled).toBe(true);
  expect(button('Clear selection').props.disabled).toBe(false);
  expect(button('Copy').props.disabled).toBe(false);
  expect(button('Save').props.disabled).toBe(false);
  act(() => button('Clear selection').props.onClick());
  expect(button('Select all').props.disabled).toBe(false);
  expect(bar.findAllByType('button')).toHaveLength(6);
  expect(view.root.findAllByProps({ className: 'resource-panel-body' }).every(
    body => body.findAllByProps({ className: 'resource-bulk-bar' }).length === 0,
  )).toBe(true);
});

it('opens an empty cache from the sidebar header and starts capture only when requested', async () => {
  const { setCaptureFeature, reloadWithDeepSearch } = await mount([], 'off');
  const entry = button('View cache (0)');
  expect(view.root.findByProps({ className: 'resource-panel-header' }).findAllByType('button')).toContain(entry);
  act(() => entry.props.onClick());
  expect(button('Start buffer capture')).toBeDefined();
  expect(view.root.findByProps({ className: 'resource-toolkit-status' }).children).toContain('No cached tracks yet.');
  act(() => button('Back to resources').props.onClick());
  expect(setCaptureFeature).not.toHaveBeenCalled();
  expect(reloadWithDeepSearch).not.toHaveBeenCalled();
  expect(window.electronEmbeddedBrowser.clearCacheAndReload).not.toHaveBeenCalled();
  expect(window.electronEmbeddedBrowser.resetPageStorageAndReload).not.toHaveBeenCalled();
  expect(window.electronEmbeddedBrowser.clearCapturedResources).not.toHaveBeenCalled();

  await act(async () => button('Capture buffer').props.onClick());
  expect(setCaptureFeature.mock.calls).toEqual([[tabId, 'buffered', true]]);
});

it('counts only current-tab buffer tracks and opens them while a capture command is pending', async () => {
  const { receive, setCaptureFeature, switchTab } = await mount([resource('network.mp4')], 'network');
  for (const file of ['video.mp4', 'audio.mp4']) {
    receive({ ...resource(file), source: 'probe', resourceType: 'mse-stream' });
  }
  expect(button('View cache (2)')).toBeDefined();
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  setCaptureFeature.mockReturnValueOnce(pending);
  act(() => button('Stop capture').props.onClick());
  expect(button('Capture buffer').props.disabled).toBe(true);
  expect(button('View cache (2)').props.disabled).toBeFalsy();
  act(() => button('View cache (2)').props.onClick());
  expect(button('Resume buffer capture').props.disabled).toBe(true);
  act(() => button('Back to resources').props.onClick());
  expect(setCaptureFeature.mock.calls).toEqual([[tabId, 'network', false]]);
  await act(async () => { finish(); await pending; });
  await switchTab('other-tab');
  expect(button('View cache (0)')).toBeDefined();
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
  for (const entry of [`View cache (${tracks.length})`, recording ? 'Buffer capture on' : 'Capture buffer']) {
    act(() => button(entry).props.onClick());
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
  expect(button('Process selected').props.disabled).toBe(false);
  act(() => view.root.findByProps({ 'aria-label': 'Select ' + tracks[0].id }).props.onChange());
  expect(button('Process selected').props.disabled).toBe(false);
  expect(view.root.findAllByType('button').some(node => node.children.includes('Merge selected'))).toBe(false);
  expect(button('Save').props.disabled).toBe(false);
  expect(button('Copy').props.disabled).toBe(false);
  await act(async () => { await button('Process selected').props.onClick(); });
  expect(onOpenMediaProcessing).toHaveBeenCalledOnce();
  expect(onOpenMediaProcessing.mock.calls[0][0].map((item: EmbeddedBrowserCapturedResource) => item.id).sort())
    .toEqual(tracks.map(item => item.id).sort());
});

it('processes a collapsed MIME-only HLS playlist directly from the toolbar', async () => {
  const playlist = { ...resource('stream', 'manifest'), mimeType: 'application/vnd.apple.mpegurl' };
  const { inspectCapturedResource, onOpenHlsDownloadWorkspace } = await mount([playlist], 'network');
  inspectCapturedResource.mockResolvedValue({ status: 200, resource: playlist,
    body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360\n360p.m3u8' });
  act(() => button('Select all').props.onClick());
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  await act(async () => { await button('Process selected').props.onClick(); });
  expect(onOpenHlsDownloadWorkspace).toHaveBeenCalledWith([{ resource: playlist,
    manifest: expect.objectContaining({ variants: [expect.objectContaining({ url: 'https://fixture.test/360p.m3u8' })] }),
    plan: expect.objectContaining({ manifestUrl: playlist.url }), selection: undefined }]);
});

it('processes one collapsed playlist with its quality independently of checkbox changes', async () => {
  const playlist = resource('one.m3u8', 'manifest');
  const other = resource('other.m3u8', 'manifest');
  const audio = resource('track.mp3');
  const { inspectCapturedResource, onOpenHlsDownloadWorkspace, onOpenMediaProcessing } = await mount([playlist, other, audio], 'network');
  const row = () => view.root.findAllByType(EmbeddedBrowserResourceCard).find(card => card.props.resource.id === playlist.id)!;
  const quality = { variantUrl: 'https://fixture.test/360p.m3u8' };
  act(() => row().props.hlsControls.onSelect(quality));
  let finish!: () => void;
  inspectCapturedResource.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ status: 200, resource: playlist, body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000\n360p.m3u8' });
  }));
  const clickEvent = { preventDefault: vi.fn() };
  act(() => button('Process one.m3u8').props.onClick(clickEvent));
  expect(clickEvent.preventDefault).toHaveBeenCalledOnce();
  expect(button('Process one.m3u8').props['aria-busy']).toBe(true);
  act(() => view.root.findByProps({ 'aria-label': 'Select other.m3u8' }).props.onChange());
  expect(button('Process other.m3u8').props.disabled).toBe(true);
  await act(async () => { finish(); });
  expect(onOpenHlsDownloadWorkspace).toHaveBeenCalledWith([expect.objectContaining({ resource: playlist, selection: quality })]);
  expect(row().props.expanded).toBe(false);
  expect(row().props.selected).toBe(false);
  expect(view.root.findByProps({ 'aria-label': 'Select other.m3u8' }).props.checked).toBe(true);
  act(() => button('Process track.mp3').props.onClick(clickEvent));
  expect(onOpenMediaProcessing).toHaveBeenCalledWith([audio]);
});

it('loads all readable M3U8 playlists in list order using each captured quality, and names failed entries', async () => {
  const playlists = ['high-1080p.m3u8', 'low-360p.m3u8', 'missing.m3u8'].map(name => resource(name, 'manifest'));
  const { inspectCapturedResource, onOpenHlsDownloadWorkspace } = await mount(playlists, 'network');
  const selection = { variantUrl: 'https://fixture.test/low.m3u8' };
  const low = view.root.findAllByType(EmbeddedBrowserResourceCard).find(row => row.props.resource.id === playlists[1].id)!;
  act(() => low.props.hlsControls.onSelect(selection));
  inspectCapturedResource.mockImplementation(async (_tabId, id) => {
    const item = playlists.find(playlist => playlist.id === id)!;
    return { status: item === playlists[2] ? 404 : 200, resource: item,
      body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000\nlow.m3u8' };
  });
  act(() => button('Select all').props.onClick());
  await act(async () => { await button('Process selected').props.onClick(); });
  expect(onOpenHlsDownloadWorkspace).toHaveBeenCalledTimes(1);
  expect(onOpenHlsDownloadWorkspace.mock.calls[0][0]).toEqual([
    expect.objectContaining({ resource: playlists[0], selection: undefined }),
    expect.objectContaining({ resource: playlists[1], selection }),
  ]);
  const { Toast } = await import('@douyinfe/semi-ui');
  expect(Toast.warning).toHaveBeenCalledWith(expect.stringContaining('missing.m3u8'));
});

it('opens the readable MPDs together and processes a single row independently of the selection', async () => {
  const first = resource('first.mpd', 'manifest');
  const second = resource('second.mpd', 'manifest');
  const missing = resource('missing.mpd', 'manifest');
  const analyze = vi.spyOn(manifests, 'analyzeMpdResource').mockImplementation(async item => {
    if (item.id === missing.id) throw new Error('Unavailable');
    const manifest = { baseUrl: item.url, protections: [], hasDrm: false, representations: [] };
    return { manifest, plan: { ...manifest, headers: {}, manifestUrl: item.url } };
  });
  try {
    const { onOpenMpdDownloadWorkspace } = await mount([first, second, missing], 'network');
    act(() => button('Select all').props.onClick());
    expect(button('Process selected').props.disabled).toBe(false);
    await act(async () => { await button('Process selected').props.onClick(); });
    expect(onOpenMpdDownloadWorkspace.mock.calls[0][0]).toEqual([first, second].map(item => expect.objectContaining({
      resource: item, plan: expect.objectContaining({ manifestUrl: item.url }),
    })));
    const { Toast } = await import('@douyinfe/semi-ui');
    expect(Toast.warning).toHaveBeenCalledWith(expect.stringContaining(missing.id));
    await act(async () => { button('Process second.mpd').props.onClick({ preventDefault() {} }); });
    expect(onOpenMpdDownloadWorkspace.mock.calls[1][0]).toEqual([expect.objectContaining({ resource: second })]);
  } finally { analyze.mockRestore(); }
});

it('prevents mixed playlist and file processing and cancels pending navigation when the selection changes', async () => {
  const playlist = resource('index.m3u8', 'manifest');
  const audio = resource('voice.m4a');
  const { inspectCapturedResource, onOpenHlsDownloadWorkspace } = await mount([playlist, audio], 'network');
  let finish!: () => void;
  inspectCapturedResource.mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ status: 200, resource: playlist, body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nmedia.m3u8' });
  }));
  act(() => view.root.findByProps({ 'aria-label': 'Select index.m3u8' }).props.onChange());
  act(() => { void button('Process selected').props.onClick(); });
  expect(button('Parsing…').props.disabled).toBe(true);
  act(() => button('Select all').props.onClick());
  expect(button('Process selected').props.disabled).toBe(true);
  expect(button('Process selected').props['aria-describedby']).toBeTruthy();
  expect(button('Save').props.disabled).toBe(false);
  await act(async () => { finish(); });
  expect(onOpenHlsDownloadWorkspace).not.toHaveBeenCalled();
});

it('sends the complete selection of ordinary media files to the editable queue', async () => {
  const files = ['one.mp4', 'two.mp3', 'three.webm'].map(file => resource(file));
  const { onOpenMediaProcessing } = await mount(files, 'network');
  act(() => button('Select all').props.onClick());
  await act(async () => { await button('Process selected').props.onClick(); });
  expect(onOpenMediaProcessing).toHaveBeenCalledWith(expect.arrayContaining(files));
  expect(onOpenMediaProcessing.mock.calls[0][0]).toHaveLength(3);
});

it('keeps media groups expanded when a playlist arrives and remembers manual collapse as more results arrive', async () => {
  const { receive } = await mount([resource('first.m4s')], 'network');
  const expanded = () => button('Media segments').props['aria-expanded'];
  expect(expanded()).toBe(true);
  receive(resource('master.m3u8', 'manifest'));
  expect(expanded()).toBe(true);
  expect(button('Playlists').props['aria-expanded']).toBe(true);
  act(() => button('Media segments').props.onClick());
  receive(resource('second.m4s'));
  receive(resource('alternate.m3u8', 'manifest'));
  expect(expanded()).toBe(false);
  expect(view.root.findAllByProps({ 'aria-label': 'Select second.m4s' })).toHaveLength(0);
});

it('shows distinct headings for short lists and preserves selection when one group is collapsed', async () => {
  const { receive } = await mount([resource('video.m4s'), resource('audio.m4s'), resource('512.png', 'image')], 'network');
  const groups = () => view.root.findAllByProps({ className: 'resource-section' });
  const heading = (group: TestRenderer.ReactTestInstance) => group.findByProps({ className: 'resource-section-disclosure' });
  const count = (group: TestRenderer.ReactTestInstance) => group.findByProps({ className: 'resource-section-count' }).children.join('');
  const [segments, images] = groups();
  expect(groups().map(group => heading(group).children[0])).toEqual(['Media segments', 'Webpage images']);
  expect(groups().map(count)).toEqual(['2', '1']);
  const rows = segments.findByProps({ role: 'list' });
  expect(rows.props['aria-labelledby']).toBe(heading(segments).props.id);
  expect(rows.findAllByProps({ role: 'listitem' })).toHaveLength(2);
  expect(images.findAllByProps({ role: 'list' })).toHaveLength(0);
  const selectAudio = () => segments.findByProps({ 'aria-label': 'Select audio.m4s' });
  act(() => selectAudio().props.onChange());
  act(() => heading(segments).props.onClick());
  expect(segments.findAllByProps({ 'aria-label': 'Select audio.m4s' })).toHaveLength(0);
  expect(heading(images).props['aria-expanded']).toBe(false);
  expect(images.findAllByProps({ 'aria-label': 'Select 512.png' })).toHaveLength(0);
  act(() => heading(images).props.onClick());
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
  const { receive } = await mount(segments, 'network', { 'embedded-browser:resource-show-images': 'false' });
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
  const { receive } = await mount([...images, resource('chunk.ts')], 'network', { 'embedded-browser:resource-show-images': 'false' });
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

it('keeps ordinary and MIME-only playlists in the default optional filter, with original save actions and no extra preview buttons', async () => {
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
  expect(view.root.findAllByType('button').filter(b => b.children.includes('Preview'))).toHaveLength(0);
  await act(async () => button('Expand all').props.onClick());
  expect(view.root.findAllByType('button').filter(button => button.children.includes('Save original playlist as…'))).toHaveLength(3);
  expect(view.root.findAllByProps({ 'aria-label': 'Select poster.jpg' })).toHaveLength(0);
});

it('previews one explicitly opened row and avoids requesting the whole list on bulk expansion', async () => {
  const files = [resource('one.m4s'), resource('two.m4s')];
  const { inspectCapturedResource } = await mount(files, 'network');
  act(() => button('Filters and actions').props.onClick());
  await act(async () => { button('Expand all').props.onClick(); });
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  const rows = () => view.root.findAllByProps({ className: 'resource-card-details' });
  expect(rows().every(row => row.props.open)).toBe(true);
  act(() => button('Collapse all').props.onClick());
  for (let i = 0; i < files.length; i++) {
    await act(async () => { rows()[i].props.onToggle({ currentTarget: { open: true } }); });
    expect(view.root.findAllByProps({ className: 'resource-card-preview' })).toHaveLength(1);
    const active = rows()[i].findByProps({ className: 'resource-card-preview' });
    expect(active.findByType('video').props.src).toBe(files[i].url);
  }
  expect(inspectCapturedResource).not.toHaveBeenCalled();
});

it('saves the clicked playlist with the captured quality without changing checked rows', async () => {
  const save = vi.spyOn(actions, 'saveSelectedResources').mockResolvedValue();
  try {
    const playlist = resource('vod.m3u8', 'manifest'), other = resource('audio.mp3');
    await mount([playlist, other], 'network');
    const row = () => view.root.findAllByType(EmbeddedBrowserResourceCard).find(node => node.props.resource.id === playlist.id)!;
    act(() => view.root.findByProps({ 'aria-label': 'Select audio.mp3' }).props.onChange());
    act(() => button('Filters and actions').props.onClick());
    await act(async () => button('Expand all').props.onClick());
    const quality = { variantUrl: 'https://fixture.test/720p.m3u8' };
    act(() => row().props.hlsControls.onSelect(quality));
    act(() => row().findAllByType('button').find(b => b.children.includes('Save'))!.props.onClick());
    act(() => row().props.hlsControls.onSelect({ variantUrl: 'https://fixture.test/1080p.m3u8' }));
    expect(save).not.toHaveBeenCalled();
    expect(row().props.selected).toBe(false);
    await act(async () => view.root.findByType(BrowserLibraryPicker).props.onConfirmLocal('/Downloads'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith([playlist], { kind: 'local', directoryPath: '/Downloads' }, expect.anything(), new Map([[playlist.id, quality]]), 'auto');

    act(() => button('Save').props.onClick());
    await act(async () => view.root.findByType(BrowserLibraryPicker).props.onConfirmLocal('/Downloads'));
    expect(save.mock.calls[1][0]).toEqual([other]);
  } finally { save.mockRestore(); }
});

it('groups resources, focuses a player on page click and processes only that player', async () => {
  const movie = { ...resource('movie.mp4'), playerDocument: '1-0', playerId: 1 };
  const ad = { ...resource('ad.mp4'), playerDocument: '1-0', playerId: 2 };
  const shared = { ...resource('common.vtt', 'subtitle'), playerDocument: '1-0', playerId: 0 };
  const api = await mount([movie, ad, shared], 'network', {}, 'player-filter');
  const snapshot = { document: '1-0', players: [{ id: 1, label: 'Movie' }, { id: 2, label: 'Advertisement' }], picked: 0, pickRevision: 0 };
  api.players(snapshot);
  expect(view.root.findAllByProps({ role: 'group' }).map(group => group.findByProps({ className: 'resource-section-disclosure' }).children[0]))
    .toEqual(['Movie', 'Advertisement', 'Shared / unassigned']);
  api.players({ ...snapshot, picked: 1, pickRevision: 1 });
  expect(view.root.findAllByType(EmbeddedBrowserResourceCard).map(card => card.props.resource.id)).toEqual([movie.id]);
  act(() => button('Select all').props.onClick());
  await act(async () => { await button('Process selected').props.onClick(); });
  expect(api.onOpenMediaProcessing.mock.calls[0][0].map((item: EmbeddedBrowserCapturedResource) => item.id)).toEqual([movie.id]);
  api.players({ ...snapshot, picked: 2, pickRevision: 2 });
  expect(button('Process selected').props.disabled).toBe(true);
  expect(view.root.findAllByType(EmbeddedBrowserResourceCard).map(card => card.props.resource.id)).toEqual([ad.id]);
});
