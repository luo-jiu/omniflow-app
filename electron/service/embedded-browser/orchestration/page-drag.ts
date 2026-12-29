import type { WebContentsView } from 'electron'
import type { EmbeddedBrowserStagePageDragRequest } from '@/features/file-transfer/model/browser-drag-transfer'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import { stageEmbeddedBrowserPageDrag, readEmbeddedBrowserPageBlob } from '../../embeddedBrowserPageDragService'
import { getEmbeddedBrowserSession } from '../../embeddedBrowserService'

export function createPageDrag(
  activeTab: (sender: Electron.WebContents) => string | undefined,
  ownsTab: (sender: Electron.WebContents, tabId: string) => boolean,
  getView: (tabId: string) => WebContentsView | null,
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'access'> | null,
) {
  return async function handleStagePageDrag(sender: Electron.WebContents, input: EmbeddedBrowserStagePageDragRequest) {
    const captureOnly = input?.requireCapturedSourceUrl !== undefined
    const tabId = input?.tabId || activeTab(sender)
    if ((captureOnly && (input.tabId !== undefined || input.sessionId !== undefined || input.fallbackResources !== undefined))
      || (tabId && !ownsTab(sender, tabId)) || (input?.sessionId && !tabId)) {
      throw new Error('网页不属于当前工作区')
    }
    if (captureOnly && !tabId) return []
    const request = { ...input, tabId }
    return stageEmbeddedBrowserPageDrag(request, {
      get browserSession() { return getEmbeddedBrowserSession() },
      fetchCapturedResource: async ({ resourceId, signal, tabId: resourceTabId }) => {
        const captureRuntime = getRuntime()
        if (!captureRuntime) {
          throw new Error('捕捉资源 authority 不可用，请重新拖拽')
        }
        const result = await captureRuntime.access.fetch({
          purpose: 'page-drag-stage',
          resourceId,
          signal,
          tabId: resourceTabId,
        })
        return {
          resource: {
            mimeType: result.resource.mimeType,
            name: result.resource.name,
            url: result.resource.url,
          },
          response: result.response,
        }
      },
      readPageBlob: async (tabId, sourceUrl, maxBytes) => {
        const view = getView(tabId)
        if (!view || view.webContents.isDestroyed()) {
          throw new Error('网页已关闭，请重新拖拽')
        }
        return readEmbeddedBrowserPageBlob(view, sourceUrl, maxBytes)
      },
    })
  }
}
