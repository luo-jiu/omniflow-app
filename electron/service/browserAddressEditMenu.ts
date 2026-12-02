import { clipboard, Menu, type BrowserWindow, type ContextMenuParams, type WebFrameMain } from 'electron'
import { DEFAULT_LOCALE, getTranslator, type AppLocale } from '../../src/shared/i18n'

interface AddressSelection {
  tab: string
  field: string
  hasText: boolean
  hasSelection: boolean
}

// Only inspect the address field in our own document. Native menu coordinates are
// in DIP, while elementFromPoint uses CSS pixels at the document's current zoom.
function readAddressSelection(frame: WebFrameMain, point?: { x: number; y: number }): Promise<AddressSelection | null> {
  const target = point ? `document.elementFromPoint(${point.x}, ${point.y})` : 'document.activeElement'
  return frame.executeJavaScript(`(() => {
    const field = ${target}
    if (field !== document.activeElement || !field?.matches('input[data-browser-address-tab][data-browser-address-field]')
      || field.disabled || field.readOnly) return null
    return { tab: field.dataset.browserAddressTab, field: field.dataset.browserAddressField, hasText: field.value.length > 0,
      hasSelection: field.selectionStart !== field.selectionEnd }
  })()`).catch(() => null) as Promise<AddressSelection | null>
}

export function installBrowserAddressEditMenu(window: BrowserWindow, getLocale: () => AppLocale = () => DEFAULT_LOCALE) {
  const contents = window.webContents
  let revision = 0
  contents.on('context-menu', async (_event, params: ContextMenuParams) => {
    const request = ++revision
    const frame = params.frame
    if (!frame || frame !== contents.mainFrame || !params.isEditable || params.formControlType !== 'input-text') return
    const current = () => request === revision && !window.isDestroyed() && !contents.isDestroyed()
      && !frame.detached && frame === contents.mainFrame
    const zoom = contents.getZoomFactor()
    const point = params.menuSourceType === 'keyboard' ? undefined : { x: params.x / zoom, y: params.y / zoom }
    const selection = await readAddressSelection(frame, point)
    if (!selection || !current()) return

    const action = (label: string, command: 'cut' | 'copy' | 'paste' | 'selectAll', key: string, enabled: boolean) => ({
      label, accelerator: `CommandOrControl+${key}`, registerAccelerator: false, enabled,
      async click() {
        if (!current() || !enabled) return
        const active = await readAddressSelection(frame)
        if (current() && active?.tab === selection.tab && active.field === selection.field) contents[command]()
      },
    })
    const flags = params.editFlags
    const canPaste = flags.canPaste && clipboard.availableFormats().some(format => format.startsWith('text/'))
    const t = getTranslator(getLocale())
    Menu.buildFromTemplate([
      action(t('browser.address.cut'), 'cut', 'X', flags.canCut && selection.hasSelection),
      action(t('browser.address.copy'), 'copy', 'C', flags.canCopy && selection.hasSelection),
      action(t('browser.address.paste'), 'paste', 'V', canPaste),
      { type: 'separator' },
      action(t('browser.address.selectAll'), 'selectAll', 'A', flags.canSelectAll && selection.hasText),
    ]).popup({ window, frame, x: params.x, y: params.y })
  })
}
