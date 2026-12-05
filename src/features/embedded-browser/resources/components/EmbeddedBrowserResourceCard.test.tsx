import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { CompactSelect } from '@/components/ui/compact-select';
import { BrowserFeedbackContext } from '@/features/embedded-browser/browser-window-feedback';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { canSaveOriginalHlsManifest, saveOriginalHlsManifest } from '../services/embedded-browser-resource-manifest-actions';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';

vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(),
  createPortal: (children: React.ReactNode) => children,
}));
const hls = vi.hoisted(() => ({ close: vi.fn(), mount: vi.fn() }));
vi.mock('../services/hls-preview-player', () => ({ mountPreview: (...args: unknown[]) => {
  hls.mount(...args);
  return hls.close;
} }));

vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Popover: 'div', Toast: {} }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));

const manifest: EmbeddedBrowserCapturedResource = {
  id: 'playlist-authority', tabId: 'local-tab', capturedAt: 1, kind: 'manifest', source: 'network',
  mimeType: 'application/vnd.apple.mpegurl', method: 'GET', url: 'https://example.test/playlist?revision=1',
};
const toast = { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() };
let view: TestRenderer.ReactTestRenderer | undefined;

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// TestRenderer invokes host props directly. Deliver the media event in DOM propagation order.
function loadVideoMetadata(preview: TestRenderer.ReactTestInstance, video: { tagName: string; videoWidth: number; videoHeight: number }) {
  const row = view!.root.findByProps({ role: 'listitem' });
  act(() => {
    row.props.onLoadedMetadataCapture?.({ target: video });
    preview.props.onLoadedMetadata?.({ target: video, currentTarget: video });
  });
}

it('reads only the visible root to show its highest quality beside the filename and shares that read with details', async () => {
  let reportVisible!: (entries: { isIntersecting: boolean }[]) => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof reportVisible) { reportVisible = callback; }
    observe() {}
    disconnect() {}
  });
  const inspectCapturedResource = vi.fn().mockResolvedValue({ status: 200, resource: manifest, body: [
    '#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360', '360.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=850000,RESOLUTION=1920x1080', '1080.m3u8',
  ].join('\n') });
  const inspectHlsSelection = vi.fn().mockResolvedValue({});
  const probeCapturedVideoSize = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource, inspectHlsSelection, probeCapturedVideoSize } });
  const render = (expanded: boolean, listActive: boolean, item = manifest) => <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded={expanded} listActive={listActive} resource={item} resources={[item]}
      selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(false, false), {
    createNodeMock: node => node.props.role === 'listitem' ? {} : null,
  }); });
  expect(reportVisible).toBeUndefined();
  await act(async () => { view!.update(render(false, true)); });
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  await act(async () => { reportVisible([{ isIntersecting: true }]); });
  const firstLine = view!.root.findByProps({ className: 'resource-card-top' });
  const fields = firstLine.findAllByProps({ className: 'resource-card-title' })[0];
  expect(fields.parent!.children[fields.parent!.children.indexOf(fields) + 1])
    .toBe(firstLine.findByProps({ className: 'resource-card-quality' }));
  expect(firstLine.findByProps({ className: 'resource-card-quality' }).children).toEqual(['1080p…']);
  expect(inspectHlsSelection).not.toHaveBeenCalled();
  expect(probeCapturedVideoSize).not.toHaveBeenCalled();
  expect(hls.mount).not.toHaveBeenCalled();
  await act(async () => { view!.update(render(true, true, { ...manifest, contentLength: 800 })); });
  expect(inspectCapturedResource).toHaveBeenCalledOnce();
  expect(view!.root.findByType(CompactSelect)).toBeDefined();
});

function resourceRow(resource: EmbeddedBrowserCapturedResource, expanded = false) {
  return <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard resource={resource} resources={[resource]} expanded={expanded}
      selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>;
}

async function showCollapsedRow(resource: EmbeddedBrowserCapturedResource) {
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private notify: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.notify([{ isIntersecting: true }]); }
    disconnect() {}
  });
  await act(async () => {
    view = TestRenderer.create(resourceRow(resource), {
      createNodeMock: node => node.props.role === 'listitem' ? {} : null,
    });
  });
}

