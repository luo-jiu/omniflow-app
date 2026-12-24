import { ROUNDED_FILE_WITH_BADGE_PATHS, ROUNDED_FOLDER_WITH_BADGE_PATH, ROUNDED_OUTLINE_PATHS } from './rounded-outline-icons';
import { FILE_LABEL_PRESETS } from './file-label-presets';

export {
  ROUNDED_OUTLINE_ICON_VIEW_BOX as DIRECTORY_MENU_ACTION_ICON_VIEW_BOX,
  ROUNDED_OUTLINE_ICON_STROKE_WIDTH as DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH,
} from './rounded-outline-icons';

// Shared 16 px menu artwork with curved corners and round-cap outlines.
// The frame ends before the lower-right badge, with clear space on both sides.
const uploadBadge = 'M12.15 14.15V10m-2.08 2 1.75-1.75q.33-.33.66 0l1.75 1.75';
const copySheets = ROUNDED_OUTLINE_PATHS['copy-sheets'];
const moveArrow = 'M9.35 11.6h4.8m-2.15-2.15 1.82 1.82q.33.33 0 .66L12 13.75';

export const BROWSER_TOOLBAR_MENU_ICON_PATHS = {
  history: ROUNDED_OUTLINE_PATHS['recent-files'],
  settings: ROUNDED_OUTLINE_PATHS.settings,
} as const;

