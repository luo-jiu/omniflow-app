import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, Image } from '@napi-rs/canvas';
import type { Plugin } from 'vite';
import {
  DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_SIZE, DIRECTORY_MENU_ICON_THEMES, MINIMAL_DIRECTORY_MENU_ICON_STYLES,
} from '../src/shared/directory-menu';
import {
  DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH, DIRECTORY_MENU_ACTION_ICON_VIEW_BOX, DIRECTORY_MENU_ACTION_PAINT, DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '../src/shared/directory-menu-action-icons';
import { FILE_LABEL_PRESETS } from '../src/shared/file-label-presets';
import { FILE_LABEL_SWATCH_SIZE } from '../src/shared/file-label-swatch';
import { getMinimalNodeIconSvg } from '../src/shared/minimal-node-icons';

const moduleId = 'virtual:omniflow-directory-menu-bitmaps';

function representations(svg: string, points: number): string[] {
  const source = Buffer.from(svg);
  return [1, 2].map(scale => {
    const size = points * scale;
    const image = new Image(size, size);
    image.src = source;
    const canvas = createCanvas(size, size);
    canvas.getContext('2d').drawImage(image, 0, 0, size, size);
    return canvas.toBuffer('image/png').toString('base64');
  });
}

// Compile the small, fixed menu artwork with the app so opening a menu never loads a graphics engine.
export function directoryMenuBitmaps(): Plugin {
  return {
    name: 'omniflow-directory-menu-bitmaps',
    resolveId(id) {
      if (id === moduleId) return '\0' + moduleId;
    },
    load(id) {
      if (id !== '\0' + moduleId) return;
      const bitmaps: Record<string, string[]> = {};
      for (const [key, paths] of Object.entries(DIRECTORY_MENU_ACTION_PATHS)) {
        const shapes = paths.map(path => `<path d="${path}"/>`).join('');
        const paint = DIRECTORY_MENU_ACTION_PAINT[key as DirectoryMenuActionIcon];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${DIRECTORY_MENU_ICON_SIZE}" height="${DIRECTORY_MENU_ICON_SIZE}" viewBox="${DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}" fill="${paint?.fill ?? 'none'}" stroke="${paint?.stroke ?? 'black'}" stroke-width="${DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
        bitmaps[`action:${key}`] = representations(svg, DIRECTORY_MENU_ICON_SIZE);
      }
      for (const theme of DIRECTORY_MENU_ICON_THEMES) {
        for (const icon of DIRECTORY_MENU_FOLDER_ICONS) {
          const name = icon === 'DEF' ? 'base' : icon.toLowerCase();
          let svg: string | undefined;
          if (theme === 'material' || theme === 'outline') {
            const folder = theme === 'outline' ? 'outline-folders' : 'material';
            const file = fileURLToPath(new URL(`../src/assets/icons/${folder}/folder-${name}.svg`, import.meta.url));
            this.addWatchFile(file);
            svg = readFileSync(file, 'utf8');
          } else {
            const { mode, style } = MINIMAL_DIRECTORY_MENU_ICON_STYLES[theme];
            svg = getMinimalNodeIconSvg(`folder-${name}`, mode, style);
          }
          if (!svg) throw new Error(`Missing directory menu icon: ${theme}/${name}`);
          bitmaps[`folder:${theme}:${icon}`] = representations(svg, DIRECTORY_MENU_ICON_SIZE);
        }
      }
      const swatchRadius = FILE_LABEL_SWATCH_SIZE / 2;
      for (const preset of FILE_LABEL_PRESETS) {
        for (const checked of [false, true]) {
          const check = checked ? '<path d="m8.7 12 2.2 2.2 4.4-4.6" fill="none" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' : '';
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="${swatchRadius}" fill="${preset.outline}"/><circle cx="12" cy="12" r="${swatchRadius - 1}" fill="${preset.color}"/>${check}</svg>`;
          bitmaps[`file-label:${preset.presetKey}:${checked}`] = representations(svg, 24);
        }
      }
      return `export default ${JSON.stringify(bitmaps)};`;
    },
  };
}
