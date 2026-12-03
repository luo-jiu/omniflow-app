/** Only decorate a literal HTTP(S) authority that agrees with the browser's URL parser. */
export function presentBrowserAddress(raw: string) {
  const parts = /^(https?:\/\/)([^/?#]+)([\s\S]*)$/i.exec(raw);
  // eslint-disable-next-line no-control-regex -- control and bidi characters make visual URL offsets ambiguous.
  if (!parts || /[\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(raw)) return null;
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return null; }
  const [, scheme, authority, tail] = parts;
  const userInfoEnd = authority.lastIndexOf('@') + 1;
  const literalHost = authority.slice(userInfoEnd);
  const defaultPort = parsed.protocol === 'https:' ? ':443' : ':80';
  const hostMatches = literalHost.toLowerCase() === parsed.host
    || (!parsed.port && literalHost.toLowerCase() === parsed.hostname + defaultPort);
  if (!hostMatches) return null;

  const plainHttps = parsed.protocol === 'https:' && !userInfoEnd;
  // Keep www.local and all non-www subdomains explicit.
  const omitWww = plainHttps && /^www\.[^.]+\./i.test(literalHost);
  const host = omitWww ? literalHost.slice(4) : literalHost;
  const prefix = plainHttps ? '' : scheme;
  const rawHostStart = scheme.length + userInfoEnd + (omitWww ? 4 : 0);
  return {
    prefix, host, tail, value: prefix + host + tail,
    rawIndex: (index: number) => index < prefix.length ? index : rawHostStart + index - prefix.length,
  };
}

/** A native double-click selects a word before click. Locate the insertion point in that word. */
export function addressCaretAtX(field: HTMLInputElement, x: number) {
  const css = field.ownerDocument.defaultView!.getComputedStyle(field);
  const ctx = field.ownerDocument.createElement('canvas').getContext('2d');
  if (!ctx) return field.selectionStart ?? 0;
  ctx.font = css.font;
  const offset = x - field.getBoundingClientRect().left - parseFloat(css.paddingLeft) - parseFloat(css.borderLeftWidth) + field.scrollLeft;
  const width = (length: number) => ctx.measureText(field.value.slice(0, length)).width;
  let low = field.selectionStart ?? 0, high = field.selectionEnd ?? field.value.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offset < (width(middle) + width(middle + 1)) / 2) high = middle;
    else low = middle + 1;
  }
  return low;
}
