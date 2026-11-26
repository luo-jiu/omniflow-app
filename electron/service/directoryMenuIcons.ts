import { createRequire } from 'node:module';
import { nativeImage, type NativeImage } from 'electron';
import type { DirectoryMenuIcon, DirectoryMenuIconTheme } from '../../src/shared/directory-menu';

const require = createRequire(import.meta.url);
const iconSize = 13;
const assets = import.meta.glob(
  '../../src/assets/icons/{material,outline-folders}/folder-{base,asmr,audio,comic,gallery,video}.svg',
  { eager: true, import: 'default', query: '?raw' },
) as Record<string, string>;
const cache = new Map<string, NativeImage>();

export function getDirectoryMenuIcon(icon: DirectoryMenuIcon, theme: DirectoryMenuIconTheme): NativeImage | undefined {
  const name = icon === 'DEF' ? 'base' : icon.toLowerCase();
  const folder = theme === 'outline' ? 'outline-folders' : 'material';
  const asset = `../../src/assets/icons/${folder}/folder-${name}.svg`;
  const cached = cache.get(asset);
  if (cached) return cached;
  const svg = assets[asset];
  if (!svg) return undefined;

  try {
    const { createCanvas, Image } = require('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
    const bitmap = nativeImage.createEmpty();
    const source = Buffer.from(svg);
    // The NSMenu image slot is in points. Supply a square bitmap at each backing scale.
    for (const scaleFactor of [1, 2]) {
      const size = iconSize * scaleFactor;
      const image = new Image(size, size);
      image.src = source;
      const canvas = createCanvas(size, size);
      canvas.getContext('2d').drawImage(image, 0, 0, size, size);
      bitmap.addRepresentation({ scaleFactor, buffer: canvas.toBuffer('image/png') });
    }
    if (bitmap.isEmpty()) return undefined;
    cache.set(asset, bitmap);
    return bitmap;
  } catch {
    return undefined;
  }
}
