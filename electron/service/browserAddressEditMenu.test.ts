import { EventEmitter } from 'node:events'
import type { BrowserWindow, ContextMenuParams, MenuItemConstructorOptions } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'
import { installBrowserAddressEditMenu } from './browserAddressEditMenu'
import type { AppLocale } from '../../src/shared/i18n'

const mock = vi.hoisted(() => ({ menu: vi.fn(), popup: vi.fn(), formats: vi.fn() }))
vi.mock('electron', () => ({
  Menu: { buildFromTemplate: mock.menu }, clipboard: { availableFormats: mock.formats },
}))

function host(tab: string, getLocale?: () => AppLocale) {
  const selection = { tab, field: 'toolbar', hasText: true, hasSelection: true }
  const frame = { detached: false, executeJavaScript: vi.fn().mockResolvedValue(selection) }
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, mainFrame: frame, getZoomFactor: () => 1.5,
    cut: vi.fn(), copy: vi.fn(), paste: vi.fn(), selectAll: vi.fn(),
  })
  const window = { webContents: contents, isDestroyed: () => false } as unknown as BrowserWindow
  installBrowserAddressEditMenu(window, getLocale)
  const show = (props: Partial<ContextMenuParams> = {}) => contents.emit('context-menu', {}, {
    frame, isEditable: true, formControlType: 'input-text', x: 150, y: 84, menuSourceType: 'mouse',
    editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }, ...props,
  })
  return { selection, frame, contents, window, show }
}
function item(label: string) {
  return (mock.menu.mock.lastCall?.[0] as MenuItemConstructorOptions[]).find(entry => entry.label === label)!
}
beforeEach(() => {
  vi.clearAllMocks()
  mock.menu.mockImplementation(() => ({ popup: mock.popup }))
  mock.formats.mockReturnValue(['text/plain'])
})

it('opens at the click in the originating window and dispatches editing to that window alone', async () => {
  const first = host('first')
  const second = host('second')
  second.show()
  await vi.waitFor(() => expect(mock.popup).toHaveBeenCalledOnce())
  expect(mock.popup).toHaveBeenCalledWith({ window: second.window, frame: second.frame, x: 150, y: 84 })
  expect(second.frame.executeJavaScript.mock.calls[0][0]).toContain('elementFromPoint(100, 56)')
  for (const [label, method] of [['剪切','cut'], ['复制','copy'], ['粘贴','paste'], ['全选','selectAll']] as const) {
    await (item(label).click as () => void)()
    expect(second.contents[method]).toHaveBeenCalledOnce()
    expect(first.contents[method]).not.toHaveBeenCalled()
  }
})

it('disables selection commands on an empty address and paste for a non-text clipboard', async () => {
  const browser = host('blank')
  browser.frame.executeJavaScript.mockResolvedValue({ tab: 'blank', hasText: false, hasSelection: false })
  mock.formats.mockReturnValue(['image/png'])
  browser.show()
  await vi.waitFor(() => expect(mock.popup).toHaveBeenCalledOnce())
  expect(['剪切', '复制', '粘贴', '全选'].map(label => item(label).enabled)).toEqual([false, false, false, false])
})

it('runs Paste from the English menu after the original window switches languages', async () => {
  let locale: AppLocale = 'zh-CN'
  const browser = host('page', () => locale)
  browser.show()
  await vi.waitFor(() => expect(item('粘贴')).toBeDefined())
  locale = 'en-US'
  browser.show()
  await vi.waitFor(() => expect(item('Paste')).toBeDefined())
  await (item('Paste').click as () => void)()
  expect(browser.contents.paste).toHaveBeenCalledOnce()
})

it('ignores nested frames, other editable fields, and a tab or document replaced while the menu is open', async () => {
  const browser = host('page')
  browser.show({ frame: null })
  browser.show({ isEditable: false })
  browser.show({ formControlType: 'input-password' })
  expect(browser.frame.executeJavaScript).not.toHaveBeenCalled()
  browser.frame.executeJavaScript.mockResolvedValueOnce(null)
  browser.show()
  await Promise.resolve()
  expect(mock.popup).not.toHaveBeenCalled()
  browser.show({ menuSourceType: 'keyboard' })
  await vi.waitFor(() => expect(mock.popup).toHaveBeenCalledOnce())
  expect(browser.frame.executeJavaScript.mock.lastCall?.[0]).not.toContain('elementFromPoint')
  const paste = item('粘贴').click as () => void
  browser.frame.executeJavaScript.mockResolvedValue({ ...browser.selection, tab: 'replacement' })
  await paste()
  browser.frame.executeJavaScript.mockResolvedValue({ ...browser.selection, field: 'new-tab' })
  await paste()
  browser.frame.detached = true
  browser.frame.executeJavaScript.mockResolvedValue(browser.selection)
  await paste()
  expect(browser.contents.paste).not.toHaveBeenCalled()
})
