import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectorReply } from '../../../src/shared/chrome-collector'
import { DIRECTORY_MENU_ICON_THEMES } from '../../../src/shared/directory-menu'
import { parseCollectorRequest, projectCollectorReply } from './commands'
import { isCollectorInstalled, startCollectorTransport } from './transport'
import {
  HOST, ORIGIN, LOCAL_LIMIT, REQUEST_LIMIT, RESPONSE_LIMIT, REPLY_MS, directory,
  encodeFrame, endpoint, readFrame, readSession,
} from './transport-protocol.mjs'

const tool = fileURLToPath(new URL('../../../tools/chrome-collector/register.mjs', import.meta.url))
const header = (length: number) => Buffer.from(new Uint32Array([length]).buffer)
const frame = (value: unknown) => {
  const payload = Buffer.from(JSON.stringify(value))
  return Buffer.concat([header(payload.length), payload])
}

it('counts UTF-8 bytes, accepts split headers/code points and limits incomplete reads', async () => {
  const message = { title: '链接🔗' }
  const bytes = frame(message)
  expect(encodeFrame(message, bytes.length - 4)).toEqual(bytes)
  const input = new PassThrough()
  const output = readFrame(input, REQUEST_LIMIT, 1000)
  for (const byte of bytes) input.write(Buffer.of(byte))
  await expect(output).resolves.toEqual(message)
  await expect(readFrame(new PassThrough(), 16, 5)).rejects.toThrow('timeout')
})

describe('collector folder protocol', () => {
  const location = { libraryId: 8, parentId: 17, libraryName: 'Design', path: '/Art' }
  const legacy = { action: 'folders', libraryId: 8, parentId: 17 } as const
  const mixed = { ...legacy, includeFiles: true } as const
  const dir = { type: 'dir', id: 42, name: '作品', icon: 'folder-gallery' } as const
  const file = { type: 'file', name: 'a'.repeat(512) + '.' + 'x'.repeat(80), icon: 'json_schema' } as const
  const folders = [{ id: dir.id, name: dir.name }]
  const reply = (fields: object) => ({ ok: true, location, ...fields } as CollectorReply)

  it('only opts in on a literal true and keeps legacy folder responses directory-only', () => {
    const profileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const connectionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const request = { ...legacy, v: 1, profileId, connectionId }
    for (const includeFiles of [undefined, false, 'true', 1, true]) {
      expect(parseCollectorRequest({ ...request, includeFiles, path: '/private' })).toEqual({
        action: 'dispatch', profileId, connectionId, command: includeFiles === true ? mixed : legacy,
      })
    }
    expect(projectCollectorReply(legacy, reply({ folders, entries: [file] }))).toEqual(reply({ folders }))
    expect(projectCollectorReply(mixed, reply({ folders }))).toEqual(reply({ folders }))
    expect(() => projectCollectorReply(legacy, reply({ entries: [dir, file] }))).toThrow()
    expect(() => projectCollectorReply(legacy, reply({ folders: [{ ...file, id: 18 }] }))).toThrow()
  })

  it('whitelists theme, file display fields and directory identifiers in page order', () => {
    const entries = [file, dir, { ...file, name: 'unknown', icon: 'warning' }]
    for (const iconTheme of DIRECTORY_MENU_ICON_THEMES) {
      expect(projectCollectorReply(mixed, reply({
        entries: [{ ...file, id: 9, filePath: '/private', proof: {} }, { ...dir, path: '/private' }, entries[2]],
        iconTheme, next: 'more', folders, private: true,
      }))).toEqual(reply({ entries, iconTheme, next: 'more' }))
    }
    const page = reply({ entries: Array(50).fill(file) })
    expect(projectCollectorReply(mixed, page)).toEqual(page)
  })

  it('rejects malformed entries without falling back to an apparently valid legacy array', () => {
    for (const invalid of [
      { entries: null }, { entries: [null] }, { entries: Array(51).fill(file) },
      { entries: [dir], iconTheme: 'other' }, { entries: [dir], location: { ...location, libraryId: 77 } },
      { entries: [{ ...dir, type: 'folder' }] }, { entries: [{ ...dir, id: 0 }] },
      { entries: [{ ...dir, icon: 'folder-base-open' }] }, { entries: [{ ...dir, icon: 'warning' }] },
      { entries: [{ ...file, icon: '../file' }] }, { entries: [{ ...file, icon: 'x'.repeat(49) }] },
      { entries: [{ ...file, icon: 'folder-video' }] }, { entries: [{ ...file, name: file.name + 'x' }] },
      ...[' ', '..', 'a/b', 'a\\b', 'a\u202eb', 'a\nb'].map(name => ({ entries: [{ ...dir, name }] })),
    ]) {
      expect(() => projectCollectorReply(mixed, reply({ folders, ...invalid }))).toThrow()
    }
  })
})

