import { afterEach, expect, it, vi } from 'vitest';
import { LOCAL_TEXT_EDITOR_BYTES, LOCAL_TEXT_PAGE_BYTES, readLocalEditorText, readLocalRange, readLocalTextPage } from './local-preview';

const url = 'omniflow-local-file://preview/example.txt';
const signal = new AbortController().signal;
const pageBytes = LOCAL_TEXT_PAGE_BYTES;

function serve(text: string) {
  const bytes = new TextEncoder().encode(text);
  const fetchRange = vi.fn(async (source: string, options: RequestInit) => {
    expect(source).toBe(url);
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', signal });
    const range = new Headers(options.headers).get('Range')!;
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(range)!;
    const chunk = bytes.slice(Number(first), Number(last) + 1);
    return new Response(chunk, { status: 206, headers: {
      'Content-Length': String(chunk.length), 'Content-Range': `bytes ${first}-${last}/${bytes.length}`,
    } });
  });
  vi.stubGlobal('fetch', fetchRange);
  return { size: bytes.length, fetchRange };
}

afterEach(() => { vi.unstubAllGlobals(); });

it.each(['中', '🙂', '\r\n'])('preserves a split %j when reading pages in either order', async character => {
  const text = 'x'.repeat(pageBytes - 1) + character + '中文';
  const { size, fetchRange } = serve(text);
  const last = await readLocalTextPage(url, size, 1, signal);
  const first = await readLocalTextPage(url, size, 0, signal);
  expect(last).toBe(character + '中文');
  expect(first + last).toBe(text);
  expect(fetchRange).toHaveBeenNthCalledWith(1, url, expect.objectContaining({
    headers: { Range: `bytes=${pageBytes - 3}-${size - 1}` },
  }));
  expect(fetchRange).toHaveBeenNthCalledWith(2, url, expect.objectContaining({ headers: { Range: `bytes=0-${pageBytes}` } }));
});

it('keeps a full code point across any UTF-8 boundary and strips a BOM only at file start', async () => {
  const text = '\uFEFF' + 'x'.repeat(pageBytes - 6) + '🙂' + 'y'.repeat(pageBytes - 1) + '\uFEFF';
  const { size } = serve(text);
  const pages = await Promise.all([0, 1, 2].map(index => readLocalTextPage(url, size, index, signal)));
  expect(pages[1].startsWith('🙂')).toBe(true);
  expect(pages.join('')).toBe(text.slice(1));
});

it('reads empty and small files without a binary API or an oversized request', async () => {
  const text = '文'.repeat(pageBytes);
  const { size, fetchRange } = serve(text);
  expect(await readLocalEditorText(url, 0, signal)).toBe('');
  await expect(readLocalEditorText(url, LOCAL_TEXT_EDITOR_BYTES + 1, signal)).rejects.toThrow();
  await expect(readLocalTextPage(url, size, 3, signal)).rejects.toThrow();
  await expect(readLocalRange('https://example.invalid/', 0, size, signal)).rejects.toThrow();
  expect(fetchRange).not.toHaveBeenCalled();
  expect(await readLocalEditorText(url, size, signal)).toBe(text);
  expect(fetchRange).toHaveBeenCalledOnce();
});

it('rejects a full-file response before buffering bytes and rejects truncated ranges', async () => {
  const full = new Response('ignore');
  const read = vi.spyOn(full, 'arrayBuffer');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(full)
    .mockResolvedValueOnce(new Response('a', { status: 206, headers: { 'Content-Length': '3' } })));
  await expect(readLocalRange(url, 0, 3, signal)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  await expect(readLocalRange(url, 0, 3, signal)).rejects.toThrow();
});
