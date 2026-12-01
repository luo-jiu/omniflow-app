import {
  ROUNDED_OUTLINE_ICON_SIZE,
  ROUNDED_OUTLINE_ICON_STROKE_WIDTH,
  ROUNDED_OUTLINE_ICON_VIEW_BOX,
} from './rounded-outline-icons';

export const MINIMAL_ICON_THEME_ID = 'omniflow.minimal';
export const MINIMAL_FOLDER_THEME_IDS = {
  original: MINIMAL_ICON_THEME_ID,
  'colored-outline': 'omniflow.minimal-colored-outline',
  'soft-fill': 'omniflow.minimal-soft-fill',
  'full-fill': 'omniflow.minimal-full-fill',
  'inner-tint': 'omniflow.minimal-inner-tint',
} as const;

type IconMode = 'light' | 'dark';
export type MinimalFolderStyle = keyof typeof MINIMAL_FOLDER_THEME_IDS;

const folderBadges = ['comic', 'asmr', 'video', 'audio', 'gallery'] as const;
const folderStylesByThemeId = new Map<string, MinimalFolderStyle>([
  [MINIMAL_FOLDER_THEME_IDS.original, 'original'],
  [MINIMAL_FOLDER_THEME_IDS['colored-outline'], 'colored-outline'],
  [MINIMAL_FOLDER_THEME_IDS['soft-fill'], 'soft-fill'],
  [MINIMAL_FOLDER_THEME_IDS['full-fill'], 'full-fill'],
  [MINIMAL_FOLDER_THEME_IDS['inner-tint'], 'inner-tint'],
]);

export function resolveMinimalFolderStyle(themeId: string): MinimalFolderStyle | undefined {
  return folderStylesByThemeId.get(themeId);
}

const folderClosed = 'M3.35 3.1h2.4q.73 0 1.25.52l.64.64q.5.5 1.22.5h3.75a1.8 1.8 0 0 1 1.8 1.8v5.44a1.8 1.8 0 0 1-1.8 1.8H3.35A1.8 1.8 0 0 1 1.55 12V4.9a1.8 1.8 0 0 1 1.8-1.8Z';
const folderOpen = 'M1.55 11.85V4.9a1.8 1.8 0 0 1 1.8-1.8h2.4q.73 0 1.25.52l.64.64q.5.5 1.22.5h3.02a1.8 1.8 0 0 1 1.8 1.8v.69'
  + 'M1.55 11.85l1.66-3.55a1.8 1.8 0 0 1 1.63-1.05h8.93a1 1 0 0 1 .96 1.28l-1.16 3.96a1.82 1.82 0 0 1-1.74 1.31H3.38a1.83 1.83 0 0 1-1.83-1.95Z';
const folderClosedWithBadge = 'M6.35 13.8h-3A1.8 1.8 0 0 1 1.55 12V4.9a1.8 1.8 0 0 1 1.8-1.8h2.4q.73 0 1.25.52l.64.64q.5.5 1.22.5h2.86a1.8 1.8 0 0 1 1.8 1.8v.38';
const folderOpenBackWithBadge = 'M1.55 11.9v-7a1.8 1.8 0 0 1 1.8-1.8h2.4q.73 0 1.25.52l.64.64q.5.5 1.22.5h2.6a1.8 1.8 0 0 1 1.8 1.8v.65';
const folderOpenFrontWithBadge = 'M6.35 13.8H3.38a1.83 1.83 0 0 1-1.83-1.9l1.67-3.64a1.8 1.8 0 0 1 1.64-1.05h8.4';
const folderOpenWithBadge = folderOpenBackWithBadge + folderOpenFrontWithBadge;

// Close the fill inside the folder, leaving the bottom-right badge clear.
const folderBadgeFillNotch = 'H7.25q-.9 0-.9.9V13.8Z';

// Reconstruct the silhouette under the broken stroke for the continuous fill.
const folderClosedSilhouette = folderClosedWithBadge + 'V12a1.8 1.8 0 0 1-1.8 1.8H6.35Z';
const folderOpenSilhouette = folderOpenBackWithBadge
  + 'a1 1 0 0 1 .96 1.28l-1.16 4a1.82 1.82 0 0 1-1.74 1.31H3.38a1.83 1.83 0 0 1-1.83-1.9Z';

// Trace back along the inside of each edge so the tint stays inside the outline.
// The band rounds off at the bottom break and tapers under the badge-facing flap.
const folderClosedInnerBand = folderClosedWithBadge
  + 'q0 .78-.77.78t-.78-.78v-.38a.25.25 0 0 0-.25-.25H8.86q-1.37 0-2.31-.94l-.66-.66a.2.2 0 0 0-.14-.06h-2.4a.25.25 0 0 0-.25.25V12a.25.25 0 0 0 .25.25h3q.78 0 .78.78t-.78.77Z';
