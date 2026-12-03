import crypto from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { app, safeStorage, systemPreferences } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import type {
  EmbeddedBrowserCapturedCredential,
  EmbeddedBrowserPasswordStore,
  EmbeddedBrowserSavedPassword,
  EmbeddedBrowserSavedPasswordEntry,
} from './embeddedBrowserPasswordTypes'

const STORE_FILE_NAME = 'embedded-browser-passwords.json'
const CREDENTIAL_CACHE_TTL_MS = 60_000

let cachedStore: EmbeddedBrowserPasswordStore | null = null
const credentialCache = new Map<string, {
  credential: EmbeddedBrowserCapturedCredential
  expected: EmbeddedBrowserSavedPassword | undefined
  timer: ReturnType<typeof setTimeout>
}>()

function getStorePath() {
  return path.join(app.getPath('userData'), STORE_FILE_NAME)
}

function loadPasswordStore(): EmbeddedBrowserPasswordStore {
  if (cachedStore) {
    return cachedStore
  }
  const storePath = getStorePath()
  if (!existsSync(storePath)) {
    cachedStore = { passwords: [], blacklistedDomains: [] }
    return cachedStore
  }
  try {
    const raw = readFileSync(storePath, 'utf-8')
    const parsed = JSON.parse(raw) as EmbeddedBrowserPasswordStore
    if (!Array.isArray(parsed.passwords) || (parsed.blacklistedDomains !== undefined && !Array.isArray(parsed.blacklistedDomains))) {
      throw new Error('Invalid password store format')
    }
    cachedStore = { ...parsed, blacklistedDomains: parsed.blacklistedDomains ?? [] }
    return cachedStore
  } catch {
    // Parsing errors may contain fragments of the source file.
    runtimeLogger.warn('embedded browser password store unavailable')
    throw new Error('Credential storage unavailable')
  }
}

function savePasswordStore(store: EmbeddedBrowserPasswordStore) {
  const storePath = getStorePath()
  const storeDir = path.dirname(storePath)
  if (!existsSync(storeDir)) {
    mkdirSync(storeDir, { recursive: true })
  }
  const pending = storePath + '.' + crypto.randomUUID() + '.tmp'
  try {
    writeFileSync(pending, JSON.stringify(store), { mode: 0o600 })
    renameSync(pending, storePath)
    cachedStore = store
  } finally {
    rmSync(pending, { force: true })
  }
}

function toEntry(saved: EmbeddedBrowserSavedPassword): EmbeddedBrowserSavedPasswordEntry {
  return {
    id: saved.id,
    domain: saved.domain,
    username: saved.username,
    pageUrl: saved.pageUrl,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
  }
}

export function listEmbeddedBrowserPasswords(): EmbeddedBrowserSavedPasswordEntry[] {
  const store = loadPasswordStore()
  return store.passwords.map(toEntry)
}

export function credentialOrigin(pageUrl: string, domain?: string): string | null {
  try {
    const url = new URL(pageUrl)
    if (domain !== undefined && url.hostname !== domain.toLowerCase()) return null
    if (url.protocol === 'https:') return url.origin
    if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname))) return url.origin
  } catch { /* Old records with no trustworthy page URL remain manageable in Settings. */ }
  return null
}

export function getEmbeddedBrowserPasswordsForOrigin(origin: string) {
  return loadPasswordStore().passwords
    .filter(entry => credentialOrigin(entry.pageUrl, entry.domain) === origin)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(toEntry)
}

export function decryptEmbeddedBrowserPasswordForAutoFill(id: string): string | null {
  if (!safeStorage.isEncryptionAvailable()) {
    return null
  }
  const store = loadPasswordStore()
  const entry = store.passwords.find((p) => p.id === id)
  if (!entry) {
    return null
  }
  try {
    const buffer = Buffer.from(entry.encryptedPassword, 'base64')
    return safeStorage.decryptString(buffer)
  } catch {
    return null
  }
}

function matchingEntry(credential: EmbeddedBrowserCapturedCredential) {
  const origin = credentialOrigin(credential.pageUrl, credential.domain)
  if (!origin) throw new Error('Invalid credential origin')
  return loadPasswordStore().passwords.find(entry => credentialOrigin(entry.pageUrl, entry.domain) === origin && entry.username === credential.username)
}

function savePassword(credential: EmbeddedBrowserCapturedCredential, existing?: EmbeddedBrowserSavedPassword) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Credential storage unavailable')
  const store = loadPasswordStore()
  const now = Date.now()
  const entry: EmbeddedBrowserSavedPassword = {
    id: existing?.id ?? crypto.randomUUID(), createdAt: existing?.createdAt ?? now, updatedAt: now,
    domain: credential.domain, username: credential.username, pageUrl: credential.pageUrl,
    encryptedPassword: safeStorage.encryptString(credential.password).toString('base64'),
  }
  const passwords = existing ? store.passwords.map(item => item.id === existing.id ? entry : item) : [...store.passwords, entry]
  savePasswordStore({ ...store, passwords })
  return toEntry(entry)
}

