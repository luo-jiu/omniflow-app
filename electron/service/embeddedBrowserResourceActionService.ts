import {
  createEmbeddedBrowserResourceExtractScript,
  createEmbeddedBrowserResourcePreviewScript,
  createEmbeddedBrowserResourceProbeActionScript,
  type EmbeddedBrowserExtractedResourcePayload,
  type EmbeddedBrowserResourcePreviewPayload,
} from './embeddedBrowserResourcePageBridge'

type EmbeddedBrowserPageScriptExecutor = (
  script: string,
) => Promise<unknown>

export async function runEmbeddedBrowserResourceProbeAction(
  executeScript: EmbeddedBrowserPageScriptExecutor,
  action: 'exportResource' | 'openResource',
  resourceKey: string,
) {
  const normalizedResourceKey = String(resourceKey || '').trim()
  if (!normalizedResourceKey) {
    return false
  }
  const result = await executeScript(
    createEmbeddedBrowserResourceProbeActionScript(action, normalizedResourceKey),
  )
  return Boolean(result)
}

export async function runEmbeddedBrowserResourcePreview(
  executeScript: EmbeddedBrowserPageScriptExecutor,
  payload: EmbeddedBrowserResourcePreviewPayload,
  options?: { bufferedBase64?: string; closeLabel?: string; errorLabel?: string },
) {
  const normalizedUrl = String(payload.url || '').trim()
  if (!normalizedUrl && !options?.bufferedBase64) {
    return false
  }
  const result = await executeScript(
    createEmbeddedBrowserResourcePreviewScript(payload, options),
  )
  return Boolean(result)
}

export async function extractEmbeddedBrowserResourceFromPage(
  executeScript: EmbeddedBrowserPageScriptExecutor,
  resourceKey: string,
) {
  const normalizedResourceKey = String(resourceKey || '').trim()
  if (!normalizedResourceKey) {
    return null
  }
  const result = await executeScript(
    createEmbeddedBrowserResourceExtractScript(normalizedResourceKey),
  )
  if (!result || typeof result !== 'object') {
    return null
  }
  const payload = result as Partial<EmbeddedBrowserExtractedResourcePayload>
  if (typeof payload.base64 !== 'string' || typeof payload.fileName !== 'string') {
    return null
  }
  return {
    base64: payload.base64,
    fileName: payload.fileName,
    spoolRevision: Number.isSafeInteger(payload.spoolRevision) ? payload.spoolRevision : undefined,
    spoolBytes: Number.isSafeInteger(payload.spoolBytes) ? payload.spoolBytes : undefined,
    mseReinitialized: payload.mseReinitialized === true,
    mseExportOffset: Number.isSafeInteger(payload.mseExportOffset) ? payload.mseExportOffset : undefined,
    mseRevision: Number.isSafeInteger(payload.mseRevision) ? payload.mseRevision : undefined,
    mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : undefined,
    resourceKey: typeof payload.resourceKey === 'string' ? payload.resourceKey : normalizedResourceKey,
    streamType: payload.streamType === 'audio' || payload.streamType === 'video'
      ? payload.streamType
      : undefined,
  } satisfies EmbeddedBrowserExtractedResourcePayload
}