const folderOpenBackInnerBand = folderOpenBackWithBadge
  + 'h-1.55v-.65a.25.25 0 0 0-.25-.25H8.86q-1.37 0-2.31-.94l-.66-.66a.2.2 0 0 0-.14-.06h-2.4a.25.25 0 0 0-.25.25V8.62Z';
const folderOpenFrontInnerBand = folderOpenFrontWithBadge
  + 'C12.55 7.25 11.5 8.47 9 8.47H4.86a.55.55 0 0 0-.5.32l-1.5 3.28a.26.26 0 0 0 .24.38H6.35q.67 0 .67.68t-.67.67Z';

const fileFold = 'M8.95 2.15v2.3A1.6 1.6 0 0 0 10.55 6.05h2.17';
const fileGeneric = [
  'M4.25 1.8H8.3q.68 0 1.16.48l3.01 3.01q.48.48.48 1.16v5.95a1.8 1.8 0 0 1-1.8 1.8H4.25a1.7 1.7 0 0 1-1.7-1.7v-9a1.7 1.7 0 0 1 1.7-1.7Z',
  fileFold,
];
const fileWithBadge = [
  'M6.55 14.2H4.25a1.7 1.7 0 0 1-1.7-1.7v-9a1.7 1.7 0 0 1 1.7-1.7H8.3q.68 0 1.16.48l3.01 3.01q.48.48.48 1.16v.5',
  fileFold,
];
const fileWithPdfBadge = [
  'M4.25 14.2a1.7 1.7 0 0 1-1.7-1.7v-9a1.7 1.7 0 0 1 1.7-1.7H8.3q.68 0 1.16.48l3.01 3.01q.48.48.48 1.16v.5',
  fileFold,
];

const badgePaths = {
  comic: ['M11.5 10q-.8-.8-2.05-.8h-1a.4.4 0 0 0-.4.4v3.9q0 .4.4.4h1q1.25 0 2.05.75.8-.75 2.05-.75h1q.4 0 .4-.4V9.6a.4.4 0 0 0-.4-.4h-1q-1.25 0-2.05.8v4.65'],
  asmr: ['M8.55 11.2v1.4m2-2.35v3.3m2-4.55v5.8m2-4.7v3.6'],
  video: ['M9.15 9.74q0-.56.49-.28l4.63 2.65q.49.28 0 .56l-4.63 2.04q-.49.23-.49-.31Z'],
  audio: [
    'M11.05 13.5V9.3q0-.3.29-.22l2.72.73q.46.12.46.6v.77',
    'M11.05 13.5c0 .72-.7 1.24-1.48 1.24-.61 0-1.09-.31-1.09-.8 0-.69.7-1.21 1.48-1.21.61 0 1.09.29 1.09.77Z',
  ],
  gallery: [
    'M9.25 9.25h4.7q.7 0 .7.7v3.95q0 .7-.7.7h-4.7q-.7 0-.7-.7V9.95q0-.7.7-.7Z',
    'M8.85 13.72l1.88-1.99q.24-.24.47 0l1.15 1.22.74-.75q.24-.25.48 0l.83.89M12.82 10.75h.01',
  ],
  text: ['M8.7 9.15h5.95M8.7 11.65h5.95M8.7 14.15h3.95'],
  image: [
    'M9.85 8.95h3.75a1.05 1.05 0 0 1 1.05 1.05v3.25a1.05 1.05 0 0 1-1.05 1.05H9.85a1.05 1.05 0 0 1-1.05-1.05V10a1.05 1.05 0 0 1 1.05-1.05Z',
    'M8.9 13.1l2.04-2.05q.31-.31.62 0l2.93 2.61',
  ],
  pdf: [
    'M5.85 14.35V10.25h1.24a1.02 1.02 0 1 1 0 2.04H5.85',
    'M9.55 10.25h.72q1.25 0 1.25 2.05t-1.25 2.05h-.72Z',
    'M15 10.25h-1.95v4.1m0-2.05h1.43',
  ],
} as const;

type Badge = keyof typeof badgePaths;
type Palette = { outline: string; accents: Record<Badge, string> };

const light: Palette = {
  outline: '#35383a',
  accents: {
    comic: '#008073', asmr: '#b44f7e', video: '#2665a8', audio: '#ad4b36',
    gallery: '#6750aa', text: '#4c6598', image: '#008073', pdf: '#a9414a',
  },
};
const dark: Palette = {
  outline: '#dedddb',
  accents: {
    comic: '#6ccfc2', asmr: '#f19ac0', video: '#87baff', audio: '#f69c85',
    gallery: '#b7a7fb', text: '#adc3fa', image: '#6ccfc2', pdf: '#f7989f',
  },
};