const videoResource: EmbeddedBrowserCapturedResource = {
  ...manifest, id: 'direct-video', kind: 'media', ext: 'mp4', mimeType: 'video/mp4', url: 'https://example.test/clip.mp4',
};

it.each([
  ['HLS media playlist', { ...manifest, name: 'hlsstream', url: 'https://example.test/hlsstream' }],
  ['direct video', videoResource],
] as const)('shows the measured quality of a visible %s before details are opened', async (_kind, item) => {
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource: item, status: 200, body: '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nclip.ts\n#EXT-X-ENDLIST',
  });
  const probeCapturedVideoSize = vi.fn().mockResolvedValue({ width: 854, height: 480 });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource, probeCapturedVideoSize } });
  await showCollapsedRow(item);
  expect(view!.root.findByType('details').props.open).toBe(false);
  expect(view!.root.findByProps({ className: 'resource-card-top' })
    .findByProps({ className: 'resource-card-quality' }).children).toEqual(['480p']);
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  expect(hls.mount).not.toHaveBeenCalled();
  expect(probeCapturedVideoSize).toHaveBeenCalledWith(item.tabId, item.id, expect.any(String));
  await act(async () => view!.update(resourceRow(item, true)));
  await act(async () => view!.update(resourceRow(item)));
  expect(probeCapturedVideoSize).toHaveBeenCalledOnce();
});

it.each([
  ['audio', { ...videoResource, mimeType: 'audio/mp4', ext: 'm4a' }],
  ['POST', { ...videoResource, method: 'POST' }],
  ['service worker timing', { ...manifest, source: 'probe', resourceType: 'service-worker' }],
] as const)('skips background size probes for %s records', async (_kind, item) => {
  const probeCapturedVideoSize = vi.fn();
  const inspectCapturedResource = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { probeCapturedVideoSize, inspectCapturedResource } });
  await showCollapsedRow(item);
  expect(probeCapturedVideoSize).not.toHaveBeenCalled();
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  expect(view!.root.findAllByProps({ className: 'resource-card-quality' })).toHaveLength(0);
});

it('cancels the old row probe and ignores its dimensions when the resource changes', async () => {
  let complete!: (value: { width: number; height: number }) => void;
  const probeCapturedVideoSize = vi.fn().mockReturnValue(
    new Promise<{ width: number; height: number }>(resolve => { complete = resolve; }));
  const cancelCapturedResourcePreview = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { probeCapturedVideoSize, cancelCapturedResourcePreview } });
  await showCollapsedRow(videoResource);
  expect(probeCapturedVideoSize).toHaveBeenCalledOnce();
  const requestId = probeCapturedVideoSize.mock.calls[0][2];
  const audio = { ...videoResource, id: 'audio', mimeType: 'audio/mpeg', ext: 'mp3' };
  await act(async () => view!.update(resourceRow(audio)));
  expect(cancelCapturedResourcePreview).toHaveBeenCalledWith(videoResource.tabId, requestId);
  await act(async () => complete({ width: 1920, height: 1080 }));
  expect(view!.root.findAllByProps({ className: 'resource-card-quality' })).toHaveLength(0);
});

it('keeps the file format and origin visible in the details toggle while the MPD is collapsed', () => {
  const resource = { ...manifest, ext: 'mpd', mimeType: 'application/dash+xml', url: 'https://example.test/clip.mpd' };
  const onToggleDetails = vi.fn();
  const onToggleSelection = vi.fn();
  act(() => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <EmbeddedBrowserResourceCard expanded={false} resource={resource} resources={[resource]}
        selected onToggleDetails={onToggleDetails} onToggleSelection={onToggleSelection} />
    </I18nProvider>);
  });
  const details = view!.root.findByType('details');
  const summary = details.findByType('summary');
  expect(details.props.open).toBe(false);
  expect(summary.findByProps({ className: 'resource-chip' }).children).toEqual(['MPD']);
  expect(summary.findByProps({ className: 'resource-card-origin' }).children).toEqual(['example.test']);
  expect(summary.findByProps({ className: 'resource-card-details-label' }).children).toEqual(['Details']);
  act(() => details.props.onToggle({ currentTarget: { open: true } }));
  expect(onToggleDetails).toHaveBeenCalledWith(resource, true);
  expect(onToggleSelection).not.toHaveBeenCalled();
});

