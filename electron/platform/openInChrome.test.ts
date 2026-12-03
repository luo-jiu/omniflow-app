import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openEmbeddedBrowserSiteInChrome } from './openInChrome'

const host = vi.hoisted(() => ({ execFile: vi.fn(), spawn: vi.fn() }))
vi.mock('node:child_process', () => host)

const source = 'https://example.org/sign-in?lang=zh&next=/inbox'

function processResult(error?: string) {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() })
  queueMicrotask(() => {
    if (error) child.emit('error', Object.assign(new Error(), { code: error }))
    else child.emit('spawn')
  })
  return child
}

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
})

describe('opening the initiating site in Google Chrome', () => {
  it('uses macOS Launch Services with the Chrome bundle identifier and a single URL argument', async () => {
    host.execFile.mockImplementation((_bin, _args, _options, callback) => callback(null, '', ''))
    await expect(openEmbeddedBrowserSiteInChrome(source, 'darwin')).resolves.toBe('opened')
    expect(host.execFile).toHaveBeenCalledWith('/usr/bin/open', ['-b', 'com.google.Chrome', source],
      { timeout: 5000 }, expect.any(Function))
  })

  it.each([
    ['LSCopyApplicationURLsForBundleIdentifier() failed while trying to determine the application', 'chrome-unavailable'],
    ['LSOpenURLsWithRole() failed with error -10814', 'chrome-unavailable'],
    ['Launch Services returned a timeout', 'launch-failed'],
  ])('propagates macOS launch outcomes without using a default browser', async (stderr, expected) => {
    host.execFile.mockImplementation((_bin, _args, _options, callback) => callback(new Error(), '', stderr))
    await expect(openEmbeddedBrowserSiteInChrome(source, 'darwin')).resolves.toBe(expected)
    expect(host.execFile).toHaveBeenCalledTimes(1)
    expect(host.spawn).not.toHaveBeenCalled()
  })

  it.each(['javascript:alert(1)', 'file:///tmp/a', '//example.org', 'https://user:password@example.org/'])(
    'rejects non-web URLs, relative URLs and embedded credentials before touching the OS', async url => {
      await expect(openEmbeddedBrowserSiteInChrome(url)).resolves.toBe('invalid-url')
      expect(host.spawn).not.toHaveBeenCalled()
      expect(host.execFile).not.toHaveBeenCalled()
    },
  )

  it('finds per-user Windows Chrome after a missing machine install, without PATH or a shell', async () => {
    vi.stubEnv('ProgramW6432', 'C:\\Program Files')
    vi.stubEnv('ProgramFiles', 'C:\\Program Files')
    vi.stubEnv('ProgramFiles(x86)', 'relative')
    vi.stubEnv('LOCALAPPDATA', 'C:\\Users\\Test\\AppData\\Local')
    host.spawn.mockImplementationOnce(() => processResult('ENOENT')).mockImplementationOnce(() => processResult())
    await expect(openEmbeddedBrowserSiteInChrome(source, 'win32')).resolves.toBe('opened')
    expect(host.spawn.mock.calls.map(([command]) => command)).toEqual([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Users\\Test\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    ])
    expect(host.spawn.mock.lastCall?.slice(1)).toEqual([[source], { shell: false, detached: true, stdio: 'ignore' }])
  })

  it('reports unavailable if no standard Linux Chrome installation exists', async () => {
    host.spawn.mockImplementation(() => processResult('ENOENT'))
    await expect(openEmbeddedBrowserSiteInChrome(source, 'linux')).resolves.toBe('chrome-unavailable')
    expect(host.spawn.mock.calls.map(([command]) => command)).toEqual([
      '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/opt/google/chrome/google-chrome',
    ])
    expect(host.execFile).not.toHaveBeenCalled()
  })

  it('distinguishes OS launch errors from Chrome missing', async () => {
    host.spawn.mockImplementationOnce(() => processResult('EACCES'))
    await expect(openEmbeddedBrowserSiteInChrome(source, 'linux')).resolves.toBe('launch-failed')
    expect(host.spawn).toHaveBeenCalledTimes(1)
    host.spawn.mockImplementationOnce(() => { throw new Error('spawn E2BIG') })
    await expect(openEmbeddedBrowserSiteInChrome(source, 'linux')).resolves.toBe('launch-failed')
  })
})
