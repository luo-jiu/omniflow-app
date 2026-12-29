import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE } from '@/features/file-transfer/model/browser-drag-transfer';
import {
  extractExternalBrowserResourceDrop,
  hasExternalUploadData,
  stageExternalBrowserResourceUploadCandidates,
} from './external-browser-resource-upload.api';

const source = 'https://images.example.test/photo.jpg?size=2';
const stagePageDrag = vi.fn();
const stageDroppedImage = vi.fn();

beforeEach(() => {
  vi.stubGlobal('window', {
    electronChromeCollector: { stageDroppedImage },
    electronEmbeddedBrowser: { stagePageDrag },
  });
  stagePageDrag.mockResolvedValue([]);
  stageDroppedImage.mockResolvedValue({
    ok: true, fileName: 'photo.jpg', filePath: '/fixture/photo.jpg', size: 8, mimeType: 'image/jpeg', cleanupPath: '/fixture',
  });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function transfer(values: Record<string, string>) {
  return {
    types: Object.keys(values),
    getData: (type: string) => values[type] || '',
  } as unknown as DataTransfer;
}

it('stages a matching single image URI once without opening a browser session', async () => {
  const data = transfer({ 'text/uri-list': '# image\r\n' + source, 'text/plain': source });
  expect(hasExternalUploadData(data)).toBe(true);
  const drop = extractExternalBrowserResourceDrop(data);
  data.getData = () => { throw new Error('expired drop'); };
  await expect(stageExternalBrowserResourceUploadCandidates(drop)).resolves.toEqual([{
    cleanupPath: '/fixture',
    relativePath: 'photo.jpg',
    file: { name: 'photo.jpg', path: '/fixture/photo.jpg', size: 8, type: 'image/jpeg' },
  }]);
  expect(stageDroppedImage.mock.calls).toEqual([[source]]);
  expect(stagePageDrag.mock.calls).toEqual([[{ requireCapturedSourceUrl: source }]]);
});

it('uses an exact captured drag instead of starting a second read', async () => {
  stagePageDrag.mockResolvedValueOnce([{
    filePath: '/fixture/captured.png', fileName: 'captured.png', size: 17, mimeType: 'image/png', cleanupPath: '/fixture',
  }]);
  const drop = extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': source }));
  await expect(stageExternalBrowserResourceUploadCandidates(drop)).resolves.toMatchObject([{
    cleanupPath: '/fixture', relativePath: 'captured.png', file: { size: 17 },
  }]);
  expect(stagePageDrag.mock.calls).toEqual([[{ requireCapturedSourceUrl: source }]]);
  expect(stageDroppedImage).not.toHaveBeenCalled();
});

it('stops on a denied or invalid capture reply or a workspace switch during the lookup', async () => {
  const drop = extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': source }));
  stagePageDrag.mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce({ length: 0 });
  await expect(stageExternalBrowserResourceUploadCandidates(drop)).rejects.toThrow('denied');
  await expect(stageExternalBrowserResourceUploadCandidates(drop)).rejects.toMatchObject({ code: 'internalError' });
  await expect(stageExternalBrowserResourceUploadCandidates(drop, () => false)).rejects.toMatchObject({ code: 'sessionChanged' });
  expect(stageDroppedImage).not.toHaveBeenCalled();
});

it('uses only the explicit extensionless image inside a download link, even if the outer URL looks like a file', async () => {
  const src = 'https://images.example.test/render?size=3';
  const href = 'https://example.test/page.pdf';
  const markup = '<a href="' + href + '" download><img src="' + src + '"></a>';
  // Vitest runs without a DOM. Model the detached template fragment, with no network-capable elements.
  const link = { getAttribute: (name: string) => name === 'href' ? href : null, contains: () => true };
  const image = { getAttribute: (name: string) => name === 'src' ? src : null, closest: () => link };
  const template = {
    innerHTML: '',
    content: {
      querySelector: () => null,
      querySelectorAll: (selector: string) => {
        if (selector === 'img') return [image];
        if (selector === 'a[href][download]') return [link];
        return [];
      },
    },
  };
  vi.stubGlobal('document', { createElement: () => template });
  for (const uris of [href, src + '\n' + href]) {
    const data = transfer({ 'text/html': markup, 'text/uri-list': uris, 'text/plain': href });
    expect(hasExternalUploadData(data)).toBe(true);
    const drop = extractExternalBrowserResourceDrop(data);
    expect(template.innerHTML).toBe(markup);
    expect(drop.fallbackResources).toEqual([expect.objectContaining({ sourceUrl: src })]);
    await stageExternalBrowserResourceUploadCandidates(drop);
  }
  expect(stageDroppedImage.mock.calls).toEqual([[src], [src]]);
  expect(stagePageDrag.mock.calls).toEqual([[{ requireCapturedSourceUrl: src }], [{ requireCapturedSourceUrl: src }]]);
});

it.each(['blockedSource', 'cancelled', 'notImage'])('never uses a session to retry a rejected public image (%s)', async error => {
  stageDroppedImage.mockResolvedValueOnce({ ok: false, error });
  const drop = extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': source }));
  await expect(stageExternalBrowserResourceUploadCandidates(drop)).rejects.toMatchObject({ code: error });
  expect(stageDroppedImage).toHaveBeenCalledOnce();
  expect(stagePageDrag.mock.calls).toEqual([[{ requireCapturedSourceUrl: source }]]);
});

it('does not infer an image from an ordinary page URL, conflicting URLs or a URL with user info', () => {
  const page = 'https://example.test/page';
  expect(extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': page })).fallbackResources).toEqual([]);
  expect(extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': source, 'text/plain': page })).fallbackResources).toEqual([]);
  const userInfo = 'https://fixture@example.test/image.jpg';
  expect(extractExternalBrowserResourceDrop(transfer({ 'text/uri-list': userInfo })).fallbackResources).toEqual([]);
});

it('keeps embedded drags on their original bridge, including a preserved type without its payload', async () => {
  const session = { sessionId: 'fixture-session', tabId: 'fixture-tab' };
  for (const marker of [JSON.stringify({ ...session, sourceUrl: source }), '']) {
    const data = transfer({ [EMBEDDED_BROWSER_PAGE_DRAG_DATA_TYPE]: marker, 'text/uri-list': source });
    await stageExternalBrowserResourceUploadCandidates(extractExternalBrowserResourceDrop(data));
  }
  expect(stagePageDrag.mock.calls[0][0]).toMatchObject(session);
  expect(stagePageDrag).toHaveBeenCalledTimes(2);
  expect(stageDroppedImage).not.toHaveBeenCalled();
});

it.each(['document.pdf', 'icon.svg', 'photo.bmp', 'photo.avif', 'photo.jpg\nhttps://example.test/second.gif'])(
  'preserves non-target and mixed web resource staging for %s', async path => {
    const data = transfer({ 'text/uri-list': 'https://example.test/' + path });
    const drop = extractExternalBrowserResourceDrop(data);
    await stageExternalBrowserResourceUploadCandidates(drop);
    expect(stagePageDrag.mock.calls[0][0].fallbackResources).toHaveLength(path.includes('\n') ? 2 : 1);
    expect(stageDroppedImage).not.toHaveBeenCalled();
  },
);
