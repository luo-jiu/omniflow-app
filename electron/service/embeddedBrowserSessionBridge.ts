import type { WebContentsView } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import type { registerEmbeddedBrowserMainIpcHandlers } from './embeddedBrowserMainIpc'
import {
  getEmbeddedBrowserCookies,
  removeAllEmbeddedBrowserCookies,
  removeEmbeddedBrowserCookie,
  removeEmbeddedBrowserCookiesByDomain,
} from './embeddedBrowserCookieService'
import { switchEmbeddedBrowserAccount } from './embeddedBrowserCredentialPage'
import {
  addEmbeddedBrowserBlacklistedDomain,
  deleteAllEmbeddedBrowserPasswords,
  deleteEmbeddedBrowserPassword,
  deleteEmbeddedBrowserSitePasswords,
  getEmbeddedBrowserDecryptedPassword,
  isEmbeddedBrowserBlacklistedDomain,
  listEmbeddedBrowserBlacklistedDomains,
  removeEmbeddedBrowserBlacklistedDomain,
  listEmbeddedBrowserPasswords,
  saveCapturedBrowserPassword,
} from './embeddedBrowserPasswordService'
import { configureEmbeddedBrowserSession } from './embeddedBrowserMainSupport'
import { cleanupStaleEmbeddedBrowserDownloadFiles, getEmbeddedBrowserSession } from './embeddedBrowserService'
import {
  listEmbeddedBrowserCaptureSettings,
  resetEmbeddedBrowserCaptureSettings,
  updateEmbeddedBrowserCaptureSettings,
} from './embedded-browser/integrations/capture-settings-store'
import {
  dispatchEmbeddedBrowserExternalTool,
  listEmbeddedBrowserExternalToolSettings,
  listEnabledEmbeddedBrowserExternalToolOptions,
  resetEmbeddedBrowserExternalToolSettings,
  updateEmbeddedBrowserExternalToolSettings,
} from './embeddedBrowserExternalTools'
import { ExternalToolDispatcher } from './embedded-browser/integrations/external-tools'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import { compileOmniFlowCaptureSettings } from './embedded-browser/capture/policy/omniflow-capture-policy'
import type { ExternalToolKey } from './embedded-browser/integrations/external-tools'
import { sweepOrphanedResourceMergeDirectories } from './embeddedBrowserResourceMergeService'
import { cleanupStaleEmbeddedBrowserOpenFiles } from './embeddedBrowserOpenFile'
import type { createEmbeddedBrowserTabViews } from './embeddedBrowserTabViews'

type SessionPermissions = ReturnType<typeof createEmbeddedBrowserTabViews>['permissions']
type SessionServices = {
  ensureOutputReady(): Promise<unknown>
  ensureHandoffReady(): Promise<unknown>
  sweepStale(): Promise<unknown>
  protect(contentsId: number): void
}

