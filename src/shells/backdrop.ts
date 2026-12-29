import type { ShellId } from './registry';

export const BACKDROP_KINDS = ['auto', 'theme', 'dusk', 'pine', 'tide', 'solid', 'custom', 'image'] as const;
type BackdropKind = typeof BACKDROP_KINDS[number];
type Preset = 'dusk' | 'pine' | 'tide';
type Mode = 'light' | 'dark';

export type BackdropPreference = Readonly<{
  kind: BackdropKind;
  primary: string;
  secondary: string;
  intensity: number;
  imageId: string;
  imageIntensity: number;
  blur: number;
  classicTransparency: number;
  immersiveTransparency: number;
  followCover: boolean;
}>;

const DEFAULTS: BackdropPreference = Object.freeze({
  kind: 'auto', primary: '#f59559', secondary: '#bd5383', intensity: 68,
  imageId: '', imageIntensity: 67, blur: 1,
  classicTransparency: -1, immersiveTransparency: -1, followCover: true,
});
function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

function setting(value: unknown, maximum: number, fallback: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum ? value : fallback;
}

// An unset slider preserves the shell's original light and dark materials.
export function panelTransparency(preference: BackdropPreference, shell: ShellId | undefined, mode: Mode) {
  const classic = shell === 'omniflow.classic';
  const amount = classic ? preference.classicTransparency : preference.immersiveTransparency;
  if (amount >= 0) return amount;
  if (classic) return mode === 'light' ? 16 : 28;
  return mode === 'light' ? 49 : 62;
}

// Preserve prior customizations across presets and shell switches. Only an
// opaque local key is valid here. Paths, URLs and CSS never come from storage.
export function normalizeBackdrop(input: unknown): BackdropPreference {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return DEFAULTS;
  const { kind, primary, secondary, intensity, imageId, imageIntensity, blur, classicTransparency,
    immersiveTransparency, followCover } = input as Partial<BackdropPreference>;
  return Object.freeze({
    kind: kind && BACKDROP_KINDS.includes(kind) ? kind : DEFAULTS.kind,
    primary: isHex(primary) ? primary : DEFAULTS.primary,
    secondary: isHex(secondary) ? secondary : DEFAULTS.secondary,
    intensity: setting(intensity, 100, DEFAULTS.intensity),
    imageId: typeof imageId === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(imageId) ? imageId : '',
    imageIntensity: setting(imageIntensity, 100, DEFAULTS.imageIntensity),
    blur: setting(blur, 28, DEFAULTS.blur),
    classicTransparency: setting(classicTransparency, 80, DEFAULTS.classicTransparency),
    immersiveTransparency: setting(immersiveTransparency, 80, DEFAULTS.immersiveTransparency),
    followCover: typeof followCover === 'boolean' ? followCover : DEFAULTS.followCover,
  });
}

const VARIABLES = {
  base: '--shell-base', sky: '--shell-sky', violet: '--shell-violet', rose: '--shell-rose',
  blue: '--shell-blue', panel: '--shell-panel-color', shadow: '--shell-shadow-color',
} as const;
type Channel = keyof typeof VARIABLES;
const channels = Object.keys(VARIABLES) as Channel[];
export type BackdropColors = Readonly<Record<Channel, string>>;

export function isBackdropColors(input: unknown): input is BackdropColors {
  return !!input && typeof input === 'object' && !Array.isArray(input)
    && Object.keys(input).length === channels.length
    && channels.every(key => Object.prototype.hasOwnProperty.call(input, key) && isHex((input as Record<string, unknown>)[key]));
}

export function backdropVariables(colors: BackdropColors): Record<string, string> {
  return Object.fromEntries(channels.map(key => [VARIABLES[key], colors[key]]));
}

// A slight difference between the surface and the floating panel keeps the
// sidebar and its selected rows distinct even on a plain white background.
export const defaultBackdrop = {
  light: { base: '#ffffff', panel: '#e0e0e0', shadow: '#303030' },
  dark: { base: '#191919', panel: '#333333', shadow: '#000000' },
} as const;

