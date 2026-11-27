import { createRequire } from 'node:module';
import { nativeImage, type NativeImage } from 'electron';
import {
  DIRECTORY_MENU_ICON_SIZE,
  MINIMAL_DIRECTORY_MENU_ICON_STYLES,
  type DirectoryMenuIcon,
  type DirectoryMenuIconTheme,
} from '../../src/shared/directory-menu';
import { getMinimalNodeIconSvg } from '../../src/shared/minimal-node-icons';
import {
  DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH,
  DIRECTORY_MENU_ACTION_ICON_VIEW_BOX,
  DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '../../src/shared/directory-menu-action-icons';

const require = createRequire(import.meta.url);
const assets = import.meta.glob(
  '../../src/assets/icons/{material,outline-folders}/folder-{base,asmr,audio,comic,gallery,video}.svg',
  { eager: true, import: 'default', query: '?raw' },
) as Record<string, string>;
const cache = new Map<string, NativeImage>();

function rasterizeMenuIcon(cacheKey: string, svg: string, iconSize: number, template = false): NativeImage | undefined {
  const cached = cache.get(cacheKey);
  if (cached) return cached;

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
    if (template) bitmap.setTemplateImage(true);
    cache.set(cacheKey, bitmap);
    return bitmap;
  } catch {
    return undefined;
  }
}

export function getDirectoryMenuIcon(icon: DirectoryMenuIcon, theme: DirectoryMenuIconTheme): NativeImage | undefined {
  const name = icon === 'DEF' ? 'base' : icon.toLowerCase();
  if (theme !== 'material' && theme !== 'outline') {
    const { mode, style } = MINIMAL_DIRECTORY_MENU_ICON_STYLES[theme];
    const svg = getMinimalNodeIconSvg(`folder-${name}`, mode, style);
    if (svg) return rasterizeMenuIcon(`${theme}:${name}`, svg, DIRECTORY_MENU_ICON_SIZE);
  }
  const folder = theme === 'outline' ? 'outline-folders' : 'material';
  const asset = `../../src/assets/icons/${folder}/folder-${name}.svg`;
  const svg = assets[asset];
  return svg ? rasterizeMenuIcon(asset, svg, DIRECTORY_MENU_ICON_SIZE) : undefined;
}

export function getDirectoryMenuActionIcon(icon: DirectoryMenuActionIcon): NativeImage | undefined {
  const size = DIRECTORY_MENU_ICON_SIZE;
  const paths = DIRECTORY_MENU_ACTION_PATHS[icon].map(path => `<path d="${path}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}" fill="none" stroke="black" stroke-width="${DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  return rasterizeMenuIcon(`action:${icon}`, svg, size, true);
}
