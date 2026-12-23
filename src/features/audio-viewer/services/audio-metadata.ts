import { readBinaryResource } from '@/service/request/read-binary-resource';
import { decodeBase64 } from '@/service/request/text-resource-codec';
import { isLocalFileUrl } from '@/shared/local-file-preview';

export interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
}

const BLOCK_SIZE = 64 * 1024;
const utf8 = new TextDecoder();

function matches(bytes: Uint8Array, offset: number, signature: string) {
  for (let i = 0; i < signature.length; i++) if (bytes[offset + i] !== signature.charCodeAt(i)) return false;
  return true;
}

function u32(bytes: Uint8Array, offset: number, littleEndian = false) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(offset, littleEndian);
}

function add(tags: AudioMetadata, field: keyof AudioMetadata, raw: string) {
  for (const part of raw.split('\0')) {
    const value = part.trim().replace(/\s+/g, ' ');
    if (!value || value.length > 512 || /[\p{Cc}\uFFFD]/u.test(value)) continue;
    if (!tags[field]) tags[field] = value;
    else if (field === 'artist' && tags.artist && tags.artist.length + value.length + 3 <= 512
      && !tags.artist.split(' / ').includes(value)) tags.artist += ' / ' + value;
  }
}

// FLAC, Ogg Vorbis and Opus share little-endian, length-prefixed UTF-8 comments.
function comments(bytes: Uint8Array): AudioMetadata {
  const tags: AudioMetadata = {};
  let offset = 4 + u32(bytes, 0, true);
  const count = u32(bytes, offset, true);
  offset += 4;
  for (let i = 0; i < count && offset + 4 <= bytes.length; i++) {
    const size = u32(bytes, offset, true);
    offset += 4;
    if (offset + size > bytes.length) break;
    if (size <= 2048) {
      const field = utf8.decode(bytes.subarray(offset, offset + size));
      const equals = field.indexOf('=');
      const key = field.slice(0, equals).toLowerCase();
      if (equals > 0 && (key === 'artist' || key === 'title' || key === 'album')) add(tags, key, field.slice(equals + 1));
    }
    offset += size;
  }
  return tags;
}

function oggTags(bytes: Uint8Array): AudioMetadata {
  // Lacing values of 255 continue the packet, possibly on another page.
  const packet = new Uint8Array(bytes.length);
  let length = 0;
  let packets = 0;
  let page = 0;
  while (page + 27 <= bytes.length && matches(bytes, page, 'OggS') && u32(bytes, page + 14) === u32(bytes, 14)) {
    const count = bytes[page + 26];
    let cursor = page + 27 + count;
    for (let i = 0; i < count && cursor < bytes.length; i++) {
      const size = bytes[page + 27 + i];
      const segment = bytes.subarray(cursor, cursor + size);
      packet.set(segment, length);
      length += segment.length;
      cursor += size;
      if (size === 255 && cursor < bytes.length) continue;
      const content = packet.subarray(0, length);
      if (matches(content, 0, 'OpusTags')) return comments(content.subarray(8));
      if (matches(content, 0, '\x03vorbis')) return comments(content.subarray(7));
      if (++packets === 2) return {};
      length = 0;
    }
    page = cursor;
  }
  return {};
}

function flacTags(bytes: Uint8Array): AudioMetadata {
  for (let offset = 4; offset + 4 <= bytes.length;) {
    const flags = bytes[offset];
    const length = u32(bytes, offset) & 0xffffff;
    offset += 4;
    if ((flags & 127) === 4) return comments(bytes.subarray(offset, offset + length));
    if (flags & 128) break;
    offset += length;
  }
  return {};
}

// ID3v2.4 uses seven bits per size byte, v2.3 uses all eight for frame lengths.
function syncSafe(bytes: Uint8Array, offset: number) {
  let value = 0;
  for (const byte of bytes.subarray(offset, offset + 4)) {
    if (byte > 127) throw new Error('Invalid ID3 length');
    value = value * 128 + byte;
  }
  return value;
}

function id3Tags(bytes: Uint8Array): AudioMetadata {
  const tags: AudioMetadata = {};
  const version = bytes[3];
  if (version < 2 || version > 4 || bytes[5] & 0x80) return tags;
  const end = Math.min(bytes.length, 10 + syncSafe(bytes, 6));
  const header = version === 2 ? 6 : 10;
  let offset = 10;
  if (bytes[5] & 0x40) offset += version === 4 ? syncSafe(bytes, offset) : 4 + u32(bytes, offset);
  while (offset + header <= end && bytes[offset]) {
    const id = utf8.decode(bytes.subarray(offset, offset + (version === 2 ? 3 : 4)));
    const size = version === 2 ? u32(bytes, offset + 2) & 0xffffff
      : version === 4 ? syncSafe(bytes, offset + 4) : u32(bytes, offset + 4);
    const flagged = version !== 2 && bytes[offset + 9];
    offset += header;
    if (!size || offset + size > end) break;
    const field = id === 'TPE1' || id === 'TP1' ? 'artist' : id === 'TIT2' || id === 'TT2' ? 'title'
      : id === 'TALB' || id === 'TAL' ? 'album' : undefined;
    if (field && !flagged && size <= 2048) {
      const encoding = ['latin1', bytes[offset + 1] === 0xfe ? 'utf-16be' : 'utf-16le', 'utf-16be', 'utf-8'][bytes[offset]];
      if (encoding) add(tags, field, new TextDecoder(encoding).decode(bytes.subarray(offset + 1, offset + size)));
    }
    offset += size;
  }
  return tags;
}

