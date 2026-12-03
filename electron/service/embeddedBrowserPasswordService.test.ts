import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserCapturedCredential } from './embeddedBrowserPasswordTypes'

const electron = vi.hoisted(() => ({
  getPath: vi.fn<() => string>(),
  isEncryptionAvailable: vi.fn(() => true),
  encryptString: vi.fn((value: string) => Buffer.from(value.split('').reverse().join(''))),
  decryptString: vi.fn((value: Buffer) => value.toString().split('').reverse().join('')),
  promptTouchID: vi.fn(async () => {}),
}))
vi.mock('electron', () => ({
  app: { getPath: electron.getPath }, safeStorage: electron,
  systemPreferences: { promptTouchID: electron.promptTouchID },
}))
vi.mock('../runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }))

let service: typeof import('./embeddedBrowserPasswordService')
let directory: string
let storeFile: string
const login: EmbeddedBrowserCapturedCredential = {
  tabId: 'fixture-tab', username: 'example-user', password: 'sample-one',
  domain: 'app.example.test', pageUrl: 'https://app.example.test/login',
}
const ownTab = (id: string) => id === login.tabId

function confirmSave(credential: EmbeddedBrowserCapturedCredential) {
  const prompt = service.cacheEmbeddedBrowserCredential(credential)
  expect(prompt).not.toBeNull()
  return service.saveCapturedBrowserPassword(prompt!.credentialRequestId, id => id === credential.tabId)
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  directory = mkdtempSync(path.join(tmpdir(), 'omniflow-test-password-store-'))
  storeFile = path.join(directory, 'embedded-browser-passwords.json')
  electron.getPath.mockReturnValue(directory)
  service = await import('./embeddedBrowserPasswordService')
})
afterEach(() => {
  service.forgetEmbeddedBrowserCredentials(login.tabId)
  service.forgetEmbeddedBrowserCredentials('other-tab')
  vi.useRealTimers()
  rmSync(directory, { recursive: true, force: true })
})

