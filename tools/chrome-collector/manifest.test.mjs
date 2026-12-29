import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { expect, it } from 'vitest'
import { collectorErrors } from '@/shared/chrome-collector'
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

it('ships the default desktop tree icons inside the standalone extension', () => {
  const css = readFileSync(new URL('../../chrome-extension/panel.css', import.meta.url), 'utf8')
  for (const icon of ['folder-base.svg', 'folder-base-open.svg']) {
    const desktop = readFileSync(new URL('../../src/assets/icons/material/' + icon, import.meta.url))
    expect(readFileSync(new URL('../../chrome-extension/' + icon, import.meta.url))).toEqual(desktop)
    expect(css).toContain(icon)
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
