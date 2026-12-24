import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractDominantSpectrumColor,
  loadCoverSpectrumColors,
  resolveDefaultSpectrumColors,
  resolveSpectrumColorsFromPixels,
} from './audio-spectrum-cover-color';

function pixels(colors: Array<[number, number, number, number?]>): Uint8ClampedArray {
  return Uint8ClampedArray.from(colors.flatMap(([red, green, blue, alpha = 255]) => [
    red,
    green,
    blue,
    alpha,
  ]));
}

function rgbFromHex(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function hueFromHex(hex: string): number {
  const [red, green, blue] = rgbFromHex(hex).map(value => value / 255);
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  if (delta === 0) return 0;
  if (maximum === red) return (60 * (((green - blue) / delta) % 6) + 360) % 360;
  if (maximum === green) return 60 * (((blue - red) / delta) + 2);
  return 60 * (((red - green) / delta) + 4);
}

function lightnessFromHex(hex: string): number {
  const channels = rgbFromHex(hex).map(value => value / 255);
  return (Math.max(...channels) + Math.min(...channels)) / 2;
}

function contrastAgainst(hex: string, background: [number, number, number]): number {
  const luminance = (rgb: [number, number, number]) => {
    const [red, green, blue] = rgb.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
    });
    return red * 0.2126 + green * 0.7152 + blue * 0.0722;
  };
  const foregroundLuminance = luminance(rgbFromHex(hex));
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

