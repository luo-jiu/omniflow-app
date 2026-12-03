export type HlsPreviewRead = {
  sessionId: string
  requestId: string
  url: string
  rangeStart?: number
  rangeEnd?: number
}

export type HlsPreviewReply = {
  url: string
  status: number
  bytes: Uint8Array
}

export interface HlsPreviewBridge {
  openHlsPreview(tabId: string, resourceId: string): Promise<{ sessionId: string; url: string }>
  readHlsPreview(tabId: string, request: HlsPreviewRead): Promise<HlsPreviewReply>
  closeHlsPreview(tabId: string, sessionId: string, requestId?: string): Promise<void>
}