export function deleteEmbeddedBrowserPassword(id: string): boolean {
  const store = loadPasswordStore()
  const index = store.passwords.findIndex((p) => p.id === id)
  if (index === -1) {
    return false
  }
  savePasswordStore({ ...store, passwords: store.passwords.filter(p => p.id !== id) })
  return true
}

export function deleteEmbeddedBrowserSitePasswords(domain: string, ids: string[]) {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string') || !domain) throw new Error('Invalid password selection')
  const selected = new Set(ids)
  const store = loadPasswordStore()
  const passwords = store.passwords.filter(entry => entry.domain !== domain || !selected.has(entry.id))
  if (passwords.length !== store.passwords.length) savePasswordStore({ ...store, passwords })
}

export function deleteAllEmbeddedBrowserPasswords(): void {
  const store = loadPasswordStore()
  savePasswordStore({ ...store, passwords: [] })
}

export async function getEmbeddedBrowserDecryptedPassword(id: string, verificationReason: string): Promise<string> {
  if (process.platform === 'darwin') {
    await systemPreferences.promptTouchID(verificationReason)
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统加密服务不可用')
  }
  const store = loadPasswordStore()
  const entry = store.passwords.find((p) => p.id === id)
  if (!entry) {
    throw new Error('密码条目不存在')
  }
  const buffer = Buffer.from(entry.encryptedPassword, 'base64')
  return safeStorage.decryptString(buffer)
}

function normalizeDomain(domain: string) {
  return typeof domain === 'string' ? domain.trim().toLowerCase() : ''
}

export function listEmbeddedBrowserBlacklistedDomains(): string[] {
  const domains = loadPasswordStore().blacklistedDomains.map(normalizeDomain).filter(Boolean)
  return [...new Set(domains)].sort((a, b) => a.localeCompare(b))
}

export function removeEmbeddedBrowserBlacklistedDomain(domain: string): void {
  const normalized = normalizeDomain(domain)
  if (!normalized) return
  const store = loadPasswordStore()
  const remaining = store.blacklistedDomains.filter(value => normalizeDomain(value) !== normalized)
  if (remaining.length !== store.blacklistedDomains.length) {
    savePasswordStore({ ...store, blacklistedDomains: remaining })
  }
}

export function addEmbeddedBrowserBlacklistedDomain(domain: string): void {
  const normalized = normalizeDomain(domain)
  if (!normalized) return
  const store = loadPasswordStore()
  if (!isEmbeddedBrowserBlacklistedDomain(normalized)) {
    savePasswordStore({ ...store, blacklistedDomains: [...store.blacklistedDomains, normalized] })
  }
  forgetMatchingCredentials(credential => normalizeDomain(credential.domain) === normalized)
}

export function isEmbeddedBrowserBlacklistedDomain(domain: string): boolean {
  const normalized = normalizeDomain(domain)
  return Boolean(normalized) && loadPasswordStore().blacklistedDomains.some(value => normalizeDomain(value) === normalized)
}

export function cacheEmbeddedBrowserCredential(
  credential: EmbeddedBrowserCapturedCredential,
) {
  if (!safeStorage.isEncryptionAvailable() || isEmbeddedBrowserBlacklistedDomain(credential.domain)) return null
  // Only the latest submitted login in a tab can be confirmed.
  forgetEmbeddedBrowserCredentials(credential.tabId)
  const existing = matchingEntry(credential)
  if (existing && decryptEmbeddedBrowserPasswordForAutoFill(existing.id) === credential.password) return null
  const requestId = crypto.randomUUID()
  const timer = setTimeout(() => credentialCache.delete(requestId), CREDENTIAL_CACHE_TTL_MS)
  credentialCache.set(requestId, { credential, expected: existing, timer })
  return { credentialRequestId: requestId, update: Boolean(existing) }
}

function forgetMatchingCredentials(matches: (credential: EmbeddedBrowserCapturedCredential) => boolean) {
  for (const [id, entry] of credentialCache) {
    if (matches(entry.credential)) {
      clearTimeout(entry.timer)
      credentialCache.delete(id)
    }
  }
}

export function forgetEmbeddedBrowserCredentials(tabId: string) {
  forgetMatchingCredentials(credential => credential.tabId === tabId)
}

export function saveCapturedBrowserPassword(id: string, ownsTab: (tabId: string) => boolean) {
  const pending = credentialCache.get(id)
  if (!pending || !ownsTab(pending.credential.tabId)) throw new Error('Credential prompt expired')
  const { credential, expected } = pending
  if (isEmbeddedBrowserBlacklistedDomain(credential.domain) || matchingEntry(credential) !== expected) {
    forgetEmbeddedBrowserCredentials(credential.tabId)
    throw new Error('Credential changed')
  }
  const result = savePassword(credential, expected)
  forgetEmbeddedBrowserCredentials(credential.tabId)
  return result
}
