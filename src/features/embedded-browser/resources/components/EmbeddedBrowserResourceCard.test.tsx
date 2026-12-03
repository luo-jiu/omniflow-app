import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { BrowserFeedbackContext } from '@/features/embedded-browser/browser-window-feedback';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { canSaveOriginalHlsManifest, saveOriginalHlsManifest } from '../services/embedded-browser-resource-manifest-actions';
import EmbeddedBrowserResourceCard from './EmbeddedBrowserResourceCard';

vi.mock('@douyinfe/semi-ui', () => ({ Popover: 'div', Toast: {} }));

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

it.each([
  ['zh-CN', '另存原始清单', '保存视频'],
  ['en-US', 'Save original playlist as…', 'Save video'],
] as const)('offers the original playlist separately in %s details and respects save dialog cancellation', async (locale, label, videoLabel) => {
  const downloadCapturedResource = vi.fn().mockResolvedValue({ ok: false, cancelled: true });
  const downloadHlsManifest = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { downloadCapturedResource, downloadHlsManifest } });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale={locale}>
      <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
        <EmbeddedBrowserResourceCard expanded resource={manifest} resources={[manifest]}
          selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
      </BrowserFeedbackContext.Provider>
    </I18nProvider>);
  });
  const details = view!.root.findByType('details');
  const rawButton = details.findAllByType('button').find(button => button.children.includes(label));
  expect(rawButton).toBeDefined();
  expect(view!.root.findAllByType('button').some(button => button.children.includes(videoLabel))).toBe(true);
  await act(async () => rawButton!.props.onClick());
  expect(downloadCapturedResource.mock.calls).toEqual([['local-tab', {
    resourceId: 'playlist-authority', suggestedFileName: 'playlist.m3u8', useSystemSaveDialog: true,
  }]]);
  expect(downloadHlsManifest).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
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

it('inspects an expanded media playlist without requesting playback or treating the playlist bytes as video size', async () => {
  const inspectCapturedResource = vi.fn().mockResolvedValue({
    resource: manifest, status: 200, body: '#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nclip.ts\n#EXT-X-ENDLIST',
  });
  const openHlsPreview = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { inspectCapturedResource, openHlsPreview } });
  const resource = { ...manifest, contentLength: 381, pageTitle: 'Evening walk' };
  const render = (expanded: boolean) => <I18nProvider locale="en-US">
    <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
      <EmbeddedBrowserResourceCard expanded={expanded} resource={resource} resources={[resource]}
        selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
    </BrowserFeedbackContext.Provider>
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(false)); });
  expect(inspectCapturedResource).not.toHaveBeenCalled();
  await act(async () => { view!.update(render(true)); });
  const details = view!.root.findByType('dl');
  expect(details.findAllByType('dd').map(value => value.children[0])).toEqual(['Evening walk', manifest.mimeType, '0:10']);
  expect(view!.root.findAllByProps({ className: 'resource-card-size' })).toHaveLength(0);
  expect(view!.root.findAllByType('video')).toHaveLength(0);
  expect(inspectCapturedResource).toHaveBeenCalledOnce();
  expect(openHlsPreview).not.toHaveBeenCalled();
});

it('releases the parent preview on removal without reacting to a changed callback identity', async () => {
  const oldOwner = vi.fn();
  const latestOwner = vi.fn();
  const render = (owner: (active: boolean) => void) => <I18nProvider locale="en-US">
    <BrowserFeedbackContext.Provider value={{ toast, writeText: vi.fn() }}>
      <EmbeddedBrowserResourceCard expanded={false} previewActive onPreviewActiveChange={owner} resource={manifest}
        resources={[manifest]} selected={false} onToggleDetails={vi.fn()} onToggleSelection={vi.fn()} />
    </BrowserFeedbackContext.Provider>
  </I18nProvider>;
  await act(async () => { view = TestRenderer.create(render(oldOwner)); });
  await act(async () => { view!.update(render(latestOwner)); });
  expect(oldOwner).not.toHaveBeenCalled();
  expect(latestOwner).not.toHaveBeenCalled();
  await act(async () => { view!.unmount(); });
  expect(latestOwner).toHaveBeenCalledWith(false);
});