it.each([
  ['zh-CN', '另存原始清单', '保存', '复制 curl'],
  ['en-US', 'Save original playlist as…', 'Save', 'Copy curl command'],
] as const)('offers the original playlist separately in %s details and respects save dialog cancellation', async (locale, label, videoLabel, curlLabel) => {
  const downloadCapturedResource = vi.fn().mockResolvedValue({ ok: false, cancelled: true });
  const downloadHlsManifest = vi.fn();
  const onSave = vi.fn();
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource: manifest, status: 200, body: '#EXTM3U\n#EXTINF:10,\nclip.ts\n#EXT-X-ENDLIST',
  });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { downloadCapturedResource, downloadHlsManifest, inspectCapturedResource } });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale={locale}>
      <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
        <EmbeddedBrowserResourceCard expanded resource={manifest} resources={[manifest]}
          selected={false} onSave={onSave} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
      </BrowserFeedbackContext.Provider>
    </I18nProvider>);
  });
  const details = view!.root.findByType('details');
  const actions = details.findByProps({ className: 'resource-card-actions' });
  const [save, original] = actions.findAllByType('button');
  expect(actions.findAllByType('button').map(button => button.children[0])).toEqual([videoLabel, label, curlLabel]);
  act(() => save.props.onClick());
  expect(onSave).toHaveBeenCalledOnce();
  await act(async () => original.props.onClick());
  expect(downloadCapturedResource.mock.calls).toEqual([['local-tab', {
    resourceId: 'playlist-authority', suggestedFileName: 'playlist.m3u8', useSystemSaveDialog: true,
  }]]);
  expect(downloadHlsManifest).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
});

it.each(['AES-128', 'SAMPLE-AES'])('offers key verification as the last detail action only for verifiable segments (%s)', async method => {
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource: manifest, status: 200,
    body: ['#EXTM3U', '#EXT-X-TARGETDURATION:10', '#EXT-X-KEY:METHOD=' + method + ',URI="key.bin"', '#EXTINF:10,', 'video.ts', '#EXT-X-ENDLIST'].join('\n'),
  });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource } });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
        <EmbeddedBrowserResourceCard expanded resource={manifest} resources={[manifest]}
          selected={false} onSave={vi.fn()} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
      </BrowserFeedbackContext.Provider>
    </I18nProvider>);
  });
  const actions = view!.root.findByProps({ className: 'resource-card-actions' });
  const buttons = actions.findAllByType('button');
  const expected = ['Save', 'Save original playlist as…', 'Copy curl command'];
  expect(buttons.map(button => button.children[0])).toEqual(method === 'AES-128' ? [...expected, 'Verify key'] : expected);
  if (method === 'AES-128') {
    await act(async () => buttons[buttons.length - 1].props.onClick());
    expect(actions.findByProps({ role: 'status' }).children.join('')).toContain('No candidate keys to verify.');
  }
});

