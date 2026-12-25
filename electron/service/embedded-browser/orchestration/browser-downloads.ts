import { app, webContents } from 'electron'
import path from 'node:path'
import { DownloadHandoffStore } from '../processing/download-handoff-store'
import {
  cleanupEmbeddedBrowserDownloadFile,
  getEmbeddedBrowserDownloadStagingRoot,
  type EmbeddedBrowserDownloadPayload,
  cancelEmbeddedBrowserDownload,
  listActiveEmbeddedBrowserDownloads,
} from '../../embeddedBrowserService'
import type { EmbeddedBrowserTabOwners } from '../../embeddedBrowserTabOwners'

export function createBrowserDownloads(
  getOrigin: EmbeddedBrowserTabOwners['origin'],
  getAccountScope: (sender: Electron.WebContents) => string | undefined,
  mainSender: () => Electron.WebContents | undefined,
) {
  type DownloadOwner = { senderId: number; libraryId?: number; accountScope?: string }
  const downloadOwners = new Map<string, DownloadOwner>()
  const downloadFiles = new Map<string, { senderId: number; accountScope?: string }>()
  let handoff: DownloadHandoffStore | null = null

  function handoffStore() {
    if (!handoff) {
      handoff = new DownloadHandoffStore({
        cleanup: cleanupEmbeddedBrowserDownloadFile,
        journalPath: path.join(app.getPath('userData'), 'embedded-browser-download-handoff.json'),
        stagingRootPath: getEmbeddedBrowserDownloadStagingRoot(),
      })
    }
    return handoff
  }

  function rememberDownloadFile(owner: Electron.WebContents, file?: string) {
    if (!file) return
    downloadFiles.set(file, { senderId: owner.id, accountScope: getAccountScope(owner) })
  }

  function emitEmbeddedBrowserDownload(payload: EmbeddedBrowserDownloadPayload, downloadUrls?: string[]) {
    const origin = getOrigin(payload.tabId)
    const binding = downloadOwners.get(payload.downloadId) ?? (origin && {
      senderId: origin.sender.id, libraryId: origin.libraryId, accountScope: getAccountScope(origin.sender),
    })
    const owner = binding && webContents.fromId(binding.senderId)
    if (!binding || !owner || owner.isDestroyed() || (binding.accountScope && getAccountScope(owner) !== binding.accountScope)) {
      if (payload.state === 'completed' && payload.tempPath) void cleanupEmbeddedBrowserDownloadFile(payload.tempPath).catch(() => undefined)
      return false
    }
    downloadOwners.set(payload.downloadId, binding)
    payload = { ...payload, libraryId: binding.libraryId }
    if (payload.state === 'completed') {
      const expiresAt = handoffStore().record(payload, downloadUrls, binding.accountScope)
      if (expiresAt) payload = { ...payload, expiresAt }
      if (owner && !owner.isDestroyed()) rememberDownloadFile(owner, payload.tempPath)
    } else if (payload.state === 'cancelled' || payload.state === 'failed') {
      downloadOwners.delete(payload.downloadId)
    }
    owner.send('embedded-browser:download', payload)
    return true
  }

  async function handleCleanupDownloadFile(sender: Electron.WebContents, tempPath: string) {
    const owner = downloadFiles.get(tempPath)
    if (owner && ((sender.id !== owner.senderId && webContents.fromId(owner.senderId))
      || (owner.accountScope && getAccountScope(sender) !== owner.accountScope))) return false
    const removed = await cleanupEmbeddedBrowserDownloadFile(tempPath).catch(() => false)
    if (removed) downloadFiles.delete(tempPath)
    return removed
  }

  async function handleListDownloadHandoff(sender: Electron.WebContents) {
    const accountScope = getAccountScope(sender)
    const pending = await handoffStore().list(accountScope)
    if (sender.isDestroyed() || getAccountScope(sender) !== accountScope) return []
    return pending.filter(download => {
      const binding = downloadOwners.get(download.downloadId)
      const owner = binding ? webContents.fromId(binding.senderId) : getOrigin(download.tabId)?.sender
      // Recovery across app restarts belongs to the same account's primary workspace.
      if ((owner ?? mainSender()) !== sender || (binding?.accountScope && binding.accountScope !== accountScope)) return false
      downloadOwners.set(download.downloadId, { senderId: sender.id, accountScope, libraryId: download.libraryId })
      rememberDownloadFile(sender, download.tempPath)
      return true
    })
  }

  function ownsDownload(sender: Electron.WebContents, id: string) {
    const owner = downloadOwners.get(id)
    return owner?.senderId === sender.id && (!owner.accountScope || getAccountScope(sender) === owner.accountScope)
  }

  async function handleAcknowledgeDownloadHandoff(sender: Electron.WebContents, downloadId: string) {
    if (!ownsDownload(sender, downloadId)) return false
    if (!await handoffStore().acknowledge(downloadId)) return false
    downloadOwners.delete(downloadId)
    return true
  }

  function cancelLibrary(libraryId: number, sender?: Electron.WebContents) {
    for (const [id, owner] of downloadOwners) {
      if (owner.libraryId === libraryId && (!sender || owner.senderId === sender.id)) cancelEmbeddedBrowserDownload(id)
    }
  }

  function listActive(sender: Electron.WebContents, saves: Iterable<EmbeddedBrowserDownloadPayload>) {
    return [...listActiveEmbeddedBrowserDownloads(), ...saves].flatMap(download => {
      const owner = downloadOwners.get(download.downloadId)
      return ownsDownload(sender, download.downloadId) ? [{ ...download, libraryId: owner?.libraryId }] : []
    })
  }

  return {
    emitEmbeddedBrowserDownload, ownsDownload,
    ensureReady: () => handoffStore().ensureReady(),
    matchesNavigation: (tabId: string, url: string) => handoffStore().matchesNavigation(tabId, url),
    handleCleanupDownloadFile, handleListDownloadHandoff, handleAcknowledgeDownloadHandoff,
    forgetDownload: (id: string) => downloadOwners.delete(id),
    flush: () => handoff?.flush().catch(() => undefined),
    cancelLibrary, listActive,
  }
}
