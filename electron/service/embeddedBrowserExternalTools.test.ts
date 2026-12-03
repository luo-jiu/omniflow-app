import { EventEmitter } from 'node:events'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { shell } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnMock, terminateProcessTreeMock, userDataPath } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  terminateProcessTreeMock: vi.fn(),
  userDataPath: `/tmp/omniflow-external-tools-${process.pid}`,
}))

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
}))

vi.mock('../platform/processTree', () => ({
  terminateDesktopProcessTree: terminateProcessTreeMock,
}))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => userDataPath),
  },
  shell: {
    openExternal: vi.fn(),
  },
}))

import {
  dispatchEmbeddedBrowserExternalTool,
  listEmbeddedBrowserExternalToolSettings,
  resetEmbeddedBrowserExternalToolSettings,
  updateEmbeddedBrowserExternalToolSettings,
} from './embeddedBrowserExternalTools'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'

function createFakeExternalChild() {
  const child = new EventEmitter() as EventEmitter & {
    unref: () => void
  }
  child.unref = vi.fn()
  return child
}

describe('external tool command lifecycle', () => {
  beforeEach(async () => {
    spawnMock.mockReset()
    terminateProcessTreeMock.mockReset()
    await resetEmbeddedBrowserExternalToolSettings()
  })

  it('keeps launched commands registered until their process exits', async () => {
    const child = createFakeExternalChild()
    spawnMock.mockReturnValue(child)
    await updateEmbeddedBrowserExternalToolSettings({
      aria2: { downloadDir: '', enabled: false, label: 'aria2', rpcUrl: '', secret: '' },
      command: { enabled: true, label: 'command', template: 'tool {url}', workingDirectory: '' },
      protocol: { enabled: false, encodePayload: false, label: 'protocol', urlTemplate: 'm3u8dl:{url}' },
    })

    const dispatch = dispatchEmbeddedBrowserExternalTool('command', {
      url: 'https://media.example/video.m3u8',
    })
    await vi.waitFor(() => {
      expect(spawnMock).toHaveBeenCalledTimes(1)
    })
    expect(defaultProcessingTaskRegistry.getSnapshot()).toEqual([
      expect.objectContaining({ kind: 'external-command' }),
    ])
    await expect(dispatch).resolves.toEqual({ status: 'command-started' })
    expect(defaultProcessingTaskRegistry.getSnapshot()).toEqual([
      expect.objectContaining({ kind: 'external-command' }),
    ])
    child.emit('exit', 0, null)
    await vi.waitFor(() => {
      expect(defaultProcessingTaskRegistry.getSnapshot()).toEqual([])
    })
  })

  it('passes literal arguments to a harmless Node fixture on the host without a shell', async () => {
    const { spawn } = await vi.importActual<typeof import('node:child_process')>('node:child_process')
    spawnMock.mockImplementationOnce(spawn)
    const script = join(userDataPath, 'capture argv.cjs')
    const output = join(userDataPath, 'arguments.json')
    await writeFile(script, "require('node:fs').writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)))")
    const original = listEmbeddedBrowserExternalToolSettings()
    updateEmbeddedBrowserExternalToolSettings({ ...original, command: {
      enabled: true, label: 'fixture', workingDirectory: userDataPath,
      template: `"${process.execPath}" "${script}" "${output}" "{fileName}" {headerArgs}`,
    } })
    const resource = { url: 'https://offline.invalid/song', fileName: 'My "Live" Recording.wav', headers: { Accept: 'audio/wav', 'X-Name': 'Demo Session' } }
    await expect(dispatchEmbeddedBrowserExternalTool('command', resource)).resolves.toEqual({ status: 'command-started' })
    expect(spawnMock).toHaveBeenCalledWith(process.execPath, [
      script, output, resource.fileName, '--header', 'Accept: audio/wav', '--header', 'X-Name: Demo Session',
    ], expect.objectContaining({ cwd: userDataPath, shell: false, windowsHide: true }))
    await vi.waitFor(async () => expect(JSON.parse(await readFile(output, 'utf8'))).toEqual([
      resource.fileName, '--header', 'Accept: audio/wav', '--header', 'X-Name: Demo Session',
    ]))
  })

  it('returns a migration hint before starting an unsupported saved template', async () => {
    const original = listEmbeddedBrowserExternalToolSettings()
    updateEmbeddedBrowserExternalToolSettings({ ...original, command: {
      ...original.command, enabled: true, template: 'downloader | formatter',
    } })
    await expect(dispatchEmbeddedBrowserExternalTool('command', { url: 'https://offline.invalid/video' })).resolves.toEqual({
      status: 'failed', reason: 'command-template',
    })
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('lets app shutdown cancel and await an external command', async () => {
    const child = createFakeExternalChild()
    spawnMock.mockReturnValue(child)
    terminateProcessTreeMock.mockImplementation((_child, options) => {
      if (!options.force) {
        queueMicrotask(() => child.emit('exit', null, 'SIGTERM'))
      }
    })
    await updateEmbeddedBrowserExternalToolSettings({
      aria2: { downloadDir: '', enabled: false, label: 'aria2', rpcUrl: '', secret: '' },
      command: { enabled: true, label: 'command', template: 'tool {url}', workingDirectory: '' },
      protocol: { enabled: false, encodePayload: false, label: 'protocol', urlTemplate: 'm3u8dl:{url}' },
    })

    const dispatch = dispatchEmbeddedBrowserExternalTool('command', {
      url: 'https://media.example/video.m3u8',
    })
    await vi.waitFor(() => {
      expect(spawnMock).toHaveBeenCalledTimes(1)
    })
    const cancelled = defaultProcessingTaskRegistry.cancel({ kind: 'external-command' })
    await expect(dispatch).resolves.toEqual({ status: 'failed', reason: 'command' })
    await expect(cancelled).resolves.toBe(1)
    expect(terminateProcessTreeMock).toHaveBeenCalledWith(child, expect.objectContaining({
      force: false,
    }))
  })

  it('encodes the complete custom protocol payload as UTF-8 Base64', async () => {
    const openExternalMock = vi.mocked(shell.openExternal)
    openExternalMock.mockReset()
    await updateEmbeddedBrowserExternalToolSettings({
      aria2: { downloadDir: '', enabled: false, label: 'aria2', rpcUrl: '', secret: '' },
      command: { enabled: false, label: 'command', template: 'tool {url}', workingDirectory: '' },
      protocol: {
        enabled: true,
        encodePayload: true,
        label: 'protocol',
        urlTemplate: 'm3u8dl:{url}',
      },
    })

    const receipt = await dispatchEmbeddedBrowserExternalTool('protocol', {
      title: '示例',
      url: 'https://media.example/视频.m3u8?token=abc',
    })

    const payload = 'https://media.example/视频.m3u8?token=abc'
    expect(receipt).toEqual({ status: 'protocol-opened' })
    expect(openExternalMock).toHaveBeenCalledWith(
      `m3u8dl:${Buffer.from(payload, 'utf8').toString('base64')}`,
    )
  })


})

async function withRpc(
  reply: (request: { id: string; method: string; params: unknown[] }, response: ServerResponse) => void,
  run: () => Promise<void>,
  downloadDir = '',
) {
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    reply(JSON.parse(body), response)
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected loopback server')
    const settings = listEmbeddedBrowserExternalToolSettings()
    updateEmbeddedBrowserExternalToolSettings({
      ...settings, aria2: { ...settings.aria2, enabled: true, downloadDir, rpcUrl: `http://127.0.0.1:${address.port}/jsonrpc` },
    })
    await run()
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const fixture = { url: 'https://fixture.invalid/video', fileName: 'fixture.mp4', headers: { 'X-Test': 'fixture' } }

describe('aria2 dispatch receipts', () => {
  it.each(['', '/server/media'])('only forwards an explicitly configured server directory (%s)', async (downloadDir) => {
    let rpc: { id: string; method: string; params: unknown[] } | undefined
    await withRpc((request, response) => {
      rpc = request
      response.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: 'a1bc000000000001' }))
    }, async () => {
      await expect(dispatchEmbeddedBrowserExternalTool('aria2', fixture)).resolves.toEqual({ status: 'queued', gid: 'a1bc000000000001' })
    }, downloadDir)
    expect(rpc?.method).toBe('aria2.addUri')
    expect(rpc?.params).toEqual([[fixture.url], {
      ...(downloadDir && { dir: downloadDir }), out: fixture.fileName, header: ['X-Test: fixture'],
    }])
  })

  it.each([
    ['login page', () => '<html>login</html>'],
    ['empty body', () => ''],
    ['empty object', () => '{}'],
    ['other request', () => JSON.stringify({ jsonrpc: '2.0', id: 'other', result: 'a1bc000000000001' })],
    ['wrong protocol version', (id: string) => JSON.stringify({ jsonrpc: '1.0', id, result: 'a1bc000000000001' })],
    ['short task ID', (id: string) => JSON.stringify({ jsonrpc: '2.0', id, result: 'bad' })],
    ['zero task ID', (id: string) => JSON.stringify({ jsonrpc: '2.0', id, result: '0000000000000000' })],
    ['contradictory reply', (id: string) => JSON.stringify({ jsonrpc: '2.0', id, result: 'a1bc000000000001', error: { code: 1, message: 'error' } })],
  ] as const)('does not report acceptance for %s', async (_label, reply) => {
    await withRpc((request, response) => response.end(reply(request.id)), async () => {
      await expect(dispatchEmbeddedBrowserExternalTool('aria2', fixture)).resolves.toEqual({ status: 'failed', reason: 'unconfirmed' })
    })
  })

  it('distinguishes an aria2 rejection from a missing HTTP endpoint', async () => {
    await withRpc((request, response) => response.end(JSON.stringify({ id: request.id, jsonrpc: '2.0', error: { code: 1, message: 'fixture' } })), async () => {
      await expect(dispatchEmbeddedBrowserExternalTool('aria2', fixture)).resolves.toEqual({ status: 'failed', reason: 'rejected' })
    })
    await withRpc((_request, response) => response.writeHead(404).end(), async () => {
      await expect(dispatchEmbeddedBrowserExternalTool('aria2', fixture)).resolves.toEqual({ status: 'failed', reason: 'http', httpStatus: 404 })
    })
  })

  it('ends a stalled request at the deadline without retrying a possibly accepted task', async () => {
    let received!: () => void
    const receivedRequest = new Promise<void>(resolve => { received = resolve })
    const reply = vi.fn(() => received())
    await withRpc(reply, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const result = dispatchEmbeddedBrowserExternalTool('aria2', fixture)
        await receivedRequest
        vi.advanceTimersByTime(10_000)
        await expect(result).resolves.toEqual({ status: 'failed', reason: 'timeout' })
        expect(reply).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    })
  })
})

it('keeps the previously saved settings when an update or reset cannot replace the file', async () => {
  const original = resetEmbeddedBrowserExternalToolSettings()
  original.aria2.enabled = true
  updateEmbeddedBrowserExternalToolSettings(original)
  const file = join(userDataPath, 'embedded-browser-external-tools.json')
  const backup = file + '.saved'
  await rename(file, backup)
  try {
    await mkdir(file)
    const changed = { ...original, command: { ...original.command, enabled: true } }
    expect(() => updateEmbeddedBrowserExternalToolSettings(changed)).toThrow()
    expect(() => resetEmbeddedBrowserExternalToolSettings()).toThrow()
    expect(listEmbeddedBrowserExternalToolSettings()).toEqual(original)
  } finally {
    await rm(file, { recursive: true, force: true })
    await rename(backup, file)
  }
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(original)
})

afterAll(() => rm(userDataPath, { force: true, recursive: true }))
