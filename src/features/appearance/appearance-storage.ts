import { discardWallpaper } from './wallpaper-image';
import { createThemeState, type ThemeSelection, type ThemeState } from './theme-state';
import type { ThemeMode } from '@/contexts/theme.context';
import { DEFAULT_SHELL_ID } from '@/shells/registry';

export const APPEARANCE_STORAGE_PREFIX = 'omniflow:appearance:v1:';
export function defaultSelection(mode: ThemeMode = 'system'): ThemeSelection {
  return { mode, shellId: DEFAULT_SHELL_ID, colorThemeId: 'omniflow.default', iconThemeId: 'omniflow.material' };
}
export function readAppearance(accountScope: string, fallback: ThemeSelection, storage: Pick<Storage, 'getItem'> = localStorage): ThemeSelection {
  try {
    const raw = storage.getItem(APPEARANCE_STORAGE_PREFIX + accountScope);
    if (!raw) return fallback;
    return createThemeState({ ownerEpoch: 'read', accountScope, systemMode: 'light', selection: JSON.parse(raw) }).committed;
  } catch { return fallback; }
}
export function saveAppearance(accountScope: string, selection: ThemeSelection, storage: Pick<Storage, 'setItem'> = localStorage) {
  const validated = createThemeState({ ownerEpoch: 'write', accountScope, systemMode: 'light', selection }).committed;
  storage.setItem(APPEARANCE_STORAGE_PREFIX + accountScope, JSON.stringify(validated));
}

// Only dispose previews that lost ownership, or a saved image after a successful
// replacement. Changing accounts must never discard the previous account's file.
export function releaseReplacedWallpaper(previous: ThemeState, next: ThemeState) {
  const saved = previous.committed.immersiveBackdrop?.imageId;
  const pending = previous.preview?.selection.immersiveBackdrop?.imageId;
  const retained = next.committed.immersiveBackdrop?.imageId;
  const preview = next.preview?.selection.immersiveBackdrop?.imageId;
  if (pending && pending !== saved && pending !== preview && pending !== retained) {
    void discardWallpaper(pending).catch(() => undefined);
  }
  if (saved && previous.accountScope === next.accountScope && saved !== retained && saved !== preview) {
    void discardWallpaper(saved).catch(() => undefined);
  }
}
