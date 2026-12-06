import { PLAYER_REPORT_URL_BUDGET, type ObservedPlayers } from '../../contracts/resource-players'

type PlayerIdentity = { ids: WeakMap<Element, number>; sequence: number; picked: number; pickRevision: number }
const documentPlayers = new WeakMap<Document, PlayerIdentity>()

// Runs in the embedded frame preload's isolated world. Sources describe ownership only;
// the network adapter remains responsible for deciding what gets captured.
export function observePageResourcePlayers(page: Document, report: (value: ObservedPlayers) => void) {
  const identity = documentPlayers.get(page) ?? { ids: new WeakMap<Element, number>(), sequence: 0, picked: 0, pickRevision: 0 }
  documentPlayers.set(page, identity)
  const observers = new Map<Document, MutationObserver>()
  let previous = ''
  let queued: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const selector = 'audio,video,source,track,iframe,base'
  function idFor(element: Element) {
    const known = identity.ids.get(element)
    if (known) return known
    identity.ids.set(element, ++identity.sequence)
    return identity.sequence
  }
  function schedule() {
    if (queued === undefined && !stopped) queued = setTimeout(scan, 40)
  }
  function pick(event: Event) {
    if (!event.isTrusted) return
    const media = event.composedPath().find(node => (node as Element)?.matches?.('audio,video')) as Element | undefined
    if (!media) return
    identity.picked = idFor(media)
    identity.pickRevision++
    schedule()
  }
  function loaded(event: Event) {
    if ((event.target as Element)?.matches?.(selector)) schedule()
  }
  function release(doc: Document) {
    observers.get(doc)?.disconnect()
    observers.delete(doc)
    doc.removeEventListener('click', pick, true)
    doc.removeEventListener('load', loaded, true)
    doc.removeEventListener('loadedmetadata', loaded, true)
    doc.removeEventListener('emptied', loaded, true)
  }
  function watch(doc: Document) {
    if (observers.has(doc)) return
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === 'attributes'
        ? (record.target as Element).matches(selector)
        : [...record.addedNodes, ...record.removedNodes].some(node =>
          node.nodeType === 1 && ((node as Element).matches(selector) || (node as Element).querySelector(selector))))) schedule()
    })
    observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'href', 'title', 'aria-label'] })
    observers.set(doc, observer)
    doc.addEventListener('click', pick, true)
    doc.addEventListener('load', loaded, true)
    doc.addEventListener('loadedmetadata', loaded, true)
    doc.addEventListener('emptied', loaded, true)
  }
  function scan() {
    queued = undefined
    if (stopped) return
    const seen = new Set<Document>()
    const players: ObservedPlayers['players'] = []
    let oversized = false
    let urlLength = 0
    function visit(doc: Document) {
      if (seen.has(doc) || oversized) return
      if (seen.size >= 64) { oversized = true; return }
      seen.add(doc)
      watch(doc)
      for (const media of doc.querySelectorAll<HTMLMediaElement>('video,audio')) {
        if (players.length >= 128) { oversized = true; return }
        const urls = new Set<string>()
        const add = (url: string) => {
          if (!/^https?:\/\//i.test(url)) return
          const address = url.split('#', 1)[0]
          if (urls.has(address)) return
          urlLength += address.length
          if (address.length > 8192 || urls.size >= 128 || urlLength > PLAYER_REPORT_URL_BUDGET) oversized = true
          else urls.add(address)
        }
        add(media.currentSrc)
        if (media.hasAttribute('src')) add(media.src)
        for (const source of media.querySelectorAll<HTMLSourceElement | HTMLTrackElement>('source[src],track[src]')) {
          if (oversized) return
          add(source.src)
        }
        players.push({ id: idFor(media), label: (media.getAttribute('aria-label') || media.title || '').trim().slice(0, 120), urls: [...urls] })
      }
      for (const frame of doc.querySelectorAll('iframe')) {
        const child = frame.contentDocument
        if (child) visit(child)
      }
    }
    visit(page)
    for (const doc of observers.keys()) if (!seen.has(doc)) release(doc)
    // Partial observations could claim a URL shared by a player beyond the budget.
    if (oversized) players.length = 0
    players.sort((left, right) => left.id - right.id)
    if (!players.some(item => item.id === identity.picked)) identity.picked = 0
    const observation = { players, picked: identity.picked, pickRevision: identity.pickRevision }
    const encoded = JSON.stringify(observation)
    if (encoded !== previous) { previous = encoded; report(observation) }
  }
  scan()
  return () => {
    stopped = true
    clearTimeout(queued)
    for (const doc of observers.keys()) release(doc)
  }
}
