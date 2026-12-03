import { afterEach, expect, it, vi } from 'vitest';
import { cacheResolvedFaviconDataUrl } from './favicon-cache';

afterEach(() => vi.unstubAllGlobals());

it('keeps credentials and signed icon URLs out of persistent cache keys', () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { length: 0, setItem });
  const icon = { ownerKey: 'fixture', dataUrl: 'data:image/png;base64,AA==' };
  cacheResolvedFaviconDataUrl({ ...icon, pageUrl: 'https://site.test/callback#access_token=secret' });
  expect(setItem).not.toHaveBeenCalled();

  cacheResolvedFaviconDataUrl({
    ...icon,
    pageUrl: 'https://site.test/article?edition=5',
    iconUrl: 'https://cdn.test/icon?X-Amz-Signature=secret',
  });
  const keys = setItem.mock.calls.map(([key]) => key);
  expect(keys).toHaveLength(2);
  expect(keys.join(' ')).not.toContain('secret');
  expect(keys.join(' ')).toContain('article?edition=5');
});
