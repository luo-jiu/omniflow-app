import { randomUUID } from 'node:crypto'
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { FILE_TRANSFER, type FileTransferPayload, type TransferEvent, type TransferHit, type TransferPointer, type TransferRail, type NativeTransferResult } from '../../src/shared/workspace-file-transfer'
import { containsTabRailPoint } from '../../src/shared/workspace-tab-window'

interface Peer {
  window: BrowserWindow
  library: () => number | null
  raised: (id: string) => void
  rails: Map<string, TransferRail>
  pending: Map<string, (ok: boolean) => void>
}
const peers = new Map<BrowserWindow, Peer>()
const children = new WeakMap<BrowserWindow, { parent: BrowserWindow; id: string }>()
export function registerFileTransferChild(win: BrowserWindow, parent: BrowserWindow, id: string) {
  children.set(win, { parent, id })
}
const layers: BrowserWindow[] = []

export function raiseFileTransferLayer(win: BrowserWindow) {
  forgetFileTransferLayer(win)
  layers.unshift(win)
}
export function forgetFileTransferLayer(win: BrowserWindow) {
  const index = layers.indexOf(win)
  if (index >= 0) layers.splice(index, 1)
}
function send(peer: Peer, event: TransferEvent) {
  if (!peer.window.isDestroyed() && !peer.window.webContents.isDestroyed()) peer.window.webContents.send(FILE_TRANSFER, event)
}
function validRail(value: TransferRail | null, id: number | null) {
  return value && id && value.libraryId === id && typeof value.scope === 'string' && value.scope.length <= 2048
    && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width >= 0 && value.height >= 0
}
export function registerWorkspaceFileTransfer(
  owner: BrowserWindow, library: () => number | null, child: (id: string) => BrowserWindow | undefined,
  raised: (id: string) => void,
) {
  const contents = owner.webContents
  const ipc = contents.ipc
  const peer: Peer = { window: owner, library, raised, rails: new Map(), pending: new Map() }
  peers.set(owner, peer)
  const outgoing = new Set<() => void>()
  const received = new Map<string, (keep: boolean) => void>()
  let highlighted: { target: Peer; win: BrowserWindow; blocked: string | null } | null = null
  const clear = () => {
    if (highlighted) send(highlighted.target, { type: 'clear' })
    highlighted = null
  }
  const fromMainFrame = (e: IpcMainInvokeEvent | IpcMainEvent) => !contents.isDestroyed() && e.sender === contents
    && e.senderFrame === contents.mainFrame && !e.senderFrame?.detached
  const trusted = (e: IpcMainInvokeEvent | IpcMainEvent) => fromMainFrame(e) && !!library()
  function hit(value: TransferPointer) {
    const sourceRail = peer.rails.get('main')
    if (!validRail(sourceRail ?? null, library()) || !Number.isFinite(value?.point?.x) || !Number.isFinite(value?.point?.y)) return null
    const carrier = value.carrier ? child(value.carrier) : undefined
    for (const win of layers) {
      if (win === carrier || win.isDestroyed() || !win.isVisible() || win.isMinimized() || win.getOpacity() <= 0) continue
      const rect = win.getContentBounds()
      const px = value.point.x - rect.x
      const py = value.point.y - rect.y
      if (px < 0 || py < 0 || px >= rect.width || py >= rect.height) continue
      const detail = children.get(win)
      const windowId = detail?.id ?? 'main'
      const target = peers.get(detail?.parent ?? win)
      const rail = target?.rails.get(windowId)
      // A window body can cover another rail. Only the frontmost matching rail wins.
      if (!target || !rail || !validRail(rail, target.library()) || win.webContents.isDestroyed()) continue
      const zoom = win.webContents.getZoomFactor()
      const x = px / zoom, y = py / zoom
      if (!containsTabRailPoint(x - rail.x, y - rail.y, rail.width, rail.height)) continue
      if (target === peer) return 'local' as const
      const sameScope = rail.scope === sourceRail?.scope && rail.libraryId === sourceRail.libraryId
      return { target, win, windowId, rail, x, blocked: sameScope ? value.blocked : '只能合并到同一账号和资料库的窗口' }
    }
    return null
  }
  function invalidateOffers() {
    clear()
    for (const cancel of outgoing) cancel()
    // If the source disappears after the receiver committed, the receiver may
    // already hold the last live copy. Keep it when no source can confirm.
    for (const finish of received.values()) finish(true)
    for (const settle of peer.pending.values()) settle(false)
  }
  function invalidateDocument() {
    peer.rails.clear()
    invalidateOffers()
  }
  function navigationStarted(event: { isMainFrame: boolean; isSameDocument: boolean }) {
    if (event.isMainFrame && !event.isSameDocument) invalidateDocument()
  }
  contents.on('did-start-navigation', navigationStarted)
  contents.on('render-process-gone', invalidateDocument)
  ipc.on(FILE_TRANSFER + ':rail', (e, values: TransferRail[] | null) => {
    if (!fromMainFrame(e)) return
    const oldScope = peer.rails.get('main')?.scope
    peer.rails.clear()
    if (trusted(e) && Array.isArray(values)) {
      for (const rail of values) {
        if (validRail(rail, library()) && (rail.windowId === 'main' || child(rail.windowId))) peer.rails.set(rail.windowId, rail)
      }
    }
    if (!peer.rails.size || oldScope !== peer.rails.get('main')?.scope) invalidateOffers()
  })
  ipc.handle(FILE_TRANSFER + ':preview', (e, value: TransferPointer | null): TransferHit => {
    const found = trusted(e) && value ? hit(value) : null
    if (!found || found === 'local' || !value) {
      clear()
      return found === 'local' ? 'local' : 'outside'
    }
    if (highlighted?.win !== found.win) clear()
    if (!found.blocked && (!highlighted || highlighted.blocked)) {
      // Keep pointer capture in the source until release. Update both native layer lists.
      found.win.moveTop()
      found.target.raised(found.windowId)
    }
    highlighted = found
    send(found.target, { type: 'preview', windowId: found.windowId, x: found.x, label: found.blocked ? '' : String(value.label).slice(0, 200), blocked: found.blocked })
    return 'peer'
  })
  ipc.on(FILE_TRANSFER + ':ack', (e, id: string, accepted: boolean) => {
    if (trusted(e)) peer.pending.get(id)?.(accepted === true)
  })
  ipc.on(FILE_TRANSFER + ':complete', (e, id: string, released: boolean) => {
    if (fromMainFrame(e)) received.get(id)?.(released === true)
  })
  ipc.handle(FILE_TRANSFER + ':drop', async (e, pointer: TransferPointer, payload: FileTransferPayload | null): Promise<NativeTransferResult> => {
    const found = trusted(e) ? hit(pointer) : null
    const expected = highlighted
    clear()
    if (expected && (!found || found === 'local' || expected.win !== found.win)) return 'rejected'
    if (!found || found === 'local') return found ?? 'outside'
    const { target, x, blocked } = found
    if (blocked || !payload || payload.libraryId !== found.rail.libraryId) return 'rejected'
    const ticket = randomUUID()
    const scope = found.rail.scope
    const until = Date.now() + 2000
    const accepted = await new Promise<boolean>(resolve => {
      const cancel = () => settle(false)
      const timer = setTimeout(cancel, until - Date.now())
      const settle = (ok: boolean) => {
        clearTimeout(timer)
        outgoing.delete(cancel)
        target.pending.delete(ticket)
        resolve(ok)
      }
      outgoing.add(cancel)
      target.pending.set(ticket, settle)
      send(target, { type: 'receive', windowId: found.windowId, x, ticket, until, scope, payload })
    })
    if (!accepted || !validRail(target.rails.get(found.windowId) ?? null, target.library()) || target.rails.get(found.windowId)?.scope !== scope
      || found.win.isDestroyed() || !validRail(peer.rails.get('main') ?? null, library()) || peer.rails.get('main')?.scope !== scope) {
      send(target, { type: 'settled', ticket, keep: false })
      return 'rejected'
    }
    const finish = (keep: boolean) => {
      clearTimeout(timer)
      received.delete(ticket)
      send(target, { type: 'settled', ticket, keep })
    }
    const timer = setTimeout(() => finish(true), 2000)
    received.set(ticket, finish)
    found.win.focus()
    return { received: ticket }
  })
  return () => {
    contents.removeListener('did-start-navigation', navigationStarted)
    contents.removeListener('render-process-gone', invalidateDocument)
    invalidateDocument()
    peers.delete(owner)
    forgetFileTransferLayer(owner)
  }
}
