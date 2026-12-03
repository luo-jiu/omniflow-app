function assertDesktopSupport() {
  if (!window.electronEmbeddedBrowser) {
    throw new Error('当前环境不支持浏览器密码管理')
  }
}

export type EmbeddedBrowserPasswordDomainGroup = {
  domain: string
  passwordCount: number
  passwords: EmbeddedBrowserSavedPasswordEntry[]
}

export async function fetchSavedPasswords(): Promise<EmbeddedBrowserSavedPasswordEntry[]> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.listPasswords()
}

type BrowserPasswordRevealResult =
  | { status: 'revealed'; password: string }
  | { status: 'cancelled' }

export async function getDecryptedPassword(id: string): Promise<BrowserPasswordRevealResult> {
  assertDesktopSupport()
  try {
    const password = await window.electronEmbeddedBrowser.getDecryptedPassword(id)
    return { status: 'revealed', password }
  } catch (error) {
    // 已发布的 Electron IPC 将系统身份验证错误序列化为消息，兼容判断只留在适配层。
    if (error instanceof Error && /\b(cancelled|canceled)\b/i.test(error.message)) {
      return { status: 'cancelled' }
    }
    throw error
  }
}

export async function saveCapturedCredential(
  credentialRequestId: string,
): Promise<EmbeddedBrowserSavedPasswordEntry> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.saveCapturedCredential(credentialRequestId)
}

export async function deleteSavedPassword(id: string): Promise<boolean> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.deletePassword(id)
}

export async function deleteSitePasswords(domain: string, ids: string[]) {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.deleteSitePasswords(domain, ids)
}

export async function deleteAllSavedPasswords(): Promise<void> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.deleteAllPasswords()
}

export async function fetchIgnoredPasswordDomains(): Promise<string[]> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.listBlacklistedDomains()
}

export async function allowPasswordSaving(domain: string): Promise<void> {
  assertDesktopSupport()
  await window.electronEmbeddedBrowser.removeBlacklistedDomain(domain)
}

export async function blacklistPasswordDomain(domain: string): Promise<void> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.blacklistDomain(domain)
}

export function subscribeCredentialCaptured(
  listener: (payload: EmbeddedBrowserCapturedCredentialEvent) => void,
): () => void {
  if (!window.electronEmbeddedBrowser) {
    return () => {}
  }
  return window.electronEmbeddedBrowser.onCredentialCaptured(listener)
}

export function subscribeCredentialAutoFilled(
  listener: (payload: EmbeddedBrowserAutoFilledEvent) => void,
): () => void {
  if (!window.electronEmbeddedBrowser) {
    return () => {}
  }
  return window.electronEmbeddedBrowser.onCredentialAutoFilled(listener)
}

export async function requestAutoFillPassword(
  tabId: string,
  passwordId: string,
  documentId: string,
): Promise<{ username: string } | null> {
  assertDesktopSupport()
  return window.electronEmbeddedBrowser.autoFillPassword(tabId, passwordId, documentId)
}

export function groupPasswordsByDomain(
  entries: EmbeddedBrowserSavedPasswordEntry[],
): EmbeddedBrowserPasswordDomainGroup[] {
  const map = new Map<string, EmbeddedBrowserSavedPasswordEntry[]>()
  for (const entry of entries) {
    const domain = entry.domain
    const list = map.get(domain)
    if (list) {
      list.push(entry)
    } else {
      map.set(domain, [entry])
    }
  }
  const groups: EmbeddedBrowserPasswordDomainGroup[] = []
  for (const [domain, domainPasswords] of map) {
    domainPasswords.sort((a, b) => a.username.localeCompare(b.username))
    groups.push({ domain, passwordCount: domainPasswords.length, passwords: domainPasswords })
  }
  groups.sort((a, b) => a.domain.localeCompare(b.domain))
  return groups
}
