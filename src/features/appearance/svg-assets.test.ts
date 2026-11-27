import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getMinimalNodeIconSvg } from '@/shared/minimal-node-icons';
import { validateIconSvg } from './svg-assets';

describe('declarative SVG assets', () => {
  it('validates both built-in directory packs', () => {
    for (const dir of ['outline-folders', 'material']) {
      const directory = new URL(`../../assets/icons/${dir}/`, import.meta.url);
      const files = readdirSync(directory).filter(name => dir === 'outline-folders' || /^folder-(base|comic|asmr|video|audio|gallery)(-archive)?(-open)?\.svg$/.test(name));
      expect(files.length).toBeGreaterThanOrEqual(22);
      for (const file of files) expect(validateIconSvg(readFileSync(new URL(file, directory), 'utf8')), file).toBe(true);
    }
  });

  it('validates every minimal node glyph in light and dark mode', () => {
    const folders = ['base', 'comic', 'asmr', 'video', 'audio', 'gallery'];
    const files = ['generic', 'text', 'image', 'audio', 'video', 'pdf'];
    const assets = [
      ...folders.flatMap(kind => [`folder-${kind}`, `folder-${kind}-open`]),
      ...files.map(kind => `file-${kind}`),
    ];

    for (const asset of assets) {
      const light = getMinimalNodeIconSvg(asset, 'light');
      const dark = getMinimalNodeIconSvg(asset, 'dark');
      expect(validateIconSvg(light ?? ''), asset).toBe(true);
      expect(validateIconSvg(dark ?? ''), asset).toBe(true);
      expect(light, asset).not.toBe(dark);
    }

    for (const kind of folders) {
      expect(getMinimalNodeIconSvg(`folder-${kind}-open`, 'light')).not.toBe(getMinimalNodeIconSvg(`folder-${kind}`, 'light'));
    }
    expect(getMinimalNodeIconSvg('file-unknown', 'light')).toBeUndefined();
    expect(getMinimalNodeIconSvg('constructor', 'light')).toBeUndefined();
  });

  it('validates tinted folders and shares the original SVG for files and plain folders', () => {
    const variants = ['colored-outline', 'soft-fill', 'full-fill', 'inner-tint'] as const;
    for (const mode of ['light', 'dark'] as const) {
      for (const kind of ['base', 'comic', 'asmr', 'video', 'audio', 'gallery'] as const) {
        for (const open of [false, true]) {
          const assetName = `folder-${kind}${open ? '-open' : ''}`;
          const original = getMinimalNodeIconSvg(assetName, mode);
          const [coloredOutline, softFill, fullFill, innerTint] = variants.map(style => {
            const svg = getMinimalNodeIconSvg(assetName, mode, style) ?? '';
            const key = `${mode}/${assetName}/${style}`;
            expect(validateIconSvg(svg), key).toBe(true);
            expect(svg, key).not.toBe(getMinimalNodeIconSvg(assetName, mode === 'light' ? 'dark' : 'light', style));
            if (open) {
              expect(svg, key).not.toBe(getMinimalNodeIconSvg(`folder-${kind}`, mode, style));
            }
            return svg;
          });
          if (kind === 'base') {
            expect(new Set([original, coloredOutline, softFill, fullFill, innerTint]).size).toBe(1);
          } else {
            expect(new Set([original, coloredOutline, softFill, fullFill, innerTint]).size).toBe(5);
            expect(coloredOutline).not.toContain('fill-opacity=');
            expect(softFill).toContain('fill-opacity=');
          }
        }
      }
      for (const kind of ['generic', 'text', 'image', 'audio', 'video', 'pdf']) {
        const assetName = `file-${kind}`;
        const original = getMinimalNodeIconSvg(assetName, mode);
        for (const style of variants) {
          expect(getMinimalNodeIconSvg(assetName, mode, style)).toBe(original);
        }
      }
    }
  });

  it.each([
    '<svg><script>alert(1)</script></svg>', '<svg onload="alert(1)"/>', '<svg><image href="https://example.invalid/x"/></svg>',
    '<svg><foreignObject/></svg>', '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///private">]><svg/>',
    '<svg><path fill="url(https://example.invalid/x)"/></svg>', '<svg><path style="fill:red"/></svg>',
    '<svg xmlns="https://example.invalid"/>', '<svg><use href="#x"/></svg>',
  ])('rejects active or external SVG content', source => { expect(validateIconSvg(source)).toBe(false); });
});
