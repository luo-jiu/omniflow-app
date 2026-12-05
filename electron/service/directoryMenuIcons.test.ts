import { describe, expect, it, vi } from 'vitest';
import type { AddRepresentationOptions, CreateFromBitmapOptions } from 'electron';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const theme = vi.hoisted(() => ({ shouldUseDarkColors: false }));
vi.mock('electron', () => ({
  nativeTheme: theme,
  nativeImage: {
    createFromBitmap: (buffer: Buffer, options: CreateFromBitmapOptions) => ({ buffer, options, isEmpty: () => false }),
    createEmpty: () => {
      const representations: AddRepresentationOptions[] = [];
      return {
        representations,
        addRepresentation: (representation: AddRepresentationOptions) => representations.push(representation),
        isEmpty: () => representations.length === 0,
        setTemplateImage: vi.fn(),
      };
    },
  },
}));

import { DIRECTORY_MENU_ACTION_PATHS, type DirectoryMenuActionIcon } from '../../src/shared/directory-menu-action-icons';
import { DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_THEMES, getDirectoryArchiveIconColor } from '../../src/shared/directory-menu';
import { FILE_LABEL_PRESETS } from '../../src/shared/file-label-presets';
import { FILE_LABEL_SWATCH_SIZE, getFileLabelSwatchColors } from '../../src/shared/file-label-swatch';
import {
  getBrowserToolbarMenuIcon, getDirectoryMenuActionIcon, getDirectoryMenuArchiveIcon, getDirectoryMenuIcon, getDirectoryMenuPaletteIcon, getFileLabelMenuIcon,
} from './directoryMenuIcons';

