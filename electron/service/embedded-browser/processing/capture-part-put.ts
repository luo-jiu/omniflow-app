import type { ClientRequest } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { createPresignedPut, isRetryablePut } from '../../presigned-put'

type PartBody = Buffer | AsyncIterable<Buffer>
export type PutCapturePart = (
  url: URL, body: PartBody, length: number, type: string | undefined, signal: AbortSignal
) => Promise<string>

export function captureTicketUrl(value: string) {
  // Native URL errors can include the complete input, including a signed query.
  if (!URL.canParse(value)) throw new Error('INVALID_CAPTURE_TICKET')
  const url = new URL(value)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('INVALID_CAPTURE_TICKET')
  }
  return url
}

async function writePart(request: ClientRequest, body: PartBody) {
  if (!Buffer.isBuffer(body)) {
    // Backpressure is mandatory: the next iteration reuses this buffer.
    for await (const bytes of body) {
      await new Promise<void>((done, fail) => request.write(bytes, error => error ? fail(error) : done()))
    }
  }
  await new Promise<void>((done, fail) => {
    request.once('error', fail)
    if (Buffer.isBuffer(body)) request.end(body, done)
    else request.end(done)
  })
}

const sendOnce: PutCapturePart = async (url, body, length, type, signal) => {
  const { request, reply, dispose } = createPresignedPut(url, length, type, signal)
  try {
    const [receipt] = await Promise.all([reply, writePart(request, body)])
    return receipt.etag
  } finally {
    // A rejected response can arrive before the request has flushed its buffer.
    if (!request.writableFinished && !request.closed) {
      await new Promise<void>(resolve => {
        request.once('close', resolve)
        request.destroy()
      })
    }
    dispose()
  }
}

/** Only retry the same buffered PUT, never replay an origin fetch or completion. */
export const putCapturePart: PutCapturePart = async (url, body, length, type, signal) => {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      return await sendOnce(url, body, length, type, signal)
    } catch (error) {
      signal.throwIfAborted()
      if (!Buffer.isBuffer(body) || !isRetryablePut(error) || attempt >= 2) throw new Error('CAPTURE_UPLOAD_FAILED')
      await sleep(250 * 2 ** attempt, undefined, { signal })
    }
  }
}
