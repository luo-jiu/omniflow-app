import { expect, it } from 'vitest';
import { addressCaretAtX, presentBrowserAddress } from './browser-address-presentation';

it.each([
  ['https://www.example.com/path?term=A%26B#c', '', 'example.com', '/path?term=A%26B#c'],
  ['https://www.example.com:443/?q=%2f', '', 'example.com:443', '/?q=%2f'],
  ['http://www.news.example.co.uk:8080/path', 'http://', 'www.news.example.co.uk:8080', '/path'],
  ['https://media.example.co.uk/track', '', 'media.example.co.uk', '/track'],
  ['https://example.com.evil.test/a', '', 'example.com.evil.test', '/a'],
  ['https://[2001:db8::1]:8080/?t=x', '', '[2001:db8::1]:8080', '/?t=x'],
  ['https://xn--bcher-kva.example/path', '', 'xn--bcher-kva.example', '/path'],
  ['https://identity.example:p%40ss@actual.test/landing', 'https://', 'actual.test', '/landing'],
])('decorates the verified host and maps displayed characters back to %s', (raw, prefix, host, tail) => {
  const projected = presentBrowserAddress(raw)!;
  expect(projected).toMatchObject({ prefix, host, tail, value: prefix + host + tail });
  expect(raw.slice(projected.rawIndex(prefix.length))).toBe(host + tail);
  expect(projected.rawIndex(projected.value.length)).toBe(raw.length);
});

it.each(['https://127.1/path', 'https://%65xample.com', 'https://a.test\\@b.test/path',
  'https://x.test/\u202ey', 'file:///Downloads/a', 'a search draft'])('keeps ambiguous or non-web text explicit: %s', value => {
  expect(presentBrowserAddress(value)).toBeNull();
});

it('recovers the clicked character from a native double-click word selection, including the text inset and scroll', () => {
  const field = {
    value: 'example.test',
    selectionStart: 0, selectionEnd: 7, scrollLeft: 5,
    getBoundingClientRect: () => ({ left: 100 }),
    ownerDocument: {
      defaultView: { getComputedStyle: () => ({ font: '14px sans-serif', paddingLeft: '32px', borderLeftWidth: '1px' }) },
      createElement: () => ({ getContext: () => ({ measureText: (value: string) => ({ width: value.length * 7 }) }) }),
    },
  } as unknown as HTMLInputElement;
  expect(addressCaretAtX(field, 156)).toBe(4);
});
