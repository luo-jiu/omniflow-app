import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getEmbeddedBrowserCookies, removeAllEmbeddedBrowserCookies,
  removeEmbeddedBrowserCookie, removeEmbeddedBrowserCookiesByDomain,
} from './embeddedBrowserCookieService'

const store = vi.hoisted(() => ({
  command: vi.fn(), attach: vi.fn(), close: vi.fn(), clearStorageData: vi.fn(), flushStore: vi.fn(), get: vi.fn(),
}))
vi.mock('electron', () => ({
  WebContentsView: class {
    webContents = {
      debugger: { attach: store.attach, sendCommand: store.command },
      isDestroyed: () => false, close: store.close,
    }
  },
}))
vi.mock('./embeddedBrowserService', () => ({
  getEmbeddedBrowserSession: () => ({ clearStorageData: store.clearStorageData, cookies: { flushStore: store.flushStore, get: store.get } }),
}))

const base = {
  name: 'same', domain: 'app.example.test', path: '/', value: 'fixture', httpOnly: true,
  secure: true, expires: -1, session: true,
}
const partitionKey = { topLevelSite: 'https://top.test', hasCrossSiteAncestor: true }

describe('embedded browser cookie deletion', () => {
  beforeEach(() => vi.resetAllMocks())

  it('keeps secure-only partitioned cookies out of a matching plain HTTP entry', async () => {
    const plain = { ...base, secure: false }
    store.command.mockResolvedValue({ cookies: [plain, { ...base, partitionKey }] })
    store.get.mockResolvedValue([plain])
    const rows = await getEmbeddedBrowserCookies({ url: 'http://app.example.test/' })
    expect(rows.map(row => row.secure)).toEqual([false])
  })

  it('addresses a cookie by its raw domain, path, name, and partition', async () => {
    const nested = { ...base, path: '/accounts/file%3Fname' }
    const cookies = [base, nested, { ...nested, domain: '.' + base.domain }, { ...nested, partitionKey }]
    store.command.mockImplementation(async () => ({ cookies }))
    const rows = await getEmbeddedBrowserCookies()
    expect(new Set(rows.map(row => row.id)).size).toBe(4)
    expect(rows[1].hostOnly).toBe(true)
    expect(rows[2].hostOnly).toBe(false)
    await removeEmbeddedBrowserCookie(rows[3].id)
    expect(store.command).toHaveBeenLastCalledWith('Network.deleteCookies', {
      domain: base.domain, path: nested.path, name: base.name, partitionKey,
    })
    expect(store.close).toHaveBeenCalledTimes(2)
  })

  it('freezes domain selection and rejects a mixed-domain or opaque selection before deleting', async () => {
    const cookies = [base, { ...base, domain: '.example.test' }, { ...base, partitionKeyOpaque: true }]
    store.command.mockImplementation(async () => ({ cookies }))
    const [child, parent, opaque] = await getEmbeddedBrowserCookies()
    await expect(removeEmbeddedBrowserCookiesByDomain(base.domain, [child.id, parent.id])).rejects.toThrow()
    await expect(removeEmbeddedBrowserCookiesByDomain(base.domain, [child.id, opaque.id])).rejects.toThrow()
    expect(store.command.mock.calls.filter(([method]) => method === 'Network.deleteCookies')).toHaveLength(0)
    cookies.push({ ...base, name: 'new' })
    await removeEmbeddedBrowserCookiesByDomain(base.domain, [child.id, child.id, 'already gone'])
    expect(store.command.mock.calls.filter(([method]) => method === 'Network.deleteCookies')).toEqual([
      ['Network.deleteCookies', { domain: base.domain, name: base.name, path: base.path, partitionKey: undefined }],
    ])
  })

  it('releases its view even on error and uses native cookie-only clearing for the entire session', async () => {
    store.command.mockRejectedValueOnce(new Error('read failed'))
    await expect(getEmbeddedBrowserCookies()).rejects.toThrow()
    expect(store.close).toHaveBeenCalledOnce()
    await removeAllEmbeddedBrowserCookies()
    expect(store.clearStorageData).toHaveBeenCalledWith({ storages: ['cookies'] })
    expect(store.flushStore).toHaveBeenCalledOnce()
  })
})
