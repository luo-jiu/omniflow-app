import { nativeImage, nativeTheme, type NativeImage } from 'electron';
import bitmaps from 'virtual:omniflow-directory-menu-bitmaps';
import {
  getDirectoryArchiveIconColor, type ArchiveFolderIconType, type DirectoryMenuIcon, type DirectoryMenuIconTheme, type FileLabelPaletteEntry,
} from '../../src/shared/directory-menu';
import { type BROWSER_TOOLBAR_MENU_ICON_PATHS, DIRECTORY_MENU_ACTION_PAINT, type DirectoryMenuActionIcon } from '../../src/shared/directory-menu-action-icons';
import { FILE_LABEL_SWATCH_SIZE, getFileLabelSwatchColors } from '../../src/shared/file-label-swatch';

const cache = new Map<string, NativeImage>();

function getMenuImage(key: string, template = false): NativeImage | undefined {
  const cached = cache.get(key);
  if (cached) return cached;

  const representations = bitmaps[key];
  if (!representations) return undefined;
  try {
    const image = nativeImage.createEmpty();
    representations.forEach((encoded, index) => {
      image.addRepresentation({ scaleFactor: index + 1, buffer: Buffer.from(encoded, 'base64') });
    });
    if (image.isEmpty()) return undefined;
    if (template) image.setTemplateImage(true);
    cache.set(key, image);
    return image;
  } catch {
    // A menu command still works if the platform cannot decode its icon.
    return undefined;
  }
}

export function getDirectoryMenuIcon(icon: DirectoryMenuIcon, theme: DirectoryMenuIconTheme): NativeImage | undefined {
  return getMenuImage(`folder:${theme}:${icon}`);
}

export function getDirectoryMenuPaletteIcon(icon: DirectoryMenuIcon, theme: DirectoryMenuIconTheme, checked: boolean) {
  const mark = checked ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : 'plain';
  return getMenuImage(`folder-palette:${theme}:${icon}:${mark}`);
}

export function getDirectoryMenuActionIcon(icon: DirectoryMenuActionIcon): NativeImage | undefined {
  return getMenuImage(`action:${icon}`, !DIRECTORY_MENU_ACTION_PAINT[icon]);
}

export function getBrowserToolbarMenuIcon(icon: keyof typeof BROWSER_TOOLBAR_MENU_ICON_PATHS): NativeImage | undefined {
  const template = process.platform === 'darwin';
  const mode = !template && nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return getMenuImage(`browser:${icon}:${mode}`, template);
}

export function getDirectoryMenuArchiveIcon(type: ArchiveFolderIconType, theme: DirectoryMenuIconTheme): NativeImage | undefined {
  return getMenuImage(`action:archive-mode:${getDirectoryArchiveIconColor(type, theme)}`);
}

export function getFileLabelMenuIcon({ color, presetKey }: Pick<FileLabelPaletteEntry, 'color' | 'presetKey'>, checked: boolean): NativeImage | undefined {
  if (presetKey) return getMenuImage(`file-label:${presetKey}:${checked}`);

  try {
    const scaleFactor = 2;
    const size = 24 * scaleFactor;
    const radius = FILE_LABEL_SWATCH_SIZE * scaleFactor / 2;
    const buffer = Buffer.alloc(size * size * 4);
    const { fill, outline } = getFileLabelSwatchColors(color);
    const readChannel = (hex: string, offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16);
    const swatches = [fill, outline].map(hex => ({
      rgb: [1, 3, 5].map(offset => readChannel(hex, offset)),
      alpha: hex.length === 9 ? readChannel(hex, 7) / 255 : 1,
    }));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
        if (distance >= radius + 0.5) continue;
        const swatch = swatches[distance > radius - scaleFactor ? 1 : 0];
        const alpha = Math.min(1, radius + 0.5 - distance) * swatch.alpha;
        const offset = (y * size + x) * 4;
        // Electron's macOS native menu bitmaps use premultiplied BGRA pixels.
        buffer[offset] = Math.round(swatch.rgb[2] * alpha);
        buffer[offset + 1] = Math.round(swatch.rgb[1] * alpha);
        buffer[offset + 2] = Math.round(swatch.rgb[0] * alpha);
        buffer[offset + 3] = Math.round(255 * alpha);
      }
    }
    const image = nativeImage.createFromBitmap(buffer, { width: size, height: size, scaleFactor });
    return image.isEmpty() ? undefined : image;
  } catch {
    return undefined;
  }
}