it('selects an HLS quality with the compact selector and explains link-only records without duplicate actions', async () => {
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource: manifest, status: 200, body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=854x480\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080\nhigh.m3u8',
  });
  const onSelect = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource, inspectHlsSelection: vi.fn().mockResolvedValue({}) } });
  const render = (item: EmbeddedBrowserCapturedResource, variantUrl?: string) => <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded resource={item} resources={[item]} selected={false} hlsControls={{ onSelect, selection: { variantUrl } }}
      onToggleSelection={vi.fn()} onToggleDetails={vi.fn()} />
  </I18nProvider>;
  const video = { tagName: 'VIDEO', videoWidth: 854, videoHeight: 480 };
  await act(async () => { view = TestRenderer.create(render(manifest), {
    createNodeMock: node => node.type === 'video' ? video : node.props.className === 'resource-card-preview' ? {} : null,
  }); });
  const select = view!.root.findByType(CompactSelect);
  expect(select.props.size).toBe('small');
  expect(select.props.value).toBe('https://example.test/high.m3u8');
  act(() => select.props.onChange(select.props.optionList[0].value));
  expect(onSelect).toHaveBeenCalledWith({ variantUrl: 'https://example.test/low.m3u8' });
  await act(async () => view!.update(render(manifest, 'https://example.test/low.m3u8')));
  loadVideoMetadata(view!.root.findByType('video'), video);
  expect(view!.root.findByType('dl').findAllByType('dd').some(field => field.children.includes('854 × 480'))).toBe(true);
  expect(view!.root.findByProps({ className: 'resource-card-quality' }).children).toEqual(['1080p…']);
  await act(async () => view!.update(render({ ...manifest, source: 'probe', resourceType: 'service-worker' })));
  expect(view!.root.findAllByType('button')).toHaveLength(0);
  expect(view!.root.findAllByProps({ className: 'resource-request-meta' })
    .some(row => row.children.join('').includes('Only its URL was captured.'))).toBe(true);
});

it('does not offer a GET replay for worker timing, page blobs, DASH or captured POSTs', async () => {
  const downloadCapturedResource = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { downloadCapturedResource } });
  const unsupported: Array<Partial<EmbeddedBrowserCapturedResource>> = [
    { source: 'probe', resourceType: 'service-worker' },
    { source: 'probe', url: 'blob:https://example.test/playlist' },
    { mimeType: 'application/dash+xml', ext: 'mpd' },
    { method: 'POST' },
  ];
  for (const overrides of unsupported) {
    const resource = { ...manifest, ...overrides };
    expect(canSaveOriginalHlsManifest(resource)).toBe(false);
    expect((await saveOriginalHlsManifest(resource)).ok).toBe(false);
  }
  expect(downloadCapturedResource).not.toHaveBeenCalled();
});

it('retains a measured HLS resolution beside its filename when the preview is released', async () => {
  const resource = { ...manifest, name: 'hlsstream', url: 'https://example.test/hlsstream', contentLength: 381, pageTitle: 'Evening walk' };
  const video = { tagName: 'VIDEO', videoWidth: 854, videoHeight: 480 };
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource, status: 200, body: '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nclip.ts\n#EXT-X-ENDLIST',
  });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource } });
  const render = (expanded: boolean, item = resource) => <I18nProvider locale="en-US">
    <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
      <EmbeddedBrowserResourceCard expanded={expanded} resource={item} resources={[item]}
        selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
    </BrowserFeedbackContext.Provider>
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(false), {
    createNodeMock: node => node.type === 'video' ? video : node.props.className === 'resource-card-preview' ? {} : null,
  }); });
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  await act(async () => { view!.update(render(true)); });
  const details = view!.root.findByType('dl');
  expect(details.findAllByType('dd').map(value => value.children[0])).toEqual(['Evening walk', manifest.mimeType, '0:10']);
  expect(view!.root.findAllByProps({ className: 'resource-card-size' })).toHaveLength(0);
  expect(view!.root.findByType('video').props).toMatchObject({ muted: true, controls: true, hidden: true });
  expect(view!.root.findAllByProps({ className: 'resource-card-quality' })).toHaveLength(0);
  loadVideoMetadata(view!.root.findByType('video'), video);
  expect(details.findAllByType('dd').some(field => field.children.includes('854 × 480'))).toBe(true);
  const row = view!.root.findByProps({ className: 'resource-card-top' });
  expect(row.findByProps({ className: 'resource-card-quality' }).children).toEqual(['480p']);
  act(() => view!.root.findByType('video').props.onLoadedData());
  expect(view!.root.findByType('video').props.hidden).toBe(false);
  expect(view!.root.findByType('video').props.autoPlay).toBeUndefined();
  expect(hls.mount).toHaveBeenCalledOnce();
  await act(async () => { view!.update(render(false)); });
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  expect(hls.close).toHaveBeenCalledOnce();
  expect(inspectCapturedResource).toHaveBeenCalledOnce();
  expect(row.findByProps({ className: 'resource-card-quality' }).children).toEqual(['480p']);
  await act(async () => view!.update(render(false, { ...resource, id: 'other-playlist' })));
  expect(view!.root.findAllByProps({ className: 'resource-card-quality' })).toHaveLength(0);
});

