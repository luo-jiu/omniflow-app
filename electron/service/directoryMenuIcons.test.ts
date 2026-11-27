import { describe, expect, it, vi } from 'vitest';
import type { AddRepresentationOptions } from 'electron';

vi.mock('electron', () => ({
  nativeImage: {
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
import { DIRECTORY_MENU_ICON_THEMES } from '../../src/shared/directory-menu';
import { getDirectoryMenuActionIcon, getDirectoryMenuIcon } from './directoryMenuIcons';

describe('native directory menu icons', () => {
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

  it('rasterizes the complete outline set at both backing scales as cached system templates', () => {
    const glyphs = Object.keys(DIRECTORY_MENU_ACTION_PATHS) as DirectoryMenuActionIcon[];
    for (const glyph of glyphs) {
      const image = getDirectoryMenuActionIcon(glyph) as unknown as {
        representations: AddRepresentationOptions[];
        setTemplateImage: ReturnType<typeof vi.fn>;
      };
      expect(image.representations.map(({ buffer, scaleFactor }) => [
        scaleFactor, buffer?.readUInt32BE(16), buffer?.readUInt32BE(20),
      ])).toEqual([[1, 16, 16], [2, 32, 32]]);
      expect(image.setTemplateImage.mock.calls).toEqual([[true]]);
      expect(getDirectoryMenuActionIcon(glyph)).toBe(image);
    }
  });
});
