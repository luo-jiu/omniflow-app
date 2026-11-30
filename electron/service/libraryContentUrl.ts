export function isLibraryContentUrl(url: URL, apiBaseUrl: string | URL) {
  const base = new URL(apiBaseUrl);
  const token = url.searchParams.get('token');
  return url.origin === base.origin && ['http:', 'https:'].includes(url.protocol)
    && url.pathname === `${base.pathname.replace(/\/+$/, '')}/v1/directory/content`
    && !url.username && !url.password && !url.hash
    && url.searchParams.size === 1 && token !== null && /^[A-Za-z0-9_-]{1,4096}$/.test(token);
}
