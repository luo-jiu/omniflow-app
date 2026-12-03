import { WebContentsView } from 'electron'
import { getEmbeddedBrowserSession } from './embeddedBrowserService'

type PartitionKey = { topLevelSite: string; hasCrossSiteAncestor: boolean }

type ProtocolCookie = {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite?: 'None' | 'Lax' | 'Strict'
  expires: number
  session: boolean
  partitionKey?: PartitionKey
  partitionKeyOpaque?: boolean
}

export type EmbeddedBrowserCookie = {
  id: string
  name: string
  value: string
  domain: string
  hostOnly: boolean
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
  expirationDate?: number
  session: boolean
  partitionKey?: PartitionKey
  partitionKeyOpaque?: boolean
}

export type EmbeddedBrowserCookieFilter = {
  domain?: string
  name?: string
  url?: string
  path?: string
}

// Electron's cookies.get omits the partition key and cookies.remove matches every
// same-name cookie applicable to a URL. Keep protocol access on a blank, session-bound
// view so reading or deleting a cookie never attaches to an active tab's debugger.
async function withCookieStore<T>(run: (debuggerClient: Electron.Debugger) => Promise<T>) {
  const view = new WebContentsView({ webPreferences: {
    session: getEmbeddedBrowserSession(), sandbox: true, nodeIntegration: false, contextIsolation: true,
  } })
  const contents = view.webContents
  try {
    contents.debugger.attach('1.3')
    return await run(contents.debugger)
  } finally {
    if (!contents.isDestroyed()) contents.close()
  }
}

async function readStore(client: Electron.Debugger): Promise<ProtocolCookie[]> {
  // Storage.getCookies on a page target uses the default profile. Network queries
  // the WebContentsView's partition, including partitioned cookies.
  const result = await client.sendCommand('Network.getAllCookies')
  return result.cookies
}

function cookieId(cookie: ProtocolCookie) {
  const key = cookie.partitionKey
  return JSON.stringify([cookie.domain, cookie.path, cookie.name, key?.topLevelSite ?? null,
    key?.hasCrossSiteAncestor ?? null, Boolean(cookie.partitionKeyOpaque)])
}

function toBrowserCookie(cookie: ProtocolCookie): EmbeddedBrowserCookie {
  const sameSite = { None: 'no_restriction', Lax: 'lax', Strict: 'strict' } as const
  return {
    id: cookieId(cookie), name: cookie.name, value: cookie.value, domain: cookie.domain,
    hostOnly: !cookie.domain.startsWith('.'), path: cookie.path, secure: cookie.secure,
    httpOnly: cookie.httpOnly, sameSite: cookie.sameSite ? sameSite[cookie.sameSite] : 'unspecified',
    expirationDate: cookie.session ? undefined : cookie.expires, session: cookie.session,
    partitionKey: cookie.partitionKey, partitionKeyOpaque: cookie.partitionKeyOpaque,
  }
}

export async function getEmbeddedBrowserCookies(
  filter?: EmbeddedBrowserCookieFilter,
): Promise<EmbeddedBrowserCookie[]> {
  return withCookieStore(async client => {
    const cookies = await readStore(client)
    if (!filter || !Object.keys(filter).length) return cookies.map(toBrowserCookie)
    // Preserve Electron's existing URL/domain filter semantics for API callers.
    const matching = await getEmbeddedBrowserSession().cookies.get(filter)
    const identity = (c: { domain?: string; path?: string; name: string; value: string; secure?: boolean }) =>
      JSON.stringify([c.domain, c.path, c.name, c.value, Boolean(c.secure)])
    const keys = new Set(matching.map(identity))
    return cookies.filter(cookie => keys.has(identity(cookie))).map(toBrowserCookie)
  })
}

async function removeSelectedCookies(ids: string[], domain?: string): Promise<void> {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw new Error('Invalid cookie selection')
  if (!ids.length) return
  const selected = new Set(ids)
  await withCookieStore(async client => {
    const cookies = (await readStore(client)).filter(cookie => selected.has(cookieId(cookie)))
    // Validate the entire selection before deleting. An opaque partition cannot be
    // addressed exactly with this Chromium protocol.
    if (cookies.some(cookie => cookie.partitionKeyOpaque ||
      (domain !== undefined && cookie.domain.replace(/^\./, '') !== domain))) {
      throw new Error('Cookie selection cannot be deleted exactly')
    }
    for (const { name, domain: rawDomain, path, partitionKey } of cookies) {
      await client.sendCommand('Network.deleteCookies', { name, domain: rawDomain, path, partitionKey })
    }
  })
}

export function removeEmbeddedBrowserCookie(id: string): Promise<void> {
  return removeSelectedCookies([id])
}

export function removeEmbeddedBrowserCookiesByDomain(domain: string, ids: string[]): Promise<void> {
  if (typeof domain !== 'string' || !domain) return Promise.reject(new Error('Invalid cookie domain'))
  return removeSelectedCookies(ids, domain)
}

export async function removeAllEmbeddedBrowserCookies(): Promise<void> {
  const session = getEmbeddedBrowserSession()
  await session.clearStorageData({ storages: ['cookies'] })
  await session.cookies.flushStore()
}
