export function fragmentDisplayName(url: string) {
  try {
    const { protocol, pathname } = new URL(url)
    if (protocol !== 'http:' && protocol !== 'https:') return ''
    return pathname.split('/').slice(-2).filter(Boolean).map(part => {
      let decoded = part
      try { decoded = decodeURIComponent(part) } catch { /* Keep malformed escapes as written. */ }
      return decoded.split(/[?;#]/, 1)[0].slice(-180)
    }).join('/')
  } catch {
    return ''
  }
}
