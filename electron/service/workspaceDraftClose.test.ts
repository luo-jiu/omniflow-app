import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, it, vi } from 'vitest'
import { installWorkspaceDraftClose } from './workspaceDraftClose'

function fixture() {
  const contents = Object.assign(new EventEmitter(), {
    ipc: new EventEmitter(), mainFrame: {}, isDestroyed: () => false, send: vi.fn(),
  })
  const drafts = installWorkspaceDraftClose({ webContents: contents } as unknown as BrowserWindow)
  const event = { senderFrame: contents.mainFrame }
  return { contents, drafts, event }
}

it('waits for matching confirmation from the same document before closing with an editor', async () => {
  const { contents, drafts, event } = fixture()
  expect(await drafts.flush()).toBe(true)
  contents.ipc.emit('workspace:editors-active', event, true)
  const first = drafts.flush()
  expect(drafts.flush()).toBe(first)
  const [[, ticket]] = contents.send.mock.calls
  contents.ipc.emit('workspace:drafts-settled', { senderFrame: {} }, ticket, true)
  contents.ipc.emit('workspace:drafts-settled', event, 'another-close', true)
  expect(drafts.flush()).toBe(first)
  contents.ipc.emit('workspace:drafts-settled', event, ticket, false)
  expect(await first).toBe(false)
  const second = drafts.flush()
  contents.ipc.emit('workspace:drafts-settled', event, contents.send.mock.calls[1][1], true)
  expect(await second).toBe(true)
})

it('abandons an outstanding write when its document is replaced', async () => {
  const { contents, drafts, event } = fixture()
  contents.ipc.emit('workspace:editors-active', event, true)
  const pending = drafts.flush()
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(await pending).toBe(false)
  expect(drafts.hasEditors()).toBe(false)
})

it('allows time for an interactive local save prompt and still respects cancellation', async () => {
  vi.useFakeTimers()
  try {
    const { contents, drafts, event } = fixture()
    contents.ipc.emit('workspace:editors-active', event, true, true)
    const pending = drafts.flush()
    vi.advanceTimersByTime(6000)
    expect(drafts.flush()).toBe(pending)
    contents.ipc.emit('workspace:drafts-settled', event, contents.send.mock.calls[0][1], false)
    expect(await pending).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
