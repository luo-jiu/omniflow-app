import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { expect, it } from 'vitest'
import { collectorErrors } from '@/shared/chrome-collector'
import { DIRECTORY_MENU_ICON_THEMES } from '@/shared/directory-menu'
import { buildTreeIcons, treeIconSymbol } from './build-tree-icons.mjs'
import { ORIGIN } from '../../electron/service/chrome-collector/transport-protocol.mjs'
import { native } from '../../chrome-extension/worker-native.js'
import { messages } from '../../chrome-extension/panel-i18n.js'

const read = file => JSON.parse(readFileSync(new URL('../../chrome-extension/' + file, import.meta.url), 'utf8'))
const manifest = read('manifest.json')

it('fills the Chrome toolbar slot at each scale while retaining transparent corners', async () => {
  for (const size of [16, 32, 48]) {
    const icon = manifest.action.default_icon[size]
    const image = await loadImage(readFileSync(new URL('../../chrome-extension/' + icon, import.meta.url)))
    expect([image.width, image.height]).toEqual([size, size])
    const context = createCanvas(size, size).getContext('2d')
    context.drawImage(image, 0, 0)
    const alpha = (x, y) => context.getImageData(x, y, 1, 1).data[3]
    expect(alpha(0, 0)).toBeLessThan(128)
    for (const edge of [0, size - 1]) {
      expect(alpha(edge, size / 2)).toBeGreaterThan(127)
      expect(alpha(size / 2, edge)).toBeGreaterThan(127)
    }
  }
})

it('ships the exact desktop tree sprite with unique IDs and symbol-local gradients', async () => {
  const svg = readFileSync(new URL('../../chrome-extension/tree-icons.svg', import.meta.url), 'utf8')
  expect(svg).toBe(await buildTreeIcons())
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
  expect(new Set(ids).size).toBe(ids.length)
  const icons = new Map([...svg.matchAll(/<symbol id="([^"]+)"[^>]*>(.*?)<\/symbol>/g)].map(m => [m[1], m[2]]))
  for (const body of icons.values()) {
    for (const [, ref] of body.matchAll(/url\(#([^)]+)\)/g)) expect(body).toContain('id="' + ref + '"')
  }
  for (const theme of DIRECTORY_MENU_ICON_THEMES) {
    for (const kind of ['base', 'comic', 'asmr', 'audio', 'video', 'gallery']) {
      const key = theme + '-folder-' + kind
      expect(icons.has(key) && icons.has(key + '-open'), key).toBe(true)
    }
  }
  for (const key of ['material-kotlin', 'material-maven', 'minimal-full-fill-dark-folder-comic']) {
    expect(icons.get(key)).toContain('url(#' + key + '--')
  }
  for (const mode of ['light', 'dark']) {
    for (const type of ['generic', 'text', 'image', 'audio', 'video', 'pdf']) {
      expect(icons.has('minimal-' + mode + '-file-' + type)).toBe(true)
    }
  }
  expect(svg).not.toMatch(/-archive|cc-switch|<script|<image|href=/)
})

it('refuses active content, remote paints and dangling gradient references during icon export', () => {
  for (const body of ['<script/>', '<path onload="x"/>', '<path fill="url(https://example.invalid/x)"/>',
    '<path fill="url(#absent)"/>', '<path style="fill:blue"/>']) {
    expect(() => treeIconSymbol('example', '<svg viewBox="0 0 16 16">' + body + '</svg>')).toThrow()
  }
})

it('pins the unpacked extension to the registered origin without site access', () => {
  const id = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
    .slice(0, 32).replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)))
  expect(ORIGIN).toBe('chrome-extension://' + id + '/')
  expect(manifest.permissions.slice().sort()).toEqual(['contextMenus', 'nativeMessaging', 'sidePanel', 'storage'])
  expect(manifest.host_permissions).toBeUndefined()
  expect(manifest.content_scripts).toBeUndefined()
  expect(manifest.incognito).toBe('not_allowed')
})

it('renders each desktop rejection in both languages and resolves the manifest strings', async () => {
  for (const locale of ['zh_CN', 'en']) {
    const dictionary = read('_locales/' + locale + '/messages.json')
    for (const label of [manifest.name, manifest.description, manifest.action.default_title]) {
      const key = /^__MSG_(.+)__$/.exec(label)[1]
      expect(dictionary[key].message.trim()).toBeTruthy()
    }
  }
  for (const error of collectorErrors) {
    const api = { runtime: { sendNativeMessage: async () => ({ ok: false, error }) } }
    await expect(native(api, 'profile', 'session', 'tasks')).rejects.toMatchObject({ message: error })
    expect(messages[error]).toHaveLength(2)
    expect(messages[error].every(value => value.trim())).toBe(true)
  }
})
