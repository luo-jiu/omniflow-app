import { afterEach, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserExternalToolReceipt } from '../model/embedded-browser-external-tools'
import { dispatchWithFeedback } from './dispatch-with-feedback'

vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'en-US' }))

const resources = ['first', 'second', 'third'].map(id => ({ id, name: id, tabId: 'fixture' }))
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it.each([
  ['aria2', { status: 'queued', gid: 'a1bc000000000001' }, '1 task added to the Example queue.'],
  ['command', { status: 'command-started' }, 'Example started for 1 resource.'],
  ['protocol', { status: 'protocol-opened' }, 'Asked the system to open 1 resource with Example.'],
] as const)('reports the confirmed %s action', async (key, receipt, text) => {
  vi.stubGlobal('window', { electronEmbeddedBrowser: { dispatchExternalTool: vi.fn().mockResolvedValue(receipt) } })
  await dispatchWithFeedback({ key, label: 'Example' }, resources.slice(0, 1), toast)
  expect(toast.success).toHaveBeenCalledWith(text)
})

it('stops the batch at an unconfirmed receipt and reports what was already acknowledged', async () => {
  const dispatchExternalTool = vi.fn<() => Promise<EmbeddedBrowserExternalToolReceipt>>()
    .mockResolvedValueOnce({ status: 'queued', gid: 'a1bc000000000001' })
    .mockResolvedValueOnce({ status: 'failed', reason: 'timeout' })
  vi.stubGlobal('window', { electronEmbeddedBrowser: { dispatchExternalTool } })
  await dispatchWithFeedback({ key: 'aria2', label: 'Example' }, resources, toast)
  expect(dispatchExternalTool).toHaveBeenCalledTimes(2)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledWith('Stopped at “second” after 1 of 3 confirmed. aria2 did not reply in time. Check its queue before sending again.')
})