function* boxes(bytes: Uint8Array) {
  for (let offset = 0; offset + 8 <= bytes.length;) {
    const size = u32(bytes, offset);
    const header = size === 1 ? 16 : 8;
    const length = size === 1 ? u32(bytes, offset + 8) * 2 ** 32 + u32(bytes, offset + 12) : size;
    const next = offset + length;
    if (length < header || !Number.isSafeInteger(next)) return;
    const name = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    yield { name, start: offset + header, next, body: bytes.subarray(offset + header, next) };
    offset = next;
  }
}

function child(bytes: Uint8Array, type: string) {
  for (const box of boxes(bytes)) if (box.name === type) return box;
}

async function m4aTags(head: Uint8Array, read: (offset: number) => Promise<Uint8Array | undefined>) {
  const tags: AudioMetadata = {};
  // Skip audio data in non-faststart files, then large seek tables in long tracks.
  const dataEnd = child(head, 'mdat')?.next;
  const offset = dataEnd && dataEnd >= head.length && !child(head, 'moov') ? dataEnd : 0;
  const block = offset ? await read(offset) : head;
  const movie = block && child(block, 'moov');
  if (!movie) return tags;
  const trackEnd = child(movie.body, 'trak')?.next;
  const body = trackEnd && trackEnd >= movie.body.length && !child(movie.body, 'udta')
    ? await read(offset + movie.start + trackEnd) : movie.body;
  if (!body) return tags;
  const meta = child(child(body, 'udta')?.body ?? body, 'meta')?.body;
  const list = meta && child(meta.subarray(4), 'ilst')?.body;
  if (!list) return tags;
  for (const { name, body } of boxes(list)) {
    const field = name === '©ART' ? 'artist' : name === '©nam' ? 'title' : name === '©alb' ? 'album' : undefined;
    if (!field) continue;
    const atom = child(body, 'data');
    const data = atom && atom.next <= body.length && atom.body;
    if (!data || data.length <= 8 || data.length > 2056) continue;
    const type = u32(data, 0);
    if (type === 1 || type === 2) add(tags, field, (type === 1 ? utf8 : new TextDecoder('utf-16be')).decode(data.subarray(8)));
  }
  return tags;
}

function validRange(range: string, start: number, size: number) {
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(range);
  return match && Number(match[1]) === start && Number(match[2]) === start + size - 1
    && (match[3] === '*' || Number(match[3]) >= start + size);
}

async function readBlock(url: string, start: number, signal: AbortSignal) {
  if (signal.aborted || !Number.isSafeInteger(start + BLOCK_SIZE)) return;
  if (isLocalFileUrl(url)) {
    const response = await fetch(url, {
      signal, credentials: 'omit', redirect: 'error', headers: { Range: `bytes=${start}-${start + BLOCK_SIZE - 1}` },
    });
    const size = Number(response.headers.get('content-length'));
    if (response.status !== 206 || !(size > 0 && size <= BLOCK_SIZE)
      || !validRange(response.headers.get('content-range') ?? '', start, size)) {
      await response.body?.cancel();
      return;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === size) return bytes;
    return;
  }
  return readBinaryResource(url, { signal, rangeStart: start, maxBytes: BLOCK_SIZE }, response => {
    const { base64, headers, status, truncated, receivedBytes } = response;
    // The desktop transport caps the body even if a server ignores Range.
    if (!base64 || base64.length > Math.ceil(BLOCK_SIZE / 3) * 4 || receivedBytes > BLOCK_SIZE) return;
    if (status === 206) {
      if (truncated || !validRange(String(headers?.['content-range']), start, receivedBytes)) return;
    } else if (status !== 200 || start !== 0) return;
    const bytes = decodeBase64(base64);
    if (bytes.length === receivedBytes) return bytes;
  });
}

export async function readAudioMetadata(url: string, signal: AbortSignal): Promise<AudioMetadata> {
  try {
    const source = new URL(url);
    if (source.username || source.password || (!isLocalFileUrl(url) && !['https:', 'http:'].includes(source.protocol))) return {};
    const job = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    const bytes = await readBlock(url, 0, job);
    if (!bytes || job.aborted) return {};
    if (matches(bytes, 0, 'OggS')) return oggTags(bytes);
    if (matches(bytes, 0, 'fLaC')) return flacTags(bytes);
    if (matches(bytes, 0, 'ID3')) return id3Tags(bytes);
    if (matches(bytes, 4, 'ftyp')) {
      const tags = await m4aTags(bytes, offset => readBlock(url, offset, job));
      return job.aborted ? {} : tags;
    }
  } catch { /* Metadata is optional. A damaged tag or cancelled request must not block playback. */ }
  return {};
}