export function getMinimalFolderAccent(kind: typeof folderBadges[number], mode: IconMode): string {
  return (mode === 'dark' ? dark : light).accents[kind];
}

function renderPaths(paths: readonly string[]): string {
  return paths.map(path => `<path d="${path}"/>`).join('');
}

function iconSvg(palette: Palette, outline: readonly string[], badge?: Badge, stroke = palette.outline, fill = ''): string {
  // The PDF initials need a slightly narrower stroke to leave clear counters at tree size.
  const badgeStroke = badge === 'pdf' ? 1.05 : ROUNDED_OUTLINE_ICON_STROKE_WIDTH;
  const accents = badge
    ? `<g stroke="${palette.accents[badge]}" stroke-width="${badgeStroke}">${renderPaths(badgePaths[badge])}</g>`
    : '';
  const size = ROUNDED_OUTLINE_ICON_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${ROUNDED_OUTLINE_ICON_VIEW_BOX}" fill="none" stroke="${stroke}" stroke-width="${ROUNDED_OUTLINE_ICON_STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${fill}${renderPaths(outline)}${accents}</svg>`;
}

function createIconCatalog(palette: Palette): ReadonlyMap<string, string> {
  const icons = new Map([
    ['folder-base', iconSvg(palette, [folderClosed])],
    ['folder-base-open', iconSvg(palette, [folderOpen])],
    ['file-generic', iconSvg(palette, fileGeneric)],
    ['file-pdf', iconSvg(palette, fileWithPdfBadge, 'pdf')],
  ]);

  for (const badge of folderBadges) {
    icons.set(`folder-${badge}`, iconSvg(palette, [folderClosedWithBadge], badge));
    icons.set(`folder-${badge}-open`, iconSvg(palette, [folderOpenWithBadge], badge));
  }
  for (const badge of ['text', 'image', 'audio', 'video'] as const) {
    icons.set(`file-${badge}`, iconSvg(palette, fileWithBadge, badge));
  }
  return icons;
}

function folderFill(path: string, color: string, opacity: number): string {
  return `<path d="${path}" fill="${color}" fill-opacity="${opacity}" stroke="none"/>`;
}

function folderSilhouetteFill(path: string, color: string, opacity: number): string {
  // Ease the fill near the badge so no hard fill edge crosses its strokes.
  const gradient = `<defs><radialGradient id="badge-clearance" gradientUnits="userSpaceOnUse" cx="12.1" cy="12.6" r="5.25"><stop offset=".24" stop-color="${color}" stop-opacity=".07"/><stop offset=".54" stop-color="${color}" stop-opacity=".48"/><stop offset="1" stop-color="${color}"/></radialGradient></defs>`;
  return gradient + folderFill(path, 'url(#badge-clearance)', opacity);
}

function createTintedFolderIcons(
  palette: Palette,
  renderFill?: (color: string, open: boolean) => string,
): ReadonlyMap<string, string> {
  const icons = new Map<string, string>();
  for (const badge of folderBadges) {
    const color = palette.accents[badge];
    icons.set(`folder-${badge}`, iconSvg(palette, [folderClosedWithBadge], badge, color, renderFill?.(color, false)));
    icons.set(`folder-${badge}-open`, iconSvg(palette, [folderOpenWithBadge], badge, color, renderFill?.(color, true)));
  }
  return icons;
}

function createModeIconCatalogs(palette: Palette, fillOpacity: number, innerTintOpacity: number) {
  return {
    original: createIconCatalog(palette),
    'colored-outline': createTintedFolderIcons(palette),
    'soft-fill': createTintedFolderIcons(palette, (color, open) =>
      folderFill((open ? folderOpenFrontWithBadge : folderClosedWithBadge) + folderBadgeFillNotch, color, fillOpacity)),
    'full-fill': createTintedFolderIcons(palette, (color, open) =>
      folderSilhouetteFill(open ? folderOpenSilhouette : folderClosedSilhouette, color, fillOpacity)),
    'inner-tint': createTintedFolderIcons(palette, (color, open) =>
      folderFill(open ? folderOpenBackInnerBand + folderOpenFrontInnerBand : folderClosedInnerBand, color, innerTintOpacity)),
  };
}

const iconsByMode = {
  light: createModeIconCatalogs(light, 0.13, 0.26),
  dark: createModeIconCatalogs(dark, 0.17, 0.34),
};

export function getMinimalNodeIconSvg(assetName: string, mode: IconMode, style: MinimalFolderStyle = 'original'): string | undefined {
  const catalogs = iconsByMode[mode];
  return catalogs[style].get(assetName) ?? catalogs.original.get(assetName);
}