it.each([
  ['video', 'video/mp4', 'm4s'],
  ['audio', 'audio/mpeg', 'mp3'],
  ['img', 'image/png', 'png'],
] as const)('uses the original HTTP URL directly for the %s preview', async (element, mimeType, ext) => {
  const inspectCapturedResource = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource } });
  const media = { getAttribute: vi.fn(() => null), setAttribute: vi.fn(), pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn() };
  const resource = { ...manifest, kind: element === 'img' ? 'image' as const : 'media' as const, ext, mimeType,
    statusCode: 206, contentLength: 16 * 1024 * 1024, url: 'https://example.test/item.' + ext + '?signature=test' };
  const render = (expanded: boolean) => <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded={expanded} resource={resource} resources={[resource]} selected={false} onSave={vi.fn()}
      onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(false), {
    createNodeMock: node => node.type === 'audio' || node.type === 'video' ? media : null,
  }); });
  expect(view!.root.findAllByProps({ className: 'resource-card-preview' })).toHaveLength(0);
  await act(async () => { view!.update(render(true)); });
  const body = view!.root.findByProps({ className: 'resource-card-detail-body' });
  expect(body.children.map(child => typeof child === 'string' ? child : child.props.className)).toEqual([
    'resource-card-detail-info', 'resource-url', 'resource-card-preview', 'resource-card-actions',
  ]);
  expect(body.findByProps({ className: 'resource-card-actions' }).findAllByType('button').map(button => button.children[0])).toEqual([
    'Save', 'Copy curl command',
  ]);
  expect(body.findByProps({ className: 'resource-url' }).children).toEqual([resource.url]);
  const preview = body.findByProps({ className: 'resource-card-preview' }).findByType(element);
  expect(preview.props.src).toBe(resource.url);
  expect(preview.props.hidden).toBe(true);
  if (element === 'video') {
    loadVideoMetadata(preview, { tagName: 'VIDEO', videoWidth: 640, videoHeight: 360 });
    expect(view!.root.findByProps({ className: 'resource-card-quality' }).children).toEqual(['360p']);
  }
  act(() => element === 'img'
    ? preview.props.onLoad()
    : preview.props.onLoadedData({ currentTarget: element === 'video' ? { videoWidth: 640 } : {} }));
  expect(preview.props.hidden).toBe(false);
  expect(preview.props.autoPlay).toBeUndefined();
  expect(preview.props.crossOrigin).toBeUndefined();
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  if (element === 'video') {
    act(() => preview.props.onError({ currentTarget: { error: { code: 3 } } }));
    expect(view!.root.findByProps({ role: 'status' }).children).toEqual(['This segment cannot be previewed on its own.']);
  }
  await act(async () => { view!.update(render(false)); });
  if (element !== 'img') {
    expect(media.setAttribute).toHaveBeenCalledWith('src', resource.url);
    expect(media.pause).toHaveBeenCalledOnce();
    expect(media.removeAttribute).toHaveBeenCalledWith('src');
    expect(media.load).toHaveBeenCalledOnce();
  }
});

