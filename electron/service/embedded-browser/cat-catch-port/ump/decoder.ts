// UMP framing and media protobuf fields follow Cat Catch js/ump.js at 33b21ba.
type Identity = { key: string; videoId: string; itag: number }
export type UmpFormat = Identity & { mime: string; total?: number }
export type UmpSegment = Identity & { sequence: number; data: Blob }
export type UmpDecoderHandlers = {
  format: (format: UmpFormat) => void
  segment: (segment: UmpSegment) => void
}

/** One decoder per HTTP response. Header IDs are local to that response. */
export function createUmpDecoder(handlers: UmpDecoderHandlers) {
  const limit = 32 * 1024 * 1024
  const text = new TextDecoder()
  type Fields = Map<number, number | Uint8Array>
  const fields = (bytes: Uint8Array) => {
    const result: Fields = new Map()
    let position = 0
    const integer = () => {
      let value = 0
      for (let i = 0; i < 10 && position < bytes.length; i++) {
        const byte = bytes[position++]
        value += (byte & 127) * (2 ** (i * 7))
        if (byte < 128) return value
      }
      throw new Error('UMP varint')
    }
    while (position < bytes.length) {
      const tag = integer()
      const field = Math.floor(tag / 8)
      const wire = tag % 8
      if (!field || !Number.isSafeInteger(tag)) throw new Error('UMP field')
      if (wire === 0) result.set(field, integer())
      else {
        const size = wire === 2 ? integer() : wire === 5 ? 4 : wire === 1 ? 8 : -1
        if (size < 0 || size > bytes.length - position) throw new Error('UMP size')
        if (wire === 2) result.set(field, bytes.subarray(position, position + size))
        position += size
      }
    }
    return result
  }
  const num = (f: Fields, index: number) => {
    const n = f.get(index)
    return typeof n === 'number' && Number.isSafeInteger(n) ? n : undefined
  }
  const str = (f: Fields, index: number) => {
    const raw = f.get(index)
    return raw instanceof Uint8Array && raw.length <= 2048 ? text.decode(raw) : ''
  }
  const identity = (msg: Fields, metadata: boolean): Identity | undefined => {
    const nested = msg.get(metadata ? 2 : 13)
    const format = nested instanceof Uint8Array ? fields(nested) : undefined
    const videoId = str(msg, metadata ? 1 : 2)
    const itag = format ? num(format, 1) : num(msg, 3)
    if (!videoId || !itag || videoId.length > 128) return
    const lmt = format ? num(format, 2) : num(msg, 4)
    const tags = format ? str(format, 3) : str(msg, 5)
    return { videoId, itag, key: JSON.stringify([videoId, itag, lmt ?? 0, tags]) }
  }
  const open = new Map<number, { identity: Identity; sequence: number; chunks: BlobPart[]; size: number; expected?: number }>()
  let retained = 0
  const remove = (id: number) => {
    const segment = open.get(id)
    if (segment) retained -= segment.size
    open.delete(id)
    return segment
  }
  const part = (type: number, bytes: Uint8Array<ArrayBuffer>) => {
    if (type === 42 || type === 20) {
      const msg = fields(bytes)
      if (type === 42) {
        const info = identity(msg, true)
        const mime = str(msg, 5).trim()
        if (info && /^(?:audio|video)\/(?:mp4|webm)(?:$|\s*;)/i.test(mime)) {
          handlers.format({ ...info, mime, total: num(msg, 4) || undefined })
        }
        return
      }
      const id = num(msg, 1) ?? 0
      remove(id)
      const info = identity(msg, false)
      const sequence = num(msg, 8) ? 0 : num(msg, 9)
      if (!info || (num(msg, 7) ?? 0) > 1 || (num(msg, 14) ?? 0) > limit || id > 255
        || sequence === undefined || (!num(msg, 8) && sequence < 1)) return
      open.set(id, { identity: info, sequence, chunks: [], size: 0, expected: num(msg, 14) })
    } else if (bytes.length && type === 21) {
      const segment = open.get(bytes[0])
      if (!segment) return
      const data = bytes.subarray(1)
      if (retained + data.length > limit || segment.size + data.length > (segment.expected ?? limit)) {
        remove(bytes[0])
        return
      }
      if (data.length) segment.chunks.push(data)
      segment.size += data.length
      retained += data.length
    } else if (bytes.length && type === 22) {
      const segment = remove(bytes[0])
      if (segment?.size && (segment.expected === undefined || segment.expected === segment.size)) {
        handlers.segment({ ...segment.identity, sequence: segment.sequence, data: new Blob(segment.chunks) })
      }
    }
  }
  // Framing integers have a prefix-coded width and little-endian payload.
  const integerBytes = new Uint8Array(5)
  let integerLength = 0
  let type: number | undefined
  let size: number | undefined
  let offset = 0
  let payload: Uint8Array<ArrayBuffer> | undefined
  const push = (data: Uint8Array) => {
    let i = 0
    while (i < data.length) {
      if (size === undefined) {
        const first = integerLength ? integerBytes[0] : data[i]
        const width = first < 128 ? 1 : first < 192 ? 2 : first < 224 ? 3 : first < 240 ? 4 : 5
        while (integerLength < width && i < data.length) integerBytes[integerLength++] = data[i++]
        if (integerLength < width) break
        let value = width === 5 ? 0 : first & (255 >> width)
        let factor = width === 5 ? 1 : (1 << (8 - width))
        for (let j = 1; j < width; j++, factor *= 256) value += integerBytes[j] * factor
        integerLength = 0
        if (type === undefined) { type = value; continue }
        size = value
        // Unknown/control parts can be skipped without buffering their contents.
        if ([20, 21, 22, 42].includes(type)) {
          if (size > limit) { open.clear(); retained = 0 }
          else payload = new Uint8Array(size)
        }
        offset = 0
      }
      const take = Math.min(size - offset, data.length - i)
      payload?.set(data.subarray(i, i + take), offset)
      offset += take
      i += take
      if (offset === size) {
        if (payload) {
          try { part(type!, payload) } catch { /* Invalid metadata affects this part only. */ }
        }
        type = size = payload = undefined
      }
    }
  }
  return { push, end() { open.clear(); retained = 0; payload = undefined } }
}