export const DIRECTORY_MENU_ACTION_PATHS = {
  'new-file': ROUNDED_OUTLINE_PATHS['file-plus'],
  'new-folder': ROUNDED_OUTLINE_PATHS['folder-plus'],
  'new-label': ['M13.375 8a5.375 5.375 0 1 1-10.75 0a5.375 5.375 0 1 1 10.75 0z'],
  'upload-file': [...ROUNDED_FILE_WITH_BADGE_PATHS, uploadBadge],
  'upload-folder': [ROUNDED_FOLDER_WITH_BADGE_PATH, uploadBadge],
  rename: ROUNDED_OUTLINE_PATHS.pencil,
  lock: ROUNDED_OUTLINE_PATHS.lock,
  unlock: ROUNDED_OUTLINE_PATHS.unlock,
  props: ROUNDED_OUTLINE_PATHS.info,
  'copy-path': ROUNDED_OUTLINE_PATHS.link,
  'copy-library-path': [
    'M3.4 3.2h2.35q.76 0 1.32.55l.55.54q.56.56 1.34.56h3.14A1.9 1.9 0 0 1 14 6.75v5.2a1.9 1.9 0 0 1-1.9 1.9H3.4a1.9 1.9 0 0 1-1.9-1.9V5.1a1.9 1.9 0 0 1 1.9-1.9Z',
    'M6.65 11.4l2.7-4.05',
  ],
  'copy-to': copySheets,
  'move-to': [ROUNDED_FOLDER_WITH_BADGE_PATH, moveArrow],
  'file-labels': ['M2.8 7.15 7.27 2.7q.5-.5 1.21-.5h4.26q1.08 0 1.08 1.08v4.2q0 .72-.5 1.22l-4.46 4.48q-.78.78-1.56 0L2.8 8.71q-.78-.78 0-1.56Z', 'M10.95 5.06h.01'],
  download: ROUNDED_OUTLINE_PATHS.download,
  open: ['M6.75 3H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2V9.25', 'M9 2.25h3.75a1 1 0 0 1 1 1V7m-.3-4.4L7 9'],
  'locate-in-tree': ['M1.75 7V5.25a2 2 0 0 1 2-2h2.4q.7 0 1.2.5l.65.65q.5.5 1.2.5H12a2 2 0 0 1 2 2v.35M1.75 7v4.6a2 2 0 0 0 2 2h4', 'M14.35 11.45a2.15 2.15 0 1 1-4.3 0 2.15 2.15 0 0 1 4.3 0ZM12.2 11.45h.02'],
  'reset-view': ROUNDED_OUTLINE_PATHS['reset-view'],
  play: ROUNDED_OUTLINE_PATHS.play,
  pause: ROUNDED_OUTLINE_PATHS.pause,
  settings: ROUNDED_OUTLINE_PATHS.settings,
  'rotate-right': ROUNDED_OUTLINE_PATHS['rotate-right'],
  'rotate-left': ROUNDED_OUTLINE_PATHS['rotate-left'],
  crop: ROUNDED_OUTLINE_PATHS.crop,
  link: ROUNDED_OUTLINE_PATHS.link,
  'open-in-browser': [
    'M6.75 3H3.9A1.9 1.9 0 0 0 2 4.9v6.95a1.9 1.9 0 0 0 1.9 1.9h7.95a1.9 1.9 0 0 0 1.9-1.9V9.25',
    'M9.5 2.25h3.55q.7 0 .7.7V6.5m-.25-4L8 8M2 6h3.5',
  ],
  'open-media-tool': ROUNDED_OUTLINE_PATHS['open-media-tool'],
  refresh: ROUNDED_OUTLINE_PATHS['rotate-right'],
  'split-tab': ROUNDED_OUTLINE_PATHS['split-tab'],
  'unsplit-tab': ROUNDED_OUTLINE_PATHS['unsplit-tab'],
  'swap-split': ROUNDED_OUTLINE_PATHS['swap-split'],
  'close-tab': ROUNDED_OUTLINE_PATHS.close,
  'close-other-tabs': ROUNDED_OUTLINE_PATHS['close-other-tabs'],
  'close-all-tabs': ROUNDED_OUTLINE_PATHS['close-all-tabs'],
  'release-workspace': ROUNDED_OUTLINE_PATHS.close,
  'migrate-storage': [
    'M3.25 2.05h9.1a1.5 1.5 0 0 1 1.5 1.5v1.45a1.5 1.5 0 0 1-1.5 1.5h-9.1A1.5 1.5 0 0 1 1.75 5V3.55a1.5 1.5 0 0 1 1.5-1.5z',
    'M7.25 8.2h-4a1.5 1.5 0 0 0-1.5 1.5v1.45a1.5 1.5 0 0 0 1.5 1.5h4M4.2 4.28h.01m-.01 6.15h.01',
    moveArrow,
  ],
  delete: ROUNDED_OUTLINE_PATHS.trash,
  'built-in-type': [
    'M3.45 2h2.1A1.45 1.45 0 0 1 7 3.45v2.1A1.45 1.45 0 0 1 5.55 7h-2.1A1.45 1.45 0 0 1 2 5.55v-2.1A1.45 1.45 0 0 1 3.45 2z',
    'M10.45 2h2.1A1.45 1.45 0 0 1 14 3.45v2.1A1.45 1.45 0 0 1 12.55 7h-2.1A1.45 1.45 0 0 1 9 5.55v-2.1A1.45 1.45 0 0 1 10.45 2z',
    'M3.45 9h2.1A1.45 1.45 0 0 1 7 10.45v2.1A1.45 1.45 0 0 1 5.55 14h-2.1A1.45 1.45 0 0 1 2 12.55v-2.1A1.45 1.45 0 0 1 3.45 9z',
    'M10.45 9h2.1A1.45 1.45 0 0 1 14 10.45v2.1A1.45 1.45 0 0 1 12.55 14h-2.1A1.45 1.45 0 0 1 9 12.55v-2.1A1.45 1.45 0 0 1 10.45 9z',
  ],
  'archive-mode': ROUNDED_OUTLINE_PATHS.archive,
  'plugin-commands': ['M5.75 1.75v3.5m4.5-3.5v3.5M4.55 5.25h6.9q.8 0 .8.8v.7a4.25 4.25 0 0 1-8.5 0v-.7q0-.8.8-.8zM8 11v3.25'],
  'batch-set-built-in-type': [...copySheets, 'M7 5h4m-4 3h4'],
  'open-raw-folder': [
    'M1.75 6V5.3a1.8 1.8 0 0 1 1.8-1.8h2q.72 0 1.25.5l.72.7q.53.55 1.25.55h2.75a1.73 1.73 0 0 1 1.73 1.73',
    'M1.75 6v5.75A1.75 1.75 0 0 0 3.5 13.5h7.85a1.85 1.85 0 0 0 1.73-1.19l1.24-3.26a1.5 1.5 0 0 0-1.4-2.05H5.6a1.8 1.8 0 0 0-1.64 1.06L2 12.55',
  ],
  'sort': ['M1.75 4h5.5m-5.5 4h4.5m-4.5 4h3.5', 'M11.25 3v9.7m-2.5-2.2 2.17 2.17q.33.33.66 0l2.17-2.17'],
  'show-hidden': ROUNDED_OUTLINE_PATHS.eye,
  'hide-hidden': ROUNDED_OUTLINE_PATHS['eye-off'],
} as const;

export type DirectoryMenuActionIcon = keyof typeof DIRECTORY_MENU_ACTION_PATHS;

const [redLabel] = FILE_LABEL_PRESETS;
export const DIRECTORY_MENU_ACTION_PAINT: Partial<Record<DirectoryMenuActionIcon, { fill: string; stroke: string }>> = {
  'new-label': { fill: redLabel.color, stroke: redLabel.outline },
};
