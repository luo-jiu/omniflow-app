/** A real, currently controllable player in a browser document. */
export interface BrowserMediaPlayback {
  playerId: string
  kind: 'audio' | 'video'
  title: string
  artist?: string
  album?: string
  artwork?: string
  isPlaying: boolean
  currentTime: number
  duration?: number
  seekStart?: number
  seekEnd?: number
  playbackRate: number
  hasPreviousTrack: boolean
  hasNextTrack: boolean
}

export type BrowserMediaCommand =
  | { type: 'play' | 'pause' | 'dismiss' | 'previous' | 'next' }
  | { type: 'seek'; time: number }

export interface BrowserMediaTarget {
  libraryId: number
  tabId: string
  documentId: string
  playerId: string
}

export interface BrowserMediaTab extends BrowserMediaPlayback, BrowserMediaTarget {}

export interface BrowserMediaBridge {
  list(): Promise<BrowserMediaTab[]>
  onChange(listener: (tabs: BrowserMediaTab[]) => void): () => void
  command(target: BrowserMediaTarget, command: BrowserMediaCommand): Promise<boolean>
}

export function browserMediaArtworkUrl(value: unknown, base?: string): string | undefined {
  if (typeof value !== 'string' || !value) return
  if (value.startsWith('data:')) {
    if (value.length <= 256 * 1024 && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z\d+/]+=*$/i.test(value)) return value
    return
  }
  if (value.length > 8192) return
  try {
    const url = new URL(value, base)
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Invalid site artwork. */ }
}