describe('native directory menu icons', () => {
  it('uses contrasting browser menu artwork when the platform cannot tint templates', async () => {
    const platform = process.platform;
    const wasDark = theme.shouldUseDarkColors;
    try {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      for (const icon of ['history', 'settings'] as const) {
        for (const dark of [false, true]) {
          theme.shouldUseDarkColors = dark;
          const image = getBrowserToolbarMenuIcon(icon) as unknown as {
            representations: AddRepresentationOptions[];
            setTemplateImage: ReturnType<typeof vi.fn>;
          };
          expect(image.setTemplateImage).not.toHaveBeenCalled();
          expect(image.representations.map(rep => rep.scaleFactor)).toEqual([1, 2]);
          for (const { buffer, scaleFactor = 1 } of image.representations) {
            const bitmap = await loadImage(buffer!);
            expect([bitmap.width, bitmap.height]).toEqual([16 * scaleFactor, 16 * scaleFactor]);
            const context = createCanvas(bitmap.width, bitmap.height).getContext('2d');
            context.drawImage(bitmap, 0, 0);
            const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
            const opaque = pixels.findIndex((value, index) => index % 4 === 3 && value === 255);
            expect(opaque).toBeGreaterThan(3);
            expect(pixels[opaque - 1]).toBe(dark ? 255 : 0);
            expect(pixels[3]).toBe(0);
          }
        }
      }
    } finally {
      Object.defineProperty(process, 'platform', { value: platform });
      theme.shouldUseDarkColors = wasDark;
    }
  });

  it('rasterizes a custom label into its own color and outline without an opaque background', () => {
    const color = '#D0A0B0';
    const { buffer, options } = getFileLabelMenuIcon({ color }, false) as unknown as {
      buffer: Buffer; options: CreateFromBitmapOptions;
    };
    expect(options).toEqual({ width: 48, height: 48, scaleFactor: 2 });
    const pixel = (x: number, y: number) => [...buffer.subarray((y * options.width + x) * 4, (y * options.width + x) * 4 + 4)];
    expect(pixel(24, 24)).toEqual([0xb0, 0xa0, 0xd0, 255]);
    expect(pixel(24, 13)).toEqual([Math.round(0xb0 * 0.82), Math.round(0xa0 * 0.82), Math.round(0xd0 * 0.82), 255]);
    expect(pixel(0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('keeps palette images in color with a darker outline and adds a check only for selected presets', async () => {
    for (const preset of FILE_LABEL_PRESETS) {
      for (const checked of [false, true]) {
        const image = getFileLabelMenuIcon(preset, checked) as unknown as {
          representations: AddRepresentationOptions[];
          setTemplateImage: ReturnType<typeof vi.fn>;
        };
        expect(getFileLabelMenuIcon(preset, checked)).toBe(image);
        expect(image.setTemplateImage).not.toHaveBeenCalled();
        expect(image.representations.map(({ buffer, scaleFactor }) => [
          scaleFactor, buffer?.readUInt32BE(16), buffer?.readUInt32BE(20),
        ])).toEqual([[1, 24, 24], [2, 48, 48]]);
        for (const { buffer, scaleFactor = 1 } of image.representations) {
          const bitmap = await loadImage(buffer!);
          const context = createCanvas(bitmap.width, bitmap.height).getContext('2d');
          context.drawImage(bitmap, 0, 0);
          const edge = ((24 - FILE_LABEL_SWATCH_SIZE) / 2) * scaleFactor;
          const center = bitmap.width / 2;
          const pixel = (x: number, y: number) => context.getImageData(x, y, 1, 1).data;
          expect(pixel(center, edge - 1)[3]).toBe(0);
          expect(pixel(center, edge)[3]).toBeGreaterThan(0);
          expect(pixel(center, bitmap.height - edge - 1)[3]).toBeGreaterThan(0);
          expect(pixel(center, bitmap.height - edge)[3]).toBe(0);
          const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
          expect(rgba.some((channel, i) => i % 4 === 3 && channel > 0 && channel < 255)).toBe(true);
          if (scaleFactor === 2) {
            const colorAt = (x: number, y: number) => `#${Buffer.from(pixel(x, y)).toString('hex')}`;
            const { fill, outline } = getFileLabelSwatchColors(preset.color);
            expect(colorAt(24, edge + 1)).toBe(`${outline}ff`);
            expect(colorAt(24, 16)).toBe(`${fill.toLowerCase()}ff`);
            expect(colorAt(22, 27)).toBe(checked ? '#ffffffff' : `${fill.toLowerCase()}ff`);
          }
        }
      }
    }
  });

  it('rasterizes folder icons by theme at both backing scales and keeps default folders neutral', () => {
    for (const icon of ['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] as const) {
      const bitmapsByTheme = new Map(DIRECTORY_MENU_ICON_THEMES.map(theme => {
        const images = getDirectoryMenuIcon(icon, theme) as unknown as { representations: AddRepresentationOptions[] };
        expect(images.representations.map(({ buffer, scaleFactor }) => [
          scaleFactor, buffer?.readUInt32BE(16), buffer?.readUInt32BE(20),
        ])).toEqual([[1, 16, 16], [2, 32, 32]]);
        expect(getDirectoryMenuIcon(icon, theme)).toBe(images);
        return [theme, images.representations[1].buffer!.toString('base64')] as const;
      }));
      if (icon === 'DEF') {
        for (const mode of ['light', 'dark'] as const) {
          expect(bitmapsByTheme.get(`minimal-colored-outline-${mode}`)).toBe(bitmapsByTheme.get(`minimal-${mode}`));
          expect(bitmapsByTheme.get(`minimal-soft-fill-${mode}`)).toBe(bitmapsByTheme.get(`minimal-${mode}`));
          expect(bitmapsByTheme.get(`minimal-full-fill-${mode}`)).toBe(bitmapsByTheme.get(`minimal-${mode}`));
          expect(bitmapsByTheme.get(`minimal-inner-tint-${mode}`)).toBe(bitmapsByTheme.get(`minimal-${mode}`));
        }
      }
      expect(new Set(bitmapsByTheme.values()).size).toBe(icon === 'DEF' ? 4 : DIRECTORY_MENU_ICON_THEMES.length);
    }
  });

  it('draws just the rounded selection outline outside the same folder artwork at both scales', async () => {
    type Bitmap = { representations: AddRepresentationOptions[] };
    for (const dark of [true, false]) {
      theme.shouldUseDarkColors = dark;
      const unchecked = getDirectoryMenuPaletteIcon('COMIC', 'outline', false) as unknown as Bitmap;
      const checked = getDirectoryMenuPaletteIcon('COMIC', 'outline', true) as unknown as Bitmap;
      for (const scale of [1, 2]) {
        const size = 22 * scale;
        const [plain, selected] = await Promise.all([unchecked, checked].map(async bitmap => {
          const image = await loadImage(bitmap.representations[scale - 1].buffer!);
          expect([image.width, image.height]).toEqual([size, size]);
          const context = createCanvas(size, size).getContext('2d');
          context.drawImage(image, 0, 0);
          return context;
        }));
        const inner = [4 * scale, 4 * scale, 14 * scale, 14 * scale] as const;
        expect(selected.getImageData(...inner).data).toEqual(plain.getImageData(...inner).data);
        expect(plain.getImageData(size / 2, 0, 1, 1).data[3]).toBe(0);
        expect(selected.getImageData(size / 2, 0, 1, 1).data[3]).toBe(0);
        const stroke = selected.getImageData(size / 2, scale, 1, 1).data;
        expect(stroke[3]).toBeGreaterThan(80);
        expect(stroke[3]).toBeLessThan(160);
        expect(stroke[0] > 200).toBe(dark);
        expect(selected.getImageData(0, 0, 1, 1).data[3]).toBe(0);
      }
    }
  });

  it('rasterizes menu icons at both backing scales and uses system templates for the outline set', () => {
    const glyphs = Object.keys(DIRECTORY_MENU_ACTION_PATHS) as DirectoryMenuActionIcon[];
    for (const glyph of glyphs) {
      const image = getDirectoryMenuActionIcon(glyph) as unknown as {
        representations: AddRepresentationOptions[];
        setTemplateImage: ReturnType<typeof vi.fn>;
      };
      expect(image.representations.map(({ buffer, scaleFactor }) => [
        scaleFactor, buffer?.readUInt32BE(16), buffer?.readUInt32BE(20),
      ])).toEqual([[1, 16, 16], [2, 32, 32]]);
      expect(image.setTemplateImage.mock.calls).toEqual(glyph === 'new-label' ? [] : [[true]]);
      expect(getDirectoryMenuActionIcon(glyph)).toBe(image);
    }
  });

  it('renders a 12-point red dot for the new label command', async () => {
    const red = FILE_LABEL_PRESETS[0];
    const { representations } = getDirectoryMenuActionIcon('new-label') as unknown as {
      representations: AddRepresentationOptions[];
    };
    for (const { buffer, scaleFactor = 1 } of representations) {
      const bitmap = await loadImage(buffer!);
      const context = createCanvas(bitmap.width, bitmap.height).getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const center = 8 * scaleFactor;
      const edge = center - FILE_LABEL_SWATCH_SIZE * scaleFactor / 2;
      const pixel = (y: number) => context.getImageData(center, y, 1, 1).data;
      expect(`#${Buffer.from(pixel(center)).toString('hex')}`).toBe(`${red.color.toLowerCase()}ff`);
      expect(pixel(edge - 1)[3]).toBe(0);
      expect(pixel(edge)[3]).toBeGreaterThan(0);
    }
  });

  it('paints the active archive box with its folder accent at both backing scales', async () => {
    type Bitmap = { representations: AddRepresentationOptions[]; setTemplateImage: ReturnType<typeof vi.fn> };
    const template = getDirectoryMenuActionIcon('archive-mode') as unknown as Bitmap;
    for (const iconTheme of DIRECTORY_MENU_ICON_THEMES) {
      for (const type of DIRECTORY_MENU_FOLDER_ICONS) {
        if (type === 'DEF') continue;
        const { representations, setTemplateImage } = getDirectoryMenuArchiveIcon(type, iconTheme) as unknown as Bitmap;
        expect(setTemplateImage).not.toHaveBeenCalled();
        for (const [index, { buffer, scaleFactor = 1 }] of representations.entries()) {
          const [neutral, active] = await Promise.all([template.representations[index].buffer!, buffer!].map(async source => {
            const bitmap = await loadImage(source);
            expect([bitmap.width, bitmap.height]).toEqual([16 * scaleFactor, 16 * scaleFactor]);
            const context = createCanvas(bitmap.width, bitmap.height).getContext('2d');
            context.drawImage(bitmap, 0, 0);
            return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
          }));
          expect(active.filter((_, offset) => offset % 4 === 3)).toEqual(neutral.filter((_, offset) => offset % 4 === 3));
          const lid = (6 * 16 * scaleFactor + 8) * scaleFactor * 4;
          expect(Buffer.from(active.subarray(lid, lid + 4)).toString('hex')).toBe(`${getDirectoryArchiveIconColor(type, iconTheme).slice(1).toLowerCase()}ff`);
        }
      }
    }
  });

  it('uses distinct glyphs for the relative and qualified copy paths at both menu scales', () => {
    type Bitmap = { representations: AddRepresentationOptions[] };
    const relative = getDirectoryMenuActionIcon('copy-path') as unknown as Bitmap;
    const qualified = getDirectoryMenuActionIcon('copy-library-path') as unknown as Bitmap;
    for (const [index, representation] of relative.representations.entries()) {
      expect(qualified.representations[index].buffer).not.toEqual(representation.buffer);
    }
  });
});