// No Windows registry access, including on Windows CI. Both the tool and the launched
// host run with a synthetic HOME and no inherited desktop credentials.
describe.skipIf(process.platform === 'win32')('one-shot Chrome native host', () => {
  let home: string
  let manifest: string
  let stop: (() => void) | undefined

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), " '"))
    vi.stubEnv('HOME', home)
    expect(homedir()).toBe(home)
    manifest = join(home, process.platform === 'darwin'
      ? 'Library/Application Support/Google/Chrome' : '.config/google-chrome',
      'NativeMessagingHosts', HOST + '.json')
  })

  afterEach(() => {
    stop?.()
    stop = undefined
    vi.useRealTimers()
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  })

  const environment = () => ({ HOME: home, APP_ROOT: home, VITE_PUBLIC: home })

  function run(action: string) {
    return spawnSync(process.execPath, [tool, action], { env: environment(), encoding: 'utf8' })
  }

  function install() {
    const result = run('install')
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
    expect(isCollectorInstalled()).toBe(true)
    const registered = JSON.parse(readFileSync(manifest, 'utf8'))
    expect(registered).toMatchObject({ type: 'stdio', name: HOST, allowed_origins: [ORIGIN] })
    return registered.path as string
  }

  function host(path: string, input: Buffer, origin = ORIGIN, end = false) {
    return new Promise<unknown>((resolve, reject) => {
      const child = spawn(path, [origin], { env: environment(), timeout: 3500 })
      const stdout: Buffer[] = []
      const stderr: Buffer[] = []
      child.on('error', reject)
      child.stdin.on('error', () => { /* origin can be rejected before reading stdin */ })
      child.stdout.on('data', chunk => stdout.push(chunk))
      child.stderr.on('data', chunk => stderr.push(chunk))
      child.on('close', code => {
        try {
          expect(code).toBe(0)
          expect(Buffer.concat(stderr).length).toBe(0)
          const bytes = Buffer.concat(stdout)
          expect(bytes.subarray(0, 4)).toEqual(header(bytes.length - 4))
          resolve(JSON.parse(bytes.subarray(4).toString()))
        } catch (error) {
          reject(error)
        }
      })
      if (end) child.stdin.end(input)
      else child.stdin.write(input)
    })
  }

  async function local(message: unknown) {
    const client = createConnection(endpoint(readSession()))
    try {
      client.write(encodeFrame(message, LOCAL_LIMIT))
      return await readFrame(client, RESPONSE_LIMIT, REPLY_MS + 2000)
    } finally {
      client.destroy()
    }
  }

  it('requires installation, launches from quoted paths, rotates credentials and stops offline', async () => {
    const handler = vi.fn(async (request: unknown) => ({ ok: true, request }))
    expect(isCollectorInstalled()).toBe(false)
    await expect(startCollectorTransport(handler)).rejects.toThrow('notInstalled')
    const launcher = install()
    expect(install()).toBe(launcher)
    const request = { title: '采集🔗' }
    const offline = { ok: false, error: 'desktopOffline' }
    expect(await host(launcher, frame(request))).toEqual(offline)
    stop = await startCollectorTransport(handler)
    const previous = readSession()
    await expect(startCollectorTransport(handler)).rejects.toThrow('busy')
    for (const path of [directory(), launcher, join(directory(), 'session'), endpoint(previous)]) {
      expect(statSync(path).mode & 0o077).toBe(0)
    }
    expect(await host(launcher, frame(request))).toEqual({ ok: true, request })
    expect(handler).toHaveBeenCalledWith(request)
    expect(handler).toHaveBeenCalledTimes(1)
    stop()
    stop()
    expect(await host(launcher, frame(request))).toEqual(offline)
    stop = await startCollectorTransport(handler)
    const current = readSession()
    expect(current.token).not.toBe(previous.token)
    for (const bad of [
      { token: previous.token, origin: ORIGIN, request },
      { token: current.token, origin: ORIGIN + 'other', request },
      { token: current.token, origin: ORIGIN, request: { data: 'x'.repeat(REQUEST_LIMIT) } },
    ]) {
      expect(await local(bad)).toEqual({ ok: false, error: 'invalidRequest' })
    }
    expect(run('uninstall').status).toBe(0)
    expect(isCollectorInstalled()).toBe(false)
    expect(existsSync(manifest)).toBe(false)
    expect(existsSync(launcher)).toBe(false)
    expect(await local({ token: current.token, origin: ORIGIN, request })).toEqual(offline)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('refuses other origins, bad sizes, truncated and invalid UTF-8 or JSON without dispatch', async () => {
    const launcher = install()
    const handler = vi.fn()
    stop = await startCollectorTransport(handler)
    const invalid = { ok: false, error: 'invalidRequest' }
    expect(await host(launcher, frame({}), ORIGIN.slice(0, -1))).toEqual(invalid)
    for (const bytes of [
      header(0), header(REQUEST_LIMIT + 1), header(42), frame([]), frame(null),
      Buffer.concat([header(9), Buffer.from('{"a":"'), Buffer.of(0xff), Buffer.from('"}')]),
      Buffer.concat([frame({}), frame({})]),
    ]) {
      expect(await host(launcher, bytes, ORIGIN, true)).toEqual(invalid)
    }
    expect(handler).not.toHaveBeenCalled()
  })

  it('sanitizes handler failures and too-large replies without reissuing the request', async () => {
    const launcher = install()
    const handler = vi.fn()
      .mockRejectedValueOnce(new Error('private'))
      .mockResolvedValueOnce({ data: 'x'.repeat(RESPONSE_LIMIT) })
    stop = await startCollectorTransport(handler)
    for (let i = 0; i < 2; i++) {
      expect(await host(launcher, frame({}))).toEqual({ ok: false, error: 'internalError' })
    }
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('bounds in-flight work, returns one timeout and ignores late completions', async () => {
    install()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let finish!: () => void
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    const pending = new Promise<void>(resolve => { finish = resolve })
    const handler = vi.fn(async () => {
      if (handler.mock.calls.length === 8) started()
      await pending
      return { ok: true }
    })
    stop = await startCollectorTransport(handler)
    const message = { token: readSession().token, origin: ORIGIN, request: {} }
    const replies = Promise.all(Array.from({ length: 8 }, () => local(message)))
    await ready
    expect(await local(message)).toEqual({ ok: false, error: 'busy' })
    await vi.advanceTimersByTimeAsync(REPLY_MS)
    expect(await replies).toEqual(Array(8).fill({ ok: false, error: 'timeout' }))
    expect(await local(message)).toEqual({ ok: false, error: 'busy' })
    finish()
    await pending
    expect(await local(message)).toEqual({ ok: true })
    expect(handler).toHaveBeenCalledTimes(9)
  })

  it('cleans up a pending request when the desktop closes', async () => {
    const launcher = install()
    let finish!: () => void
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    stop = await startCollectorTransport(async () => {
      started()
      await new Promise<void>(resolve => { finish = resolve })
      return { ok: true }
    })
    const path = endpoint(readSession())
    const response = host(launcher, frame({}))
    await ready
    stop()
    finish()
    expect(await response).toEqual({ ok: false, error: 'desktopOffline' })
    expect(existsSync(path)).toBe(false)
    expect(existsSync(join(directory(), 'session'))).toBe(false)
  })

  it('does not treat an unrelated private launcher as an existing installation', () => {
    mkdirSync(directory(), { mode: 0o700 })
    const path = join(directory(), 'launch')
    writeFileSync(path, 'fixture')
    expect(run('install').status).toBe(1)
    expect(run('uninstall').status).toBe(1)
    expect(readFileSync(path, 'utf8')).toBe('fixture')
  })

  it('preserves unrelated registrations and refuses public directories', async () => {
    install()
    chmodSync(directory(), 0o755)
    expect(isCollectorInstalled()).toBe(false)
    expect(run('install').status).toBe(1)
    chmodSync(directory(), 0o700)
    writeFileSync(manifest, '{}')
    expect(run('install').status).toBe(1)
    expect(run('uninstall').status).toBe(1)
    expect(isCollectorInstalled()).toBe(false)
    expect(readFileSync(manifest, 'utf8')).toBe('{}')
  })
})
