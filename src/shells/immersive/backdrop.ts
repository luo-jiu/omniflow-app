export const BACKDROP_KINDS = ['auto', 'dusk', 'pine', 'tide', 'custom'] as const;
type BackdropKind = typeof BACKDROP_KINDS[number];
type Preset = Exclude<BackdropKind, 'auto' | 'custom'>;
type Mode = 'light' | 'dark';

export type BackdropPreference = Readonly<{
  kind: BackdropKind;
  primary: string;
  secondary: string;
  intensity: number;
}>;

const DEFAULTS: BackdropPreference = Object.freeze({
  kind: 'auto', primary: '#f59559', secondary: '#bd5383', intensity: 68,
});
function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

// Keep the last custom pair even while a preset or the classic shell is active.
export function normalizeBackdrop(input: unknown): BackdropPreference {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return DEFAULTS;
  const { kind, primary, secondary, intensity } = input as Partial<BackdropPreference>;
  return Object.freeze({
    kind: kind && BACKDROP_KINDS.includes(kind) ? kind : DEFAULTS.kind,
    primary: isHex(primary) ? primary : DEFAULTS.primary,
    secondary: isHex(secondary) ? secondary : DEFAULTS.secondary,
    intensity: typeof intensity === 'number' && Number.isInteger(intensity) && intensity >= 0 && intensity <= 100
      ? intensity : DEFAULTS.intensity,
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

function customColors({ primary, secondary, intensity }: BackdropPreference, mode: Mode): BackdropColors {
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
  const second = tintStrength(secondary);
  return {
    base: mix(neutral.base, secondary, second * .12),
    sky: mix(neutral.base, primary, first * .89), violet: mix(neutral.base, secondary, second * .54),
    rose: mix(neutral.base, primary, first * .78), blue: mix(neutral.base, secondary, second),
    panel: mix(neutral.panel, primary, strength * .07), shadow: mix(neutral.shadow, secondary, strength * .12),
  };
}

export function resolveBackdrop(preference: BackdropPreference, colorThemeId: string, mode: Mode): BackdropColors {
  if (preference.kind === 'custom') return customColors(preference, mode);
  if (preference.kind !== 'auto') return presets[preference.kind][mode];
  switch (colorThemeId) {
    case 'omniflow.ocean': return presets.tide[mode];
    case 'omniflow.violet': return presets.dusk[mode];
    default: return presets.pine[mode];
  }
}