describe('browser password storage and confirmation', () => {
  it('waits for confirmation on first save and update and skips unchanged passwords', () => {
    const first = service.cacheEmbeddedBrowserCredential(login)!
    expect(first.update).toBe(false)
    expect(service.listEmbeddedBrowserPasswords()).toEqual([])
    expect(existsSync(storeFile)).toBe(false)
    expect(() => service.saveCapturedBrowserPassword(first.credentialRequestId, () => false)).toThrow()
    const entry = service.saveCapturedBrowserPassword(first.credentialRequestId, ownTab)
    expect(entry).not.toHaveProperty('encryptedPassword')
    expect(service.cacheEmbeddedBrowserCredential({ ...login, pageUrl: 'https://app.example.test/new' })).toBeNull()

    const unchanged = readFileSync(storeFile, 'utf8')
    const changed = service.cacheEmbeddedBrowserCredential({ ...login, password: 'sample-two' })!
    expect(changed.update).toBe(true)
    expect(readFileSync(storeFile, 'utf8')).toEqual(unchanged)
    expect(service.decryptEmbeddedBrowserPasswordForAutoFill(entry.id)).toBe('sample-one')
    expect(service.saveCapturedBrowserPassword(changed.credentialRequestId, ownTab).id).toBe(entry.id)
    expect(service.decryptEmbeddedBrowserPasswordForAutoFill(entry.id)).toBe('sample-two')
    expect(service.listEmbeddedBrowserPasswords()).toHaveLength(1)
  })

  it('rejects superseded, expired and already-consumed prompts', () => {
    vi.useFakeTimers()
    const old = service.cacheEmbeddedBrowserCredential(login)!
    const latest = service.cacheEmbeddedBrowserCredential({ ...login, password: 'next' })!
    expect(() => service.saveCapturedBrowserPassword(old.credentialRequestId, ownTab)).toThrow()
    vi.advanceTimersByTime(60_001)
    expect(() => service.saveCapturedBrowserPassword(latest.credentialRequestId, ownTab)).toThrow()
    expect(existsSync(storeFile)).toBe(false)
    const prompt = service.cacheEmbeddedBrowserCredential(login)!
    service.saveCapturedBrowserPassword(prompt.credentialRequestId, ownTab)
    expect(() => service.saveCapturedBrowserPassword(prompt.credentialRequestId, ownTab)).toThrow()
  })

  it('does not overwrite a different window’s newer save or resurrect a deleted credential', () => {
    const entry = confirmSave(login)
    const older = service.cacheEmbeddedBrowserCredential({ ...login, password: 'stale' })!
    confirmSave({ ...login, password: 'saved-elsewhere', tabId: 'other-tab' })
    expect(() => service.saveCapturedBrowserPassword(older.credentialRequestId, ownTab)).toThrow()
    expect(service.decryptEmbeddedBrowserPasswordForAutoFill(entry.id)).toBe('saved-elsewhere')
    const pending = service.cacheEmbeddedBrowserCredential({ ...login, password: 'replacement' })!
    service.deleteEmbeddedBrowserPassword(entry.id)
    expect(() => service.saveCapturedBrowserPassword(pending.credentialRequestId, ownTab)).toThrow()
    expect(service.listEmbeddedBrowserPasswords()).toEqual([])
  })

  it('keeps old entries manageable and exposes only the exact trusted origin for autofill', () => {
    const urls = [
      'https://app.example.test/login', 'https://app.example.test:4443/login',
      'http://app.example.test/login', 'invalid legacy address', 'https://different.test/login',
    ]
    const passwords = urls.map((pageUrl, i) => ({
      domain: login.domain, username: login.username, id: String(i), pageUrl,
      encryptedPassword: Buffer.from('sample').toString('base64'), createdAt: 1, updatedAt: 2,
    }))
    // Earlier password files may have no saved site exceptions.
    writeFileSync(storeFile, JSON.stringify({ passwords }))
    expect(service.listEmbeddedBrowserPasswords().map(row => row.id)).toEqual(['0', '1', '2', '3', '4'])
    const ids = (origin: string) => service.getEmbeddedBrowserPasswordsForOrigin(origin).map(row => row.id)
    expect(ids('https://app.example.test')).toEqual(['0'])
    expect(ids('https://app.example.test:4443')).toEqual(['1'])
    expect(ids('http://app.example.test')).toEqual([])
    expect(ids('https://different.test')).toEqual([])
    expect(service.deleteEmbeddedBrowserPassword('3')).toBe(true)
  })

  it('only clears captured IDs from the requested website and preserves later accounts', () => {
    const first = confirmSave(login)
    const second = confirmSave({ ...login, username: 'second' })
    const other = confirmSave({ ...login, domain: 'other.test', pageUrl: 'https://other.test/' })
    const later = confirmSave({ ...login, username: 'later' })
    const selected = [first.id, second.id, other.id, 'already gone']
    service.deleteEmbeddedBrowserSitePasswords(login.domain, selected)
    service.deleteEmbeddedBrowserSitePasswords(login.domain, selected)
    expect(service.listEmbeddedBrowserPasswords().map(entry => entry.id)).toEqual([other.id, later.id])
  })

  it('reverses existing ignored-site preferences without reviving an old prompt or changing other sites', async () => {
    const oldDomains = [' MiXeD.example.test ', 'mixed.example.test', 'other.test']
    writeFileSync(storeFile, JSON.stringify({ passwords: [], blacklistedDomains: oldDomains }))
    const sorted = ['mixed.example.test', 'other.test']
    expect(service.listEmbeddedBrowserBlacklistedDomains()).toEqual(sorted)
    expect(service.isEmbeddedBrowserBlacklistedDomain('MIXED.EXAMPLE.TEST')).toBe(true)
    service.removeEmbeddedBrowserBlacklistedDomain('mixed.example.test')
    expect(service.listEmbeddedBrowserBlacklistedDomains()).toEqual(['other.test'])

    const pending = service.cacheEmbeddedBrowserCredential(login)!
    service.addEmbeddedBrowserBlacklistedDomain(login.domain)
    expect(service.cacheEmbeddedBrowserCredential(login)).toBeNull()
    service.removeEmbeddedBrowserBlacklistedDomain(login.domain)
    expect(() => service.saveCapturedBrowserPassword(pending.credentialRequestId, ownTab)).toThrow()
    const fresh = confirmSave(login)
    expect(fresh.domain).toBe(login.domain)
    vi.resetModules()
    service = await import('./embeddedBrowserPasswordService')
    expect(service.listEmbeddedBrowserBlacklistedDomains()).toEqual(['other.test'])
    expect(service.listEmbeddedBrowserPasswords()).toEqual([fresh])
  })

  it('refuses to overwrite unreadable storage and leaves its original bytes available for recovery', () => {
    const damaged = '{"passwords": ['
    writeFileSync(storeFile, damaged)
    expect(() => service.cacheEmbeddedBrowserCredential(login)).toThrow()
    expect(() => service.deleteAllEmbeddedBrowserPasswords()).toThrow()
    expect(readFileSync(storeFile, 'utf8')).toBe(damaged)
  })
})
