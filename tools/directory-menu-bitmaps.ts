import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, Image } from '@napi-rs/canvas';
import type { Plugin } from 'vite';
import {
  DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_SIZE, DIRECTORY_MENU_ICON_THEMES, DIRECTORY_MENU_TYPE_OUTLINE_SIZE, MINIMAL_DIRECTORY_MENU_ICON_STYLES,
  getDirectoryArchiveIconColor,
} from '../src/shared/directory-menu';
import {
  BROWSER_TOOLBAR_MENU_ICON_PATHS, DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH, DIRECTORY_MENU_ACTION_ICON_VIEW_BOX, DIRECTORY_MENU_ACTION_PAINT, DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '../src/shared/directory-menu-action-icons';
import { FILE_LABEL_PRESETS } from '../src/shared/file-label-presets';
import { FILE_LABEL_SWATCH_SIZE } from '../src/shared/file-label-swatch';
import { getMinimalNodeIconSvg } from '../src/shared/minimal-node-icons';

const moduleId = 'virtual:omniflow-directory-menu-bitmaps';

function representations(svg: string, points: number, palette?: 'plain' | 'light' | 'dark'): string[] {
  const source = Buffer.from(svg);
  return [1, 2].map(scale => {
    const size = points * scale;
    const image = new Image(size, size);
    image.src = source;
    const canvasSize = palette ? 22 * scale : size;
    const canvas = createCanvas(canvasSize, canvasSize);
    const context = canvas.getContext('2d');
    const inset = (canvasSize - size) / 2;
    context.drawImage(image, inset, inset, size, size);
    if (palette && palette !== 'plain') {
      context.strokeStyle = palette === 'dark' ? 'rgba(242,242,247,0.48)' : 'rgba(52,52,60,0.40)';
      context.lineWidth = scale;
      context.beginPath();
      // Palette cell centers sit 10 pt from their leading edge; keep the whole 20 pt outline inside.
      const outlinePathSize = (DIRECTORY_MENU_TYPE_OUTLINE_SIZE - 1) * scale;
      const outlineInset = (canvasSize - outlinePathSize) / 2;
      context.roundRect(outlineInset, outlineInset, outlinePathSize, outlinePathSize, 5 * scale);
      context.stroke();
    }
    return canvas.toBuffer('image/png').toString('base64');
  });
}

function actionIconSvg(paths: readonly string[], paint?: { fill: string; stroke: string }): string {
  const shapes = paths.map(path => `<path d="${path}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${DIRECTORY_MENU_ICON_SIZE}" height="${DIRECTORY_MENU_ICON_SIZE}" viewBox="${DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}" fill="${paint?.fill ?? 'none'}" stroke="${paint?.stroke ?? 'black'}" stroke-width="${DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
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
      for (const [key, paths] of Object.entries(BROWSER_TOOLBAR_MENU_ICON_PATHS)) {
        for (const mode of ['light', 'dark'] as const) {
          const stroke = mode === 'dark' ? 'white' : 'black';
          bitmaps[`browser:${key}:${mode}`] = representations(actionIconSvg(paths, { fill: 'none', stroke }), DIRECTORY_MENU_ICON_SIZE);
        }
      }
      for (const [key, paths] of Object.entries(DIRECTORY_MENU_ACTION_PATHS)) {
        const paint = DIRECTORY_MENU_ACTION_PAINT[key as DirectoryMenuActionIcon];
        bitmaps[`action:${key}`] = representations(actionIconSvg(paths, paint), DIRECTORY_MENU_ICON_SIZE);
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
          for (const mode of ['plain', 'light', 'dark'] as const) {
            bitmaps[`folder-palette:${theme}:${icon}:${mode}`] = representations(svg, DIRECTORY_MENU_ICON_SIZE, mode);
          }
          if (icon !== 'DEF') {
            const stroke = getDirectoryArchiveIconColor(icon, theme);
            bitmaps[`action:archive-mode:${stroke}`] ??= representations(
              actionIconSvg(DIRECTORY_MENU_ACTION_PATHS['archive-mode'], { fill: 'none', stroke }), DIRECTORY_MENU_ICON_SIZE,
            );
          }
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
