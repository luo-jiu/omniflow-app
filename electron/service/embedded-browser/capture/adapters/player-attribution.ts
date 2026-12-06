import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { ObservedPlayers } from '../../contracts/resource-players'
import { parsePlayerInventory, PLAYER_REPORT_URL_BUDGET } from '../../contracts/resource-players'

export function bindPlayerAttribution(contents: WebContents, bind: () => ((report: ObservedPlayers) => void) | null) {
  let enabled = false
  let token = ''
  let receive: ReturnType<typeof bind> = null
  function notify() {
    receive = enabled ? bind() : null
    token = receive ? randomUUID() : ''
    if (!contents.isDestroyed() && !contents.mainFrame.detached) contents.mainFrame.send('browser-capture:players-mode', token)
  }
  contents.ipc.on('browser-capture:players-ready', event => {
    if (event.senderFrame === contents.mainFrame && enabled) notify()
  })
  contents.ipc.on('browser-capture:players-update', (event, nonce, observation: ObservedPlayers) => {
    if (!token || nonce !== token || !receive || event.senderFrame !== contents.mainFrame || contents.mainFrame.detached) return
    let urlLength = 0
    if (!parsePlayerInventory({ ...observation, document: '0-0' }) || !observation.players.every(player =>
      Array.isArray(player.urls) && player.urls.length <= 128 && player.urls.every(url =>
        typeof url === 'string' && url.length <= 8192 && (urlLength += url.length) <= PLAYER_REPORT_URL_BUDGET && /^https?:\/\//i.test(url)))) return
    receive(observation)
  })
  return (next: boolean) => {
    if (enabled === next) return
    enabled = next
    notify()
  }
}