it('keeps a source-bound track hidden until playable and releases even a late session', async () => {
  const resource = { ...manifest, kind: 'media' as const, ext: 'm4s', mimeType: 'application/octet-stream',
    url: 'https://cdn.example.test/1.m4s', context: { hasAuthorization: false, hasCookie: false, headerNames: ['referer', 'origin'] } };
  const handle = { sessionId: 'preview-session', url: 'http://127.0.0.1:3891/capture-preview/stream' };
  let resolve!: (value: typeof handle) => void;
  const openCapturedMediaPreview = vi.fn(() => new Promise<typeof handle>(done => { resolve = done; }));
  const closeCapturedMediaPreview = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { openCapturedMediaPreview, closeCapturedMediaPreview } });
  const render = (expanded: boolean, item: EmbeddedBrowserCapturedResource = resource) => <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded={expanded} resource={item} resources={[item]} selected={false}
      onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(true)); });
  expect(openCapturedMediaPreview).toHaveBeenCalledWith(resource.tabId, resource.id);
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  await act(async () => resolve(handle));
  const video = view!.root.findByType('video');
  expect(video.props.src).toBe(handle.url);
  expect(video.props.hidden).toBe(true);
  act(() => video.props.onLoadedData({ currentTarget: { videoWidth: 0 } }));
  const audio = view!.root.findByType('audio');
  expect(audio.props.hidden).toBe(true);
  act(() => audio.props.onLoadedData({ currentTarget: {} }));
  expect(audio.props.hidden).toBe(false);
  await act(async () => { view!.update(render(true, { ...resource, context: undefined })); });
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  expect(view!.root.findAllByType('audio')).toHaveLength(0);
  expect(view!.root.findByProps({ role: 'status' }).children).toEqual(['This preview has expired. Play the media again on the original page.']);
  await act(async () => { view!.update(render(false)); });
  expect(closeCapturedMediaPreview).toHaveBeenCalledWith(resource.tabId, handle.sessionId);
  await act(async () => { view!.update(render(true)); });
  await act(async () => { view!.update(render(false)); });
  await act(async () => resolve({ ...handle, sessionId: 'late-session' }));
  expect(closeCapturedMediaPreview).toHaveBeenCalledWith(resource.tabId, 'late-session');
  expect(view!.root.findAllByType('video')).toHaveLength(0);
});

it('shows an inline failure without revealing an undecodable player', async () => {
  const resource = { ...manifest, kind: 'media' as const, mimeType: 'video/mp4', url: 'https://example.test/video.mp4' };
  await act(async () => { view = TestRenderer.create(<I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded resource={resource} resources={[resource]} selected={false}
      onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>); });
  const video = view!.root.findByType('video');
  expect(video.props.hidden).toBe(true);
  act(() => video.props.onError({ currentTarget: { error: { code: 4 } } }));
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  expect(view!.root.findByProps({ role: 'status' }).children).toEqual(['Preview unavailable']);
});

it('cancels an in-flight image preview on switch and ignores its late result', async () => {
  let complete!: (result: { body: string; status: number }) => void;
  const inspectCapturedResource = vi.fn().mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  const cancelCapturedResourcePreview = vi.fn().mockResolvedValue(1);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource, cancelCapturedResourcePreview } });
  const resource = { ...manifest, source: 'probe' as const, kind: 'image' as const, mimeType: 'image/png',
    url: 'blob:https://example.test/image', ext: 'png' };
  const render = (previewActive: boolean) => <I18nProvider locale="en-US">
    <EmbeddedBrowserResourceCard expanded previewActive={previewActive} resource={resource} resources={[resource]}
      selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(true)); });
  const requestId = inspectCapturedResource.mock.calls[0][3];
  await act(async () => { view!.update(render(false)); });
  expect(cancelCapturedResourcePreview).toHaveBeenCalledWith(resource.tabId, requestId);
  await act(async () => { complete({ body: 'Y2xpcA==', status: 200 }); });
  expect(view!.root.findAllByProps({ className: 'resource-card-preview' })).toHaveLength(0);
});

it('shows the complete subtitle as plain text when its captured body is available', async () => {
  const text = 'WEBVTT\n\n' + '<i>caption</i>\n'.repeat(1024);
  const inspectCapturedResource = vi.fn().mockResolvedValue({ body: text, status: 200, truncated: false });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource } });
  const resource = { ...manifest, kind: 'subtitle' as const, ext: 'vtt', mimeType: 'text/vtt', url: 'https://example.test/captions.vtt' };
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <EmbeddedBrowserResourceCard expanded resource={resource} resources={[resource]} selected={false}
        onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
    </I18nProvider>);
  });
  expect(view!.root.findByType('pre').children).toEqual([text]);
  expect(inspectCapturedResource).toHaveBeenCalledWith(resource.tabId, resource.id, 'utf8', expect.any(String));
});
