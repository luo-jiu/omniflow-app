// Shared verbatim with the standalone Node host. No Electron or third-party dependencies.
import { lstatSync, readFileSync } from 'node:fs'
import { endianness, homedir } from 'node:os'
import { join } from 'node:path'
import { TextDecoder } from 'node:util'

export const HOST = 'com.loyce.omniflow.collector'
export const ORIGIN = 'chrome-extension://mppmdlkeledempobhcagjgccoeamhaib/'
export const MARKER = HOST + '\n' + ORIGIN + '\n'
export const REQUEST_LIMIT = 64 * 1024
export const LOCAL_LIMIT = REQUEST_LIMIT + 1024
export const RESPONSE_LIMIT = 1024 * 1024
export const READ_MS = 5000
export const REPLY_MS = 100_000

export function directory() {
  return join(homedir(), '.of-collector')
}

function privateStat(path) {
  const stat = lstatSync(path)
  if (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077))) {
    throw new Error('unsafePermissions')
  }
  return stat
}

export function checkDirectory() {
  if (!privateStat(directory()).isDirectory()) throw new Error('unsafeDirectory')
}

function readPrivate(name) {
  checkDirectory()
  const path = join(directory(), name)
  const stat = privateStat(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) throw new Error('unsafeFile')
  return readFileSync(path, 'utf8')
}

export function installed() {
  try {
    return readPrivate('enabled') === MARKER
  } catch {
    return false
  }
}

export function readSession() {
  const { pid, token } = JSON.parse(readPrivate('session'))
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff ||
      typeof token !== 'string' || !/^[0-9a-f]{96}$/.test(token)) {
    throw new Error('invalidSession')
  }
  return { pid, token }
}

export function endpoint({ pid, token }) {
  // Never connect to a supplied path. The public pipe name omits 256 bits of the secret.
  if (process.platform === 'win32') return '\\\\.\\pipe\\omniflow-collector-' + token.slice(0, 32)
  const path = join(directory(), pid.toString(36))
  // libuv silently truncates overlong socket names.
  if (Buffer.byteLength(path) > (process.platform === 'darwin' ? 103 : 107)) throw new Error('pathTooLong')
  return path
}

const littleEndian = endianness() === 'LE'

export function encodeFrame(value, limit) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalidRequest')
  const json = JSON.stringify(value)
  const length = Buffer.byteLength(json)
  if (length > limit || json[0] !== '{') throw new Error('invalidRequest')
  const frame = Buffer.allocUnsafe(length + 4)
  if (littleEndian) frame.writeUInt32LE(length)
  else frame.writeUInt32BE(length)
  frame.write(json, 4)
  return frame
}

// Native Messaging sends one request without closing stdin. Read exactly one bounded frame,
// even when the four-byte size and individual UTF-8 characters span multiple writes.
export function readFrame(stream, limit, timeout) {
  return new Promise((resolve, reject) => {
    const header = Buffer.alloc(4)
    let payload
    let offset = 0
    const timer = setTimeout(() => finish(new Error('timeout')), timeout)
    function finish(error, value) {
      clearTimeout(timer)
      stream.pause()
      stream.off('data', receive)
      stream.off('error', finish)
      stream.off('end', incomplete)
      stream.off('close', incomplete)
      if (error) reject(error)
      else resolve(value)
    }
    function incomplete() {
      finish(new Error('invalidRequest'))
    }
    function receive(chunk) {
      try {
        if (!payload) {
          const count = chunk.copy(header, offset)
          offset += count
          if (offset < 4) return
          const length = littleEndian ? header.readUInt32LE() : header.readUInt32BE()
          if (!length || length > limit) return incomplete()
          payload = Buffer.allocUnsafe(length)
          chunk = chunk.subarray(count)
          offset = 0
        }
        if (offset + chunk.length > payload.length) return incomplete()
        offset += chunk.copy(payload, offset)
        if (offset !== payload.length) return
        const value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(payload))
        if (!value || typeof value !== 'object' || Array.isArray(value)) return incomplete()
        finish(null, value)
      } catch {
        incomplete()
      }
    }
    stream.on('error', finish)
    stream.on('end', incomplete)
    stream.on('close', incomplete)
    stream.on('data', receive)
  })
}