export function createEmbeddedBrowserSessionBridge(permissions: SessionPermissions, services: SessionServices) {
  const { certificates, activeSiteSecurity, resolveEmbeddedBrowserTabIdByWebContents, browserWindowForTab } = permissions
  const decisionCache = new Map<string, boolean>()
  let configured = false

  function configureSession() {
    if (configured) {
      return
    }
    configured = true
    certificates.install(getEmbeddedBrowserSession())
    void cleanupStaleEmbeddedBrowserOpenFiles().catch(() => undefined)
    void cleanupStaleEmbeddedBrowserDownloadFiles().catch((error) => {
      runtimeLogger.warn('embedded browser download staging cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void services.ensureOutputReady().catch((error) => {
      runtimeLogger.warn('embedded browser staged output lease startup cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void services.ensureHandoffReady().catch((error) => {
      runtimeLogger.warn('embedded browser download handoff journal initialization failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    void Promise.all([services.sweepStale(), sweepOrphanedResourceMergeDirectories()]).catch((error) => {
      runtimeLogger.warn('embedded browser capture temp cleanup failed', { error: String(error) })
    })
    configureEmbeddedBrowserSession({
      onFileSystemRequest: contents => services.protect(contents.id),
      decisionCache,
      windowForContents(contents) {
        const tabId = resolveEmbeddedBrowserTabIdByWebContents(contents)
        return tabId ? browserWindowForTab(tabId) : null
      },
    })
  }
  return {
    configureSession,
    readSiteSecurity: (sender: Electron.WebContents, tabId: string) => (
      activeSiteSecurity(sender, tabId)?.security.read(decisionCache) ?? null
    ),
  }
}

interface SettingsAccess {
  getCaptureRuntime(): EmbeddedBrowserCaptureRuntime | null
  getPasswordRevealReason(sender: Electron.WebContents): string
  ownsTab(sender: Electron.WebContents, tabId: string): boolean
  getEmbeddedBrowserView(tabId: string): WebContentsView | null
}

export function createBrowserSettingsHandlers(access: SettingsAccess) {
  async function dispatchCapturedResourceToExternalTool(
    toolKey: ExternalToolKey,
    request: { resourceId: string; tabId: string },
  ) {
    const captureRuntime = access.getCaptureRuntime()
    if (!captureRuntime) {
      throw new Error('资源捕捉尚未初始化')
    }
    const dispatcher = new ExternalToolDispatcher({
      access: captureRuntime.access,
      execute: (key, payload) => dispatchEmbeddedBrowserExternalTool(key, payload),
    })
    return dispatcher.dispatch({
      resourceId: request.resourceId,
      tabId: request.tabId,
      toolKey,
    })
  }

  return {
    getCookies: getEmbeddedBrowserCookies,
    removeCookie: removeEmbeddedBrowserCookie,
    removeCookiesByDomain: removeEmbeddedBrowserCookiesByDomain,
    removeAllCookies: removeAllEmbeddedBrowserCookies,
    getResourceCaptureRules: async () => listEmbeddedBrowserCaptureSettings(),
    updateResourceCaptureRules: async (ruleSet) => {
      const next = updateEmbeddedBrowserCaptureSettings(ruleSet)
      access.getCaptureRuntime()?.updateCaptureSettings(compileOmniFlowCaptureSettings(next))
      return next
    },
    resetResourceCaptureRules: async () => {
      const next = resetEmbeddedBrowserCaptureSettings()
      access.getCaptureRuntime()?.updateCaptureSettings(compileOmniFlowCaptureSettings(next))
      return next
    },
    getExternalToolSettings: async () => listEmbeddedBrowserExternalToolSettings(),
    updateExternalToolSettings: async (settings) => updateEmbeddedBrowserExternalToolSettings(settings),
    resetExternalToolSettings: async () => resetEmbeddedBrowserExternalToolSettings(),
    listEnabledExternalTools: async () => listEnabledEmbeddedBrowserExternalToolOptions(),
    dispatchExternalTool: dispatchCapturedResourceToExternalTool,
    listPasswords: listEmbeddedBrowserPasswords,
    getDecryptedPassword: (id, sender) => getEmbeddedBrowserDecryptedPassword(id, access.getPasswordRevealReason(sender)),
    saveCapturedCredential: async (id, sender) => saveCapturedBrowserPassword(id, tabId => access.ownsTab(sender, tabId)),
    deletePassword: deleteEmbeddedBrowserPassword,
    deleteSitePasswords: deleteEmbeddedBrowserSitePasswords,
    deleteAllPasswords: deleteAllEmbeddedBrowserPasswords,
    blacklistDomain: addEmbeddedBrowserBlacklistedDomain,
    isBlacklistedDomain: isEmbeddedBrowserBlacklistedDomain,
    listBlacklistedDomains: listEmbeddedBrowserBlacklistedDomains,
    removeBlacklistedDomain: removeEmbeddedBrowserBlacklistedDomain,
    autoFillPassword: async (autoFillTabId, passwordId, documentId) => {
      const contents = access.getEmbeddedBrowserView(autoFillTabId)?.webContents
      return contents && !contents.isDestroyed() ? switchEmbeddedBrowserAccount(contents, passwordId, documentId) : null
    },
  } satisfies Partial<Parameters<typeof registerEmbeddedBrowserMainIpcHandlers>[0]>
}
