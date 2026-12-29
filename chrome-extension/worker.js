import { registerImageMenus } from './worker-menus.js'
import { createCollector } from './worker-session.js'

const api = globalThis.chrome
const collector = createCollector(api)
const panel = api.runtime.getURL('panel.html')

function validWindow(id) {
  return Number.isSafeInteger(id) && id >= 0
}

// Admit gestures in order. Never hold the queue while waiting for a native reply.
let admission = Promise.resolve()
function dispatch(windowId, work) {
  const lookup = api.windows.get(windowId).catch(() => null)
  const started = admission.then(async () => {
    const win = await lookup
    return { result: win?.type === 'normal' && !win.incognito
      ? work()
      : { ok: false, error: 'accessDenied' } }
  })
  admission = started.then(() => {}, () => {})
  return started.then(({ result }) => result).catch(() => ({ ok: false, error: 'internalError' }))
}

registerImageMenus(api, (windowId, source, choose) => {
  if (!validWindow(windowId)) return
  // Chrome requires this call in the click itself, before any async lookup.
  void api.sidePanel.open({ windowId }).catch(() => {})
  void dispatch(windowId, () => collector.image(windowId, source, choose))
})

api.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== api.runtime.id || sender.url !== panel || sender.tab?.incognito
    || !validWindow(message?.windowId)) return false
  dispatch(message.windowId, () => collector.command(message)).then(reply)
  return true
})

api.windows.onRemoved.addListener(windowId => {
  void admission.then(() => collector.closeWindow(windowId)).catch(() => {})
})