// Keep dark centres close to neutral. Tune the edge colours here so custom
// backgrounds retain the full intensity range of the shared gradient.
const presets: Record<Preset, Record<Mode, BackdropColors>> = {
  dusk: {
    light: { base: '#f1f3f8', sky: '#c2d4fc', violet: '#e2d8ff', rose: '#ffd2cd', blue: '#a4d3ee', panel: '#fffeff', shadow: '#1a426a' },
    dark: { base: '#191a1e', sky: '#2b3240', violet: '#2d2938', rose: '#3b2b34', blue: '#213043', panel: '#101216', shadow: '#020713' },
  },
  pine: {
    light: { base: '#eff6ed', sky: '#a7decb', violet: '#e1ebba', rose: '#f4dda9', blue: '#9dd5c2', panel: '#fcfff9', shadow: '#244939' },
    dark: { base: '#181c1b', sky: '#263b33', violet: '#303629', rose: '#403329', blue: '#203936', panel: '#0f1513', shadow: '#030f09' },
  },
  tide: {
    light: { base: '#e9f3ff', sky: '#a6ccfc', violet: '#bac6fc', rose: '#92e4dc', blue: '#88c9fa', panel: '#f7fcff', shadow: '#123e72' },
    dark: { base: '#171b20', sky: '#22364a', violet: '#2c2e41', rose: '#203935', blue: '#20364f', panel: '#0e1319', shadow: '#020817' },
  },
};

function rgb(hex: string) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}

function mix(base: string, tint: string, weight: number) {
  const target = rgb(tint);
  return '#' + rgb(base).map((value, i) =>
    Math.round(value + (target[i] - value) * weight).toString(16).padStart(2, '0')).join('');
}

function luma(hex: string) {
  const [r, g, b] = rgb(hex);
  return .2126 * r + .7152 * g + .0722 * b;
}

function customColors({ primary, secondary, intensity, kind }: BackdropPreference, mode: Mode): BackdropColors {
  const neutral = presets.dusk[mode];
  const strength = intensity / 100;
  // Limit the brightness of the sRGB mix, not individual channels. Saturated
  // blues and reds can stay vivid without washing out the foreground text.
  const start = luma(neutral.base);
  const tintStrength = (tint: string) => {
    const limit = mode === 'dark' ? 86 : 190;
    const end = luma(tint);
    const capped = mode === 'dark' ? end > limit : end < limit;
    return strength * (capped ? Math.min(.63, (limit - start) / (end - start)) : .63);
  };
  const first = tintStrength(primary);
  if (kind === 'solid') {
    const fill = mix(neutral.base, primary, first);
    return { ...neutral, base: fill, sky: fill, violet: fill, rose: fill, blue: fill };
  }
  const second = tintStrength(secondary);
  return {
    base: mix(neutral.base, secondary, second * .12),
    sky: mix(neutral.base, primary, first * .89), violet: mix(neutral.base, secondary, second * .54),
    rose: mix(neutral.base, primary, first * .78), blue: mix(neutral.base, secondary, second),
    panel: mix(neutral.panel, primary, strength * .07), shadow: mix(neutral.shadow, secondary, strength * .12),
  };
}

export function resolveBackdrop(preference: BackdropPreference, colorThemeId: string, mode: Mode): BackdropColors {
  if (preference.kind === 'auto') {
    const { base, panel, shadow } = defaultBackdrop[mode];
    return { base, panel, shadow, sky: base, violet: base, rose: base, blue: base };
  }
  if (preference.kind === 'custom' || preference.kind === 'solid') return customColors(preference, mode);
  if (preference.kind !== 'theme' && preference.kind !== 'image') return presets[preference.kind][mode];
  switch (colorThemeId) {
    case 'omniflow.ocean': return presets.tide[mode];
    case 'omniflow.violet': return presets.dusk[mode];
    default: return presets.pine[mode];
  }
}
