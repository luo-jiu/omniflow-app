import { readFile, writeFile } from 'node:fs/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'

// The macOS application canvas includes a safe area for the Dock. Chrome
// already spaces toolbar actions, so fit the rounded tile to its 16 DIP slot.
const root = new URL('../../', import.meta.url)
const tile = await loadImage(await readFile(new URL('build/icons/icon.png', root)))
if (tile.width !== 1024 || tile.height !== 1024) throw new Error('Check the app icon bounds before exporting')
for (const scale of [1, 2, 3]) {
  const size = 16 * scale
  const canvas = createCanvas(size, size)
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(tile, 96, 96, 832, 832, 0, 0, size, size)
  await writeFile(new URL('chrome-extension/icon-' + size + '.png', root), canvas.toBuffer('image/png'))
}
