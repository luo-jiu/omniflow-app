import { afterEach, expect, it, vi } from 'vitest'
import { observeBrowserActivity } from './browser-memory-activity'

afterEach(() => { vi.unstubAllGlobals() })

it('samples only on demand in the isolated document and only sends the private KiB counter', async () => {
  const getProcessMemoryInfo = vi.fn()
    .mockResolvedValueOnce({ private: 1537, shared: 200, residentSet: 4192 })
    .mockRejectedValueOnce(new Error('not available'))
    .mockResolvedValue({ private: 4096 })
  vi.stubGlobal('process', { ...process, getProcessMemoryInfo })
  vi.stubGlobal('window', { addEventListener: vi.fn() })
  const on = vi.fn(), send = vi.fn()
  observeBrowserActivity({ on, send } as unknown as Electron.IpcRenderer)
  const measure = on.mock.calls.find(([channel]) => channel === 'browser-memory:measure')![1]
  await measure({}, null)
  expect(getProcessMemoryInfo).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  await measure({}, 'one')
  await measure({}, 'two')
  expect(send.mock.calls).toEqual([
    ['browser-memory:measured', 'one', 1537],
    ['browser-memory:measured', 'two', null],
  ])
  send.mockImplementationOnce(() => { throw new Error('gone') })
  await expect(measure({}, 'closed')).resolves.toBeUndefined()
  expect(getProcessMemoryInfo.mock.calls).toEqual([[], [], []])
})
