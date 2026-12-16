type ByteRange = { start: number; end: number; total: number }

export function hasIdentityEncoding(response: Response) {
  const encoding = response.headers.get('content-encoding')?.trim().toLowerCase()
  return !encoding || encoding === 'identity'
}

// A manifest can specify the exact fragment it needs without knowing the entire
// resource size. A full-file save must know the total to rule out truncation.
export function byteRange(response: Response): ByteRange | undefined
export function byteRange(response: Response, allowUnknownTotal: true): { start: number; end: number; total?: number } | undefined
export function byteRange(response: Response, allowUnknownTotal = false) {
  if (response.status !== 206 || !response.body || !hasIdentityEncoding(response)) return
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(response.headers.get('content-range')?.trim() ?? '')
  if (!match) return
  const start = Number(match[1])
  const end = Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end + 1) || start > end) return
  const length = response.headers.get('content-length')
  if (length !== null && (!/^\d+$/.test(length) || Number(length) !== end - start + 1)) return
  if (allowUnknownTotal && match[3] === '*') return { start, end, total: undefined }
  const total = Number(match[3])
  if (!Number.isSafeInteger(total) || end >= total) return
  return { start, end, total }
}
