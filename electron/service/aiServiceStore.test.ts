import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ directory: '', warn: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: () => mocks.directory }, safeStorage: {} }))
vi.mock('../runtimeLogger', () => ({ runtimeLogger: { warn: mocks.warn } }))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, readFileSync: vi.fn(fs.readFileSync), renameSync: vi.fn(fs.renameSync), writeFileSync: vi.fn(fs.writeFileSync) }
})

const input = { name: 'Sample', baseUrl: 'https://example.test', providerType: 'openai' as const }
const profile = { ...input, id: 'first', encryptedApiKey: 'sample-ciphertext' }
const second = { ...input, id: 'second' }
const original = JSON.stringify({ version: 2, activeProfileId: 'second', profiles: [profile, second] })
const unavailable = 'AI_SERVICE_STORE_UNAVAILABLE'
let store: typeof import('./aiServiceStore')
let file: string

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  mocks.directory = mkdtempSync(path.join(tmpdir(), 'ai-service-store-'))
  file = path.join(mocks.directory, 'ai-services.json')
  store = await import('./aiServiceStore')
})

afterEach(() => rmSync(mocks.directory, { recursive: true, force: true }))

describe('AI service profile persistence', () => {
  it('allows first use and a confirmed empty list', () => {
    expect(store.listAIServiceProfiles().profiles).toEqual([])
    const first = store.saveAIServiceProfile(input)
    expect(first.profiles).toHaveLength(1)
    store.removeAIServiceProfile(first.profiles[0].id)
    expect(store.saveAIServiceProfile(input).profiles).toHaveLength(1)
  })

  it.each(['EIO', 'EACCES'])('retries after %s and merges a new profile into the recovered file', code => {
    writeFileSync(file, original)
    vi.mocked(readFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('private diagnostic'), { code })
    })
    expect(store.listAIServiceProfiles).toThrow(unavailable)
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain('private diagnostic')
    const saved = store.saveAIServiceProfile(input)
    expect(saved.activeProfileId).toBe('second')
    expect(saved.profiles.map(p => p.id)).toEqual(['first', 'second', expect.any(String)])
    expect(JSON.stringify(saved)).not.toContain(profile.encryptedApiKey)
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0]).toMatchObject(profile)
  })

  it.each([
    ['invalid JSON', 'private diagnostic {'],
    ['no object', 'null'],
    ['no profiles', '{}'],
    ['non-array profiles', '{"profiles":{}}'],
    ['unknown version', '{"version":3,"profiles":[]}'],
    ['missing fields', JSON.stringify({ profiles: [profile, {}] })],
    ['duplicate ID', JSON.stringify({ profiles: [profile, profile] })],
    ['unknown provider', JSON.stringify({ profiles: [{ ...profile, providerType: 'constructor' }] })],
    ['invalid name', JSON.stringify({ profiles: [{ ...profile, name: {} }] })],
    ['invalid key', JSON.stringify({ profiles: [{ ...profile, encryptedApiKey: {} }] })],
  ])('does not replace a file with %s, even on a subsequent save', (_, contents) => {
    writeFileSync(file, contents)
    expect(store.listAIServiceProfiles).toThrow(unavailable)
    expect(() => store.saveAIServiceProfile(input)).toThrow(unavailable)
    expect(renameSync).not.toHaveBeenCalled()
    expect(readFileSync(file, 'utf8')).toBe(contents)
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toMatch(/private diagnostic|sample-ciphertext/)
    writeFileSync(file, original)
    expect(store.listAIServiceProfiles().profiles).toHaveLength(2)
  })

  it.each([
    ['create', () => store.saveAIServiceProfile(input)],
    ['edit', () => store.saveAIServiceProfile({ ...input, id: 'second' })],
    ['duplicate', () => store.copyAIServiceProfile('first')],
    ['activate', () => store.activateAIServiceProfile('first')],
    ['reorder', () => store.reorderAIServiceProfileList(['second', 'first'])],
    ['delete', () => store.removeAIServiceProfile('first')],
  ] as const)('never uses a stale cache to %s when the file has become unreadable', (_, mutate) => {
    writeFileSync(file, original)
    store.listAIServiceProfiles()
    writeFileSync(file, '{')
    expect(mutate).toThrow(unavailable)
    expect(() => store.getActiveAIServiceRuntimeProfile()).toThrow(unavailable)
    expect(readFileSync(file, 'utf8')).toBe('{')
    writeFileSync(file, original)
    expect(store.getActiveAIServiceRuntimeProfile().id).toBe('second')
  })

  it('distinguishes first use from a known file disappearing', () => {
    expect(store.listAIServiceProfiles().profiles).toEqual([])
    writeFileSync(file, original)
    expect(store.saveAIServiceProfile(input).profiles).toHaveLength(3)
    rmSync(file)
    expect(() => store.saveAIServiceProfile(input)).toThrow(unavailable)
    expect(readdirSync(mocks.directory)).toEqual([])
  })

  it('keeps the previous runtime selection and file if writing the replacement fails', () => {
    writeFileSync(file, original)
    vi.mocked(writeFileSync).mockImplementationOnce(() => { throw new Error('disk full') })
    expect(() => store.activateAIServiceProfile('first')).toThrow('disk full')
    expect(store.getActiveAIServiceRuntimeProfile().id).toBe('second')
    expect(readFileSync(file, 'utf8')).toBe(original)
    expect(renameSync).not.toHaveBeenCalled()
    expect(store.activateAIServiceProfile('first').activeProfileId).toBe('first')
  })

  it('keeps changes from a restored unversioned list when saving after a successful read', () => {
    writeFileSync(file, original)
    store.listAIServiceProfiles()
    const restored = { ...second, name: 'Restored' }
    writeFileSync(file, JSON.stringify({ profiles: [restored] }))
    const saved = store.saveAIServiceProfile(input)
    expect(saved.profiles.map(p => p.name)).toEqual(['Restored', 'Sample'])
  })

  it('preserves legacy profiles and active fallback across an interrupted replacement', () => {
    const legacy = JSON.stringify({ version: 1, activeProfileId: 'gone', profiles: [
      { ...profile, providerType: 'ollama' }, { ...second, providerType: 'openai-compatible' },
    ] })
    writeFileSync(file, legacy)
    vi.mocked(renameSync).mockImplementationOnce(() => { throw new Error('rename failed') })
    expect(() => store.activateAIServiceProfile('second')).toThrow()
    expect(readFileSync(file, 'utf8')).toBe(legacy)
    expect(readdirSync(mocks.directory)).toEqual(['ai-services.json'])
    const saved = store.saveAIServiceProfile(input)
    expect(saved.activeProfileId).toBe('first')
    expect(saved.profiles.map(p => p.providerType)).toEqual(['local', 'openai', 'openai'])
    expect(JSON.parse(readFileSync(file, 'utf8')).profiles[0].encryptedApiKey).toBe(profile.encryptedApiKey)
  })
})
