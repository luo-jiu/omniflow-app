import { nativeImage, type NativeImage } from 'electron';
import bitmaps from 'virtual:omniflow-directory-menu-bitmaps';
import type { DirectoryMenuIcon, DirectoryMenuIconTheme } from '../../src/shared/directory-menu';
import type { DirectoryMenuActionIcon } from '../../src/shared/directory-menu-action-icons';
import type { FILE_LABEL_PRESETS } from '../../src/shared/file-label-presets';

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

export function getDirectoryMenuActionIcon(icon: DirectoryMenuActionIcon): NativeImage | undefined {
  return getMenuImage(`action:${icon}`, true);
}

export function getFileLabelMenuIcon(preset: (typeof FILE_LABEL_PRESETS)[number], checked: boolean): NativeImage | undefined {
  return getMenuImage(`file-label:${preset.presetKey}:${checked}`);
}
