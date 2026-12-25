import type { MseSpoolStore } from '../processing/mse-spool'

// Control writes and exports serialize separately so saving can wait for already accepted writes.
export function createMseQueues(clear: MseSpoolStore['clear']) {
  const controls = new Map<string, Promise<void>>()
  const saves = new Map<string, Promise<void>>()

  function enqueue(queue: Map<string, Promise<void>>, tabId: string, task: () => Promise<void>) {
    const previous = queue.get(tabId) || Promise.resolve()
    const next = previous.catch(() => undefined).then(task)
    queue.set(tabId, next)
    void next.finally(() => {
      if (queue.get(tabId) === next) queue.delete(tabId)
    }).catch(() => undefined)
    return next
  }

  return {
    enqueueEmbeddedBrowserMseControl: (tabId: string, task: () => Promise<void>) => enqueue(controls, tabId, task),
    enqueueMseSave: (tabId: string, task: () => Promise<void>) => enqueue(saves, tabId, task),
    pendingMseWrites: (tabId: string) => controls.get(tabId),
    hasPending: (tabId: string) => controls.has(tabId) || saves.has(tabId),
    async clearEmbeddedBrowserMseSpoolFiles(options: Parameters<MseSpoolStore['clear']>[0]) {
      await clear(options)
    },
    pending: () => Promise.allSettled([...controls.values(), ...saves.values()]),
    clear() {
      controls.clear()
      saves.clear()
    },
  }
}
