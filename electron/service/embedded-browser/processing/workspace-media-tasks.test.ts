import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it } from 'vitest'
import { cancelWorkspaceMediaTasks, consumeWorkspaceMediaStart, reserveWorkspaceMediaStart, runWorkspaceMediaTask } from './workspace-media-tasks'

function workspace(id: number, libraryId: number) {
  const events = new EventEmitter()
  const frame = { url: '' }
  function navigate(library: number, sameDocument = true) {
    const url = `https://app.test/#/libraries/${library}`
    events.emit('did-start-navigation', { isMainFrame: true, isSameDocument: sameDocument, url })
    frame.url = url
  }
  navigate(libraryId)
  const sender = Object.assign(events, { id, mainFrame: frame, getURL: () => frame.url }) as unknown as WebContents
  return { events, navigate, sender }
}

function start(sender: WebContents) {
  let signal!: AbortSignal
  const result = runWorkspaceMediaTask(sender, active => {
    signal = active
    return new Promise<void>(resolve => active.addEventListener('abort', () => resolve(), { once: true }))
  })
  return { signal, result }
}

describe('workspace media task ownership', () => {
  it('admits only the originally selected files and operation after asynchronous preparation', async () => {
    const a = workspace(1, 17), b = workspace(2, 17)
    const intent = { libraryId: 17, operation: 'merge', inputs: ['video', 'audio'] }
    const id = reserveWorkspaceMediaStart(a.sender, intent)
    const stale = reserveWorkspaceMediaStart(a.sender, intent)
    a.navigate(22)
    expect(() => reserveWorkspaceMediaStart(a.sender, intent)).toThrow('INVALID_MEDIA_OWNER')
    expect(() => consumeWorkspaceMediaStart(b.sender, id, 'merge', intent.inputs)).toThrow()
    expect(() => consumeWorkspaceMediaStart(a.sender, id, 'audio', intent.inputs)).toThrow()
    expect(() => consumeWorkspaceMediaStart(a.sender, id, 'merge', ['different', 'audio'])).toThrow()
    expect(consumeWorkspaceMediaStart(a.sender, id, 'merge', ['audio', 'video'])).toBe(17)
    expect(() => consumeWorkspaceMediaStart(a.sender, id, 'merge', intent.inputs)).toThrow()
    await cancelWorkspaceMediaTasks({ libraryId: 17 })
    expect(() => consumeWorkspaceMediaStart(a.sender, stale, 'merge', intent.inputs)).toThrow()
    expect(a.events.listenerCount('did-start-navigation')).toBe(0)
  })
  it('keeps an in-flight job across A → B and releases exactly the originating workspace', async () => {
    const first = workspace(1, 17), second = workspace(2, 17)
    const a = start(first.sender), otherWindow = start(second.sender)
    first.navigate(22)
    const b = start(first.sender)
    expect(a.signal.aborted).toBe(false)
    expect(await cancelWorkspaceMediaTasks({ owner: first.sender, libraryId: 17 })).toBe(1)
    expect(a.signal.aborted).toBe(true)
    expect(b.signal.aborted).toBe(false)
    expect(otherWindow.signal.aborted).toBe(false)
    expect(await cancelWorkspaceMediaTasks({ libraryId: 17 })).toBe(1)
    expect(await cancelWorkspaceMediaTasks({ owner: first.sender })).toBe(1)
    await Promise.all([a.result, b.result, otherWindow.result])
  })

  it.each(['reload', 'render-process-gone', 'destroyed'])('aborts and detaches on %s', async reason => {
    const view = workspace(1, 17)
    const task = start(view.sender)
    if (reason === 'reload') view.navigate(17, false)
    else view.events.emit(reason)
    await task.result
    expect(task.signal.aborted).toBe(true)
    expect(view.events.listenerCount('did-start-navigation')).toBe(0)
  })
})