function stubCoverDecode(fetchBinary: ReturnType<typeof vi.fn>) {
  const nativeAtob = globalThis.atob.bind(globalThis);
  vi.stubGlobal('window', {
    atob: nativeAtob,
    electronAPI: { fetchBinary },
  });
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ close: vi.fn() }));
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        getImageData: () => ({
          data: pixels([
            [24, 118, 205],
            [28, 124, 213],
            [31, 126, 218],
          ]),
        }),
      }),
      height: 0,
      width: 0,
    }),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('audio spectrum cover colors', () => {
  it('keeps the sidebar meter in a consistent contrast range without muting the cover hue', () => {
    for (const rgb of [[246, 220, 58], [205, 37, 80], [38, 90, 255], [92, 140, 121]] as const) {
      const sample = pixels([[...rgb]]);
      for (const theme of ['light', 'dark']) {
        const { meter, primary } = resolveSpectrumColorsFromPixels(sample, theme)!;
        const contrast = contrastAgainst(meter!, [0, 0, 0]);
        expect(contrast).toBeCloseTo(theme === 'light' ? 4.6 : 10.4, 0);
        const channels = rgbFromHex(meter!);
        expect(Math.max(...channels) - Math.min(...channels)).toBeGreaterThan(48);
        if (rgb[0] === 246) {
          expect(hueFromHex(meter!)).toBeGreaterThan(25);
          expect(hueFromHex(meter!)).toBeLessThan(38);
          expect(hueFromHex(primary)).toBeGreaterThan(48);
        } else {
          expect(Math.abs(hueFromHex(meter!) - hueFromHex(primary))).toBeLessThan(2);
        }
      }
    }
  });

  it('keeps the dominant cover hue while producing a light and dark pair', () => {
    const colors = resolveSpectrumColorsFromPixels(
      pixels([
        [24, 118, 205],
        [28, 124, 213],
        [31, 126, 218],
        [220, 45, 38],
      ]),
      'dark',
    );

    expect(colors).not.toBeNull();
    expect(hueFromHex(colors!.primary)).toBeGreaterThan(205);
    expect(hueFromHex(colors!.primary)).toBeLessThan(212);
    expect(hueFromHex(colors!.mirrored)).toBeCloseTo(hueFromHex(colors!.primary), 0);
    expect(lightnessFromHex(colors!.primary)).toBeGreaterThan(lightnessFromHex(colors!.mirrored));
  });

  it('uses a substantial second hue for ambience without recoloring the mirrored spectrum', () => {
    const blues = Array<[number, number, number]>(40).fill([31, 121, 211]);
    const pinks = Array<[number, number, number]>(12).fill([223, 101, 162]);
    const colors = resolveSpectrumColorsFromPixels(pixels([...blues, ...pinks]), 'dark')!;
    expect(hueFromHex(colors.secondary!)).toBeCloseTo(330, 0);
    expect(hueFromHex(colors.mirrored)).toBeCloseTo(hueFromHex(colors.primary), 0);
    expect(resolveSpectrumColorsFromPixels(pixels([...blues, pinks[0]]), 'light')?.secondary).toBeUndefined();
    expect(resolveSpectrumColorsFromPixels(pixels([...blues, ...blues]), 'dark')?.secondary).toBeUndefined();
  });

  it('ignores transparent, near-black, near-white, and isolated accent pixels', () => {
    const dominant = extractDominantSpectrumColor(pixels([
      [0, 0, 0],
      [255, 255, 255],
      [255, 0, 0, 40],
      [40, 170, 92],
      [42, 174, 96],
      [44, 176, 98],
    ]));

    expect(dominant).not.toBeNull();
    expect(dominant!.hue).toBeGreaterThan(135);
    expect(dominant!.hue).toBeLessThan(150);
  });

  it('aggregates a gradient by hue instead of letting a smaller flat accent win', () => {
    const dominant = extractDominantSpectrumColor(pixels([
      [10, 70, 140],
      [15, 90, 180],
      [20, 110, 220],
      [25, 125, 235],
      [30, 145, 245],
      [40, 160, 250],
      [220, 45, 38],
      [220, 45, 38],
      [220, 45, 38],
    ]));

    expect(dominant).not.toBeNull();
    expect(dominant!.hue).toBeGreaterThan(200);
    expect(dominant!.hue).toBeLessThan(220);
  });

  it('keeps bright hues visible against both theme backgrounds', () => {
    const coverSamples: Array<[number, number, number]> = [
      [242, 210, 24],
      [45, 190, 76],
      [30, 202, 210],
    ];

    for (const theme of ['light', 'dark']) {
      const background: [number, number, number] = theme === 'dark'
        ? [18, 18, 18]
        : [248, 248, 248];
      for (const sample of coverSamples) {
        const colors = resolveSpectrumColorsFromPixels(pixels([[...sample]]), theme);
        expect(colors).not.toBeNull();
        expect(contrastAgainst(colors!.primary, background)).toBeGreaterThanOrEqual(
          theme === 'dark' ? 4 : 3.2,
        );
        expect(contrastAgainst(colors!.mirrored, background)).toBeGreaterThanOrEqual(
          theme === 'dark' ? 2.8 : 4,
        );
      }
    }
  });

  it('returns null for a neutral cover so the visualizer can use its defaults', () => {
    expect(resolveSpectrumColorsFromPixels(
      pixels([
        [18, 18, 18],
        [128, 128, 128],
        [240, 240, 240],
        [80, 82, 81],
      ]),
      'light',
    )).toBeNull();
  });

  it('uses the resolved theme accent with a darker mirrored layer', () => {
    expect(resolveDefaultSpectrumColors('#c3a0f6')).toEqual({
      primary: '#c3a0f6',
      mirrored: 'color-mix(in srgb, #c3a0f6 65%, #000)',
    });
    expect(resolveDefaultSpectrumColors('rgb(60, 150, 100)')).toEqual({
      primary: 'rgb(60, 150, 100)',
      mirrored: 'color-mix(in srgb, rgb(60, 150, 100) 65%, #000)',
    });
  });

  it('does not cache a transient cover request failure', async () => {
    const fetchBinary = vi.fn()
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce({
        base64: globalThis.btoa('image'),
        headers: { 'content-type': 'image/png' },
        receivedBytes: 5,
        status: 200,
        truncated: false,
      });
    stubCoverDecode(fetchBinary);

    expect(await loadCoverSpectrumColors('test://retry-cover', 'dark')).toBeNull();
    expect(await loadCoverSpectrumColors('test://retry-cover', 'dark')).not.toBeNull();
    expect(fetchBinary).toHaveBeenCalledTimes(2);
  });

  it('skips base64 and bitmap decoding after a cover request is cancelled', async () => {
    let resolveFetch: ((response: {
      base64: string;
      headers: Record<string, string>;
      receivedBytes: number;
      status: number;
      truncated: boolean;
    }) => void) | undefined;
    const fetchBinary = vi.fn(() => new Promise((resolve) => {
      resolveFetch = resolve;
    }));
    stubCoverDecode(fetchBinary);
    const controller = new AbortController();
    const request = loadCoverSpectrumColors('test://cancel-cover', 'dark', controller.signal);

    controller.abort();
    resolveFetch?.({
      base64: globalThis.btoa('image'),
      headers: { 'content-type': 'image/png' },
      receivedBytes: 5,
      status: 200,
      truncated: false,
    });

    expect(await request).toBeNull();
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});

describe('cover ambience palette', () => {
  const swatch = (count: number, rgb: [number, number, number]) => Array<typeof rgb>(count).fill(rgb);
  const hueDistance = (hex: string, hue: number) => Math.abs((hueFromHex(hex) - hue + 540) % 360 - 180);
  const red = swatch(100, [230, 30, 30]);

  it('leads with the dominant hue and keeps three distinct cover accents', () => {
    const sample = pixels([
      ...swatch(20, [230, 30, 30]),
      ...swatch(28, [30, 230, 30]),
      ...swatch(12, [230, 230, 30]),
      ...swatch(40, [30, 30, 230]),
    ]);
    const palette = resolveSpectrumColorsFromPixels(sample, 'dark')!.ambience!;
    expect(palette).toHaveLength(4);
    for (const hex of palette) expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(hueDistance(palette[0], 240)).toBeLessThan(3);
    for (const hue of [0, 60, 120]) {
      expect(palette.slice(1).some(hex => hueDistance(hex, hue) < 3)).toBe(true);
    }
  });

  it.each([
    { name: 'a solid color', sample: red },
    { name: 'reds across zero degrees', sample: [...swatch(40, [230, 30, 60]), ...swatch(60, [230, 50, 30])] },
    { name: 'isolated cyan noise', sample: [...red, ...swatch(1, [30, 230, 230])] },
  ])('derives nearby colors for $name without inventing a secondary hue', ({ sample }) => {
    const colors = resolveSpectrumColorsFromPixels(pixels(sample), 'light')!;
    expect(colors.secondary).toBeUndefined();
    const palette = colors.ambience!;
    expect(new Set(palette).size).toBe(4);
    expect(hueDistance(palette[0], 0)).toBeLessThan(3);
    for (const hex of palette.slice(1)) {
      expect(hueDistance(hex, hueFromHex(palette[0]))).toBeLessThanOrEqual(60);
    }
  });

  it('falls back when at most one percent of the cover has usable color', () => {
    for (const count of [0, 1, 2]) {
      const sample = pixels([...swatch(200 - count, [130, 130, 130]), ...red.slice(0, count)]);
      expect(resolveSpectrumColorsFromPixels(sample, 'dark')).toBeNull();
    }
  });

  it('keeps a warm two-colour cover on the short arc through red', () => {
    const warm = pixels([...swatch(64, [255, 128, 0]), ...swatch(36, [185, 0, 74])]);
    for (const mode of ['light', 'dark']) {
      const palette = resolveSpectrumColorsFromPixels(warm, mode)!.ambience!;
      expect(hueDistance(palette[2], 0)).toBeLessThan(6);
    }
  });

  it('adapts lightness for each theme while reusing the decoded cover and its hue', async () => {
    const fetchBinary = vi.fn().mockResolvedValue({ status: 200, base64: globalThis.btoa('image') });
    stubCoverDecode(fetchBinary);
    const dark = await loadCoverSpectrumColors('test://shared-palette', 'dark');
    const light = await loadCoverSpectrumColors('test://shared-palette', 'light');
    const darkSwatch = dark!.ambience![0];
    const lightSwatch = light!.ambience![0];
    expect(hueDistance(lightSwatch, hueFromHex(darkSwatch))).toBeLessThan(2);
    expect(lightnessFromHex(lightSwatch)).toBeGreaterThan(lightnessFromHex(darkSwatch));
    expect(fetchBinary).toHaveBeenCalledOnce();
    expect(createImageBitmap).toHaveBeenCalledOnce();
  });
});
