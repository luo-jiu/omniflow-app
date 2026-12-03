export type EmbeddedBrowserResourcePreviewPayload = {
  mimeType?: string
  streamType?: 'audio' | 'video'
  title?: string
  url: string
}

export type EmbeddedBrowserExtractedResourcePayload = {
  spoolRevision?: number
  spoolBytes?: number
  mseRevision?: number
  mseExportOffset?: number
  mseReinitialized?: boolean
  base64: string
  fileName: string
  mimeType?: string
  resourceKey?: string
  streamType?: 'audio' | 'video'
}

export function createEmbeddedBrowserResourceProbeActionScript(
  action: 'exportResource' | 'openResource',
  resourceKey: string,
) {
  return `
    (() => {
      const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
      const handler = probe && typeof probe[${JSON.stringify(action)}] === 'function'
        ? probe[${JSON.stringify(action)}]
        : null
      return handler ? Boolean(handler(${JSON.stringify(resourceKey)})) : false
    })()
  `
}

export function createEmbeddedBrowserResourcePreviewScript(
  payload: EmbeddedBrowserResourcePreviewPayload,
  options?: { bufferedBase64?: string; closeLabel?: string; errorLabel?: string },
) {
  return `
    (() => {
      const preview = ${JSON.stringify(payload)}
      const overlayId = '__omniflow_embedded_browser_resource_preview__'
      const previous = document.getElementById(overlayId)
      if (previous) {
        previous.dispatchEvent(new Event('omniflow-close-preview'))
        previous.remove()
      }

      const root = document.body || document.documentElement
      if (!root) {
        return false
      }

      const mimeType = String(preview.mimeType || '').toLowerCase()
      const streamType = preview.streamType === 'audio' || mimeType.startsWith('audio/')
        ? 'audio'
        : 'video'

      const overlay = document.createElement('div')
      overlay.id = overlayId
      overlay.style.position = 'fixed'
      overlay.style.inset = '0'
      overlay.style.zIndex = '2147483647'
      overlay.style.background = 'rgba(3, 7, 18, 0.78)'
      overlay.style.backdropFilter = 'blur(6px)'
      overlay.style.display = 'flex'
      overlay.style.alignItems = 'center'
      overlay.style.justifyContent = 'center'
      overlay.style.padding = '24px'

      const panel = document.createElement('div')
      panel.style.width = streamType === 'audio' ? 'min(640px, 96vw)' : 'min(1080px, 96vw)'
      panel.style.maxHeight = '88vh'
      panel.style.background = 'rgba(15, 23, 42, 0.96)'
      panel.style.border = '1px solid rgba(148, 163, 184, 0.28)'
      panel.style.borderRadius = '18px'
      panel.style.boxShadow = '0 32px 80px rgba(15, 23, 42, 0.45)'
      panel.style.display = 'flex'
      panel.style.flexDirection = 'column'
      panel.style.gap = '12px'
      panel.style.padding = '16px'

      const header = document.createElement('div')
      header.style.display = 'flex'
      header.style.alignItems = 'center'
      header.style.justifyContent = 'space-between'
      header.style.gap = '12px'

      const title = document.createElement('div')
      title.textContent = preview.title || ''
      title.style.color = '#e2e8f0'
      title.style.fontSize = '14px'
      title.style.fontWeight = '600'
      title.style.wordBreak = 'break-all'
      header.appendChild(title)

      const close = document.createElement('button')
      close.type = 'button'
      close.textContent = ${JSON.stringify(options?.closeLabel || '×')}
      close.style.border = '1px solid rgba(148, 163, 184, 0.28)'
      close.style.background = 'transparent'
      close.style.color = '#cbd5e1'
      close.style.borderRadius = '999px'
      close.style.padding = '6px 12px'
      close.style.cursor = 'pointer'
      header.appendChild(close)

      const media = document.createElement(streamType === 'audio' ? 'audio' : 'video')
      media.controls = true
      media.autoplay = true
      media.preload = 'auto'
      const bufferedBase64 = ${JSON.stringify(options?.bufferedBase64 || '')}
      const playbackUrl = bufferedBase64 ? URL.createObjectURL(new Blob([
        Uint8Array.from(atob(bufferedBase64), character => character.charCodeAt(0))
      ], { type: mimeType })) : preview.url
      media.src = playbackUrl
      const dismiss = () => {
        media.pause()
        media.removeAttribute('src')
        media.load()
        if (bufferedBase64) URL.revokeObjectURL(playbackUrl)
        overlay.remove()
      }
      close.addEventListener('click', dismiss)
      overlay.addEventListener('omniflow-close-preview', dismiss, { once: true })
      if (streamType === 'video') {
        media.setAttribute('playsinline', 'true')
        media.style.width = '100%'
        media.style.maxHeight = '72vh'
        media.style.background = '#000'
        media.style.borderRadius = '14px'
      } else {
        media.style.width = '100%'
      }

      const meta = document.createElement('div')
      meta.textContent = preview.url
      meta.style.color = 'rgba(191, 219, 254, 0.78)'
      meta.style.fontSize = '12px'
      meta.style.lineHeight = '1.6'
      meta.style.wordBreak = 'break-all'

      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
          dismiss()
        }
      })

      panel.appendChild(header)
      panel.appendChild(media)
      if (preview.url) panel.appendChild(meta)
      const errorLabel = ${JSON.stringify(options?.errorLabel || '')}
      media.addEventListener('error', () => {
        if (!errorLabel || !overlay.isConnected) return
        meta.textContent = errorLabel
        meta.setAttribute('role', 'alert')
        panel.appendChild(meta)
      })
      overlay.appendChild(panel)
      root.appendChild(overlay)

      media.play().catch(() => undefined)
      return true
    })()
  `
}

export function createEmbeddedBrowserResourceExtractScript(resourceKey: string) {
  return `
    (() => {
      const probe = window.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__
      const handler = probe && typeof probe.readResource === 'function'
        ? probe.readResource
        : null
      return handler ? handler(${JSON.stringify(resourceKey)}) : null
    })()
  `
}
