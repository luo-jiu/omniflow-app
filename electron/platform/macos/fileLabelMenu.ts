import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { app } from 'electron';
import { getFileLabelPaletteEntries, type NativeFileLabelPaletteItem } from '../../../src/shared/directory-menu';
import { getFileLabelSwatchColors } from '../../../src/shared/file-label-swatch';

interface FileLabelMenuAddon {
  armPalettes(marker: string, swatches: readonly (readonly [string, string])[], folderCount: number): boolean;
  disarm(marker: string): void;
}

const load = createRequire(import.meta.url);
let addon: FileLabelMenuAddon | undefined;
let loadFailureReported = false;

function loadFileLabelMenuAddon() {
  if (addon) return addon;
  try {
    const folder = app.isPackaged
      ? path.join(process.resourcesPath, 'file-label-menu')
      : path.join(app.getAppPath(), 'build/native/file-label-menu', 'darwin-' + process.arch);
    addon = load(path.join(folder, 'file-label-menu.node')) as FileLabelMenuAddon;
    return addon;
  } catch (error) {
    if (!loadFailureReported) {
      loadFailureReported = true;
      console.warn('无法加载系统菜单标签色板', error);
    }
    return undefined;
  }
}

export function preloadFileLabelMenu() {
  loadFileLabelMenuAddon();
}

export function prepareDirectoryMenuPalettes(item: NativeFileLabelPaletteItem | undefined, folderCount: number) {
  const native = loadFileLabelMenuAddon();
  if (!native) return;
  try {
    const marker = 'omniflow-file-labels-' + randomUUID();
    const swatches = (item ? getFileLabelPaletteEntries(item) : []).map(({ color, presetKey }) => {
      const { fill, outline } = getFileLabelSwatchColors(color, presetKey);
      return [fill, outline] as const;
    });
    if (native.armPalettes(marker, swatches, folderCount)) {
      return { marker, release: () => native.disarm(marker) };
    }
  } catch (error) {
    console.warn('无法启用系统菜单标签色板', error);
  }
}
