import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export type MediaPreviewSource = {
  read: (range: string | undefined, signal: AbortSignal) => Promise<Response>
  mimeType?: string
  abort: AbortController
}

type ByteRange = { start?: number; end?: number }

function parseRange(header: string): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : undefined
  const end = match[2] ? Number(match[2]) : undefined
  if ((start !== undefined && !Number.isSafeInteger(start)) || (end !== undefined && !Number.isSafeInteger(end))
    || (start === undefined && !end) || (start !== undefined && end !== undefined && start > end)) return null
  return { start, end }
}

function resolveRange(range: ByteRange, size: number) {
  return {
    start: range.start ?? Math.max(0, size - range.end!),
    end: range.start === undefined ? size - 1 : Math.min(range.end ?? size - 1, size - 1),
  }
}

function validatePartialRange(header: string | null, range: ByteRange | undefined, size: number | undefined) {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(header || '')
  if (!match) return null
  const start = Number(match[1])
  const end = Number(match[2])
  const total = match[3] === '*' ? undefined : Number(match[3])
  const length = end - start + 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || !Number.isSafeInteger(length) || length <= 0
    || (size !== undefined && size !== length) || (total !== undefined && (!Number.isSafeInteger(total) || total <= end))) return null
  if (range && range.start === undefined && total === undefined) return null
  const requestedStart = range && total !== undefined ? resolveRange(range, total).start : range?.start ?? 0
  if (start !== requestedStart || (range?.start !== undefined && range.end !== undefined && end > range.end)) return null
  return { length }
}

async function* sliceBody(stream: Readable, start: number, end: number) {
  let offset = 0
  for await (const bytes of stream as AsyncIterable<Buffer>) {
    const next = offset + bytes.length
    if (next > start) yield bytes.subarray(Math.max(0, start - offset), Math.min(bytes.length, end + 1 - offset))
    if (next > end) return
    offset = next
  }
  throw new Error('Incomplete preview range')
}

export async function streamMediaPreview(request: IncomingMessage, response: ServerResponse, source: MediaPreviewSource) {
  const rangeHeader = request.headers.range
  const range = rangeHeader ? parseRange(rangeHeader) : undefined
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (range === null) { response.writeHead(416).end(); return }
  const requestAbort = new AbortController()
  response.once('close', () => requestAbort.abort())
  const signal = AbortSignal.any([source.abort.signal, requestAbort.signal])
  try {
    const upstream = await source.read(rangeHeader, signal)
    const upstreamRange = upstream.headers.get('content-range')
    const encoded = !/^(?:identity)?$/i.test(upstream.headers.get('content-encoding') ?? '')
    const lengthHeader = upstream.headers.get('content-length')
    const length = !encoded && lengthHeader && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : undefined
    const size = Number.isSafeInteger(length) ? length : undefined
    const invalid = async (status: number) => {
      await upstream.body?.cancel().catch(() => {})
      response.writeHead(status).end()
    }
    if (!upstream.body || (upstream.status !== 200 && upstream.status !== 206)) {
      if (upstream.status === 416 && upstreamRange && /^bytes \*\/\d+$/.test(upstreamRange)) response.setHeader('Content-Range', upstreamRange)
      await invalid(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502)
      return
    }
    const upstreamType = upstream.headers.get('content-type')?.split(';', 1)[0]
    const type = [upstreamType, source.mimeType?.split(';', 1)[0]].find(value => /^(audio|video)\/[\w.+-]+$/i.test(value ?? ''))
    response.setHeader('Content-Type', type || 'application/octet-stream')
    let status = upstream.status
    let slice: { start: number; end: number } | undefined
    if (upstream.status === 206) {
      const returned = validatePartialRange(upstreamRange, range, size)
      if (!returned || encoded) { await invalid(502); return }
      response.setHeader('Content-Range', upstreamRange!)
      response.setHeader('Content-Length', returned.length)
      response.setHeader('Accept-Ranges', 'bytes')
      // The response body starts at offset zero within the returned range.
      slice = { start: 0, end: returned.length - 1 }
    } else if (range && size !== undefined) {
      // Some origins ignore Range. Discard the prefix as a stream, without buffering the full object.
      slice = resolveRange(range, size)
      if (slice.start > slice.end) {
        response.setHeader('Content-Range', 'bytes */' + size)
        await invalid(416)
        return
      }
      status = 206
      response.setHeader('Content-Range', 'bytes ' + slice.start + '-' + slice.end + '/' + size)
      response.setHeader('Content-Length', slice.end - slice.start + 1)
      response.setHeader('Accept-Ranges', 'bytes')
    } else if (size !== undefined) {
      response.setHeader('Content-Length', size)
      response.setHeader('Accept-Ranges', 'bytes')
    }
    if (signal.aborted) { await invalid(410); return }
    response.writeHead(status)
    if (request.method === 'HEAD') {
      await upstream.body.cancel().catch(() => {})
      response.end()
      return
    }
    const stream = Readable.fromWeb(upstream.body as never, { signal })
    await pipeline(slice ? Readable.from(sliceBody(stream, slice.start, slice.end)) : stream, response, { signal })
  } catch {
    if (!response.headersSent && !response.destroyed) response.writeHead(source.abort.signal.aborted ? 410 : 502).end()
    else if (!response.writableEnded) response.destroy()
  }
}
