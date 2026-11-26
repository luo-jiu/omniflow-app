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
      };
    },
  },
}));

import { getDirectoryMenuIcon } from './directoryMenuIcons';

describe('native directory menu icons', () => {
  it('uses square 1x and 2x images of each existing directory icon in both icon themes', () => {
    for (const icon of ['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] as const) {
      const material = getDirectoryMenuIcon(icon, 'material') as unknown as { representations: AddRepresentationOptions[] };
      const outline = getDirectoryMenuIcon(icon, 'outline') as unknown as typeof material;
      for (const images of [material, outline]) {
        expect(images.representations.map(({ buffer, scaleFactor }) => [
          scaleFactor, buffer?.readUInt32BE(16), buffer?.readUInt32BE(20),
        ])).toEqual([[1, 13, 13], [2, 26, 26]]);
      }
      expect(material.representations[1].buffer?.equals(outline.representations[1].buffer!)).toBe(false);
    }
  });
});
