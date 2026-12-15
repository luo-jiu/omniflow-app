import { afterEach, expect, it, vi } from 'vitest'
import { getRendererPrivateBytes } from '../src/service/workspace-tab-windows'
import type { WorkspaceTabWindowBridge } from '../src/shared/workspace-tab-window'

const expose = vi.hoisted(() => vi.fn())
const invoke = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ contextBridge: { exposeInMainWorld: expose }, ipcRenderer: { invoke } }))
import './preload'

const bridge: WorkspaceTabWindowBridge = expose.mock.calls.find(([name]) => name === 'electronWorkspaceTabWindows')![1]

afterEach(() => { vi.unstubAllGlobals() })

it('asks the main process for a guest by tab id and tolerates a closed tab', async () => {
  const browser: Window['electronEmbeddedBrowser'] = expose.mock.calls.find(([name]) => name === 'electronEmbeddedBrowser')![1]
  invoke.mockResolvedValueOnce(1537 * 1024).mockRejectedValueOnce(new Error('tab closed'))
  await expect(browser.getPagePrivateBytes('tab-a')).resolves.toBe(1537 * 1024)
  await expect(browser.getPagePrivateBytes('tab-a')).resolves.toBeNull()
  expect(invoke.mock.calls).toEqual(Array(2).fill(['embedded-browser:page-private-bytes', 'tab-a']))
})

it('returns only the current renderer’s private bytes, with one KiB conversion and no IPC', async () => {
  const getProcessMemoryInfo = vi.fn().mockResolvedValue({ private: 1537, shared: 600, residentSet: 5100 })
  vi.stubGlobal('process', { ...process, getProcessMemoryInfo })
  vi.stubGlobal('window', { electronWorkspaceTabWindows: bridge })
  await expect(getRendererPrivateBytes()).resolves.toBe(1537 * 1024)
  expect(getProcessMemoryInfo.mock.calls).toEqual([[]])
})

it.each([undefined, '64', 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
  'rejects an invalid private KiB sample (%s) even if other fields are valid',
  async value => {
    vi.stubGlobal('process', { ...process, getProcessMemoryInfo: async () => ({ private: value, shared: 700 }) })
    await expect(bridge.getRendererPrivateBytes()).resolves.toBeNull()
  },
)

it('returns null on a failed probe and can recover on the next call', async () => {
  const getProcessMemoryInfo = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue({ private: 512 })
  vi.stubGlobal('process', { ...process, getProcessMemoryInfo })
  await expect(bridge.getRendererPrivateBytes()).resolves.toBeNull()
  await expect(bridge.getRendererPrivateBytes()).resolves.toBe(512 * 1024)
})

it('returns null without a compatible preload or when the bridge fails', async () => {
  vi.stubGlobal('window', undefined)
  await expect(getRendererPrivateBytes()).resolves.toBeNull()
  vi.stubGlobal('window', { electronWorkspaceTabWindows: {} })
  await expect(getRendererPrivateBytes()).resolves.toBeNull()
  const read = vi.fn().mockRejectedValueOnce(new Error('disconnected')).mockResolvedValue(NaN)
  vi.stubGlobal('window', { electronWorkspaceTabWindows: { getRendererPrivateBytes: read } })
  await expect(getRendererPrivateBytes()).resolves.toBeNull()
  await expect(getRendererPrivateBytes()).resolves.toBeNull()
})
