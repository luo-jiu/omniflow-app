import { COLOR_CSS_VARIABLES, validateColorOverrides, type ColorTokens, isThemeRecord } from './color-theme';
import { EFFECT_CSS_VARIABLES, validateThemeEffects, effectsToCss, type ThemeEffects } from './theme-effects';
import type { ResolvedThemeMode, ThemeMode } from '@/contexts/theme.context';
import type { ThemeSnapshot } from './theme-state';
import { toSemiThemeVariables } from './theme-adapters';
import { toAgentSyntaxThemeVariables } from './agent-syntax-theme';
import { backdropVariables, defaultBackdrop, isBackdropColors, normalizeBackdrop, resolveBackdrop, type BackdropColors } from '../../shells/backdrop';
import { DEFAULT_SHELL_ID, resolveShellId, workspaceShell, type ShellId } from '../../shells/registry';

export interface ThemeView {
  schemaVersion: 1;
  ownerEpoch: string;
  revision: number;
  mode: ResolvedThemeMode;
  source: ThemeMode;
  shellId: ShellId;
  immersiveBackdrop?: BackdropColors;
  iconThemeId: string;
  colors: ColorTokens;
  effects: ThemeEffects;
}
export function toThemeView(snapshot: ThemeSnapshot): ThemeView {
  const backdrop = snapshot.requested.immersiveBackdrop ?? normalizeBackdrop(undefined);
  return { schemaVersion: 1, ownerEpoch: snapshot.ownerEpoch, revision: snapshot.revision,
    source: snapshot.requested.mode, mode: snapshot.resolved.mode, iconThemeId: snapshot.requested.iconThemeId,
    immersiveBackdrop: Object.freeze({ ...resolveBackdrop(backdrop, snapshot.resolved.themeId, snapshot.resolved.mode) }),
    shellId: snapshot.requested.shellId ?? DEFAULT_SHELL_ID, colors: snapshot.resolved.colors, effects: snapshot.resolved.effects };
}
export function validateThemeView(value: unknown): ThemeView | null {
  if (!isThemeRecord(value) || value.schemaVersion !== 1 || typeof value.ownerEpoch !== 'string' || !value.ownerEpoch || value.ownerEpoch.length > 128
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 || !['light', 'dark'].includes(String(value.mode))
    || !['light', 'dark', 'system'].includes(String(value.source)) || typeof value.iconThemeId !== 'string' || value.iconThemeId.length > 128) return null;
  // Older v1 snapshots omit the shell. Only registered layouts may cross the window boundary.
  const shellId = resolveShellId(typeof value.shellId === 'string' ? value.shellId : undefined);
  if (value.shellId !== undefined && value.shellId !== shellId) return null;
  if (value.immersiveBackdrop !== undefined && !isBackdropColors(value.immersiveBackdrop)) return null;
  const colors = validateColorOverrides(value.colors);
  const effects = validateThemeEffects(value.effects);
  if (!colors.value || !effects.value || colors.warnings.length || effects.warnings.length
    || Object.keys(colors.value).length !== Object.keys(COLOR_CSS_VARIABLES).length
    || Object.keys(effects.value).length !== Object.keys(EFFECT_CSS_VARIABLES).length) return null;
  return { schemaVersion: 1, ownerEpoch: value.ownerEpoch, revision: Number(value.revision), source: value.source as ThemeMode,
    ...(value.immersiveBackdrop && { immersiveBackdrop: Object.freeze({ ...value.immersiveBackdrop }) }),
    mode: value.mode as ResolvedThemeMode, shellId, iconThemeId: value.iconThemeId, colors: colors.value as ColorTokens, effects: effects.value as ThemeEffects };
}
export function themeViewVariables(view: ThemeView) {
  const workspaceBase = view.mode === 'light' ? view.colors['surface.panel'] : view.colors['surface.app'];
  // A legacy window snapshot used the original dusk gradient, even after another palette was previewed.
  const backdrop = view.immersiveBackdrop ?? resolveBackdrop(normalizeBackdrop({ kind: 'dusk' }), 'omniflow.violet', view.mode);
  const variables: Record<string, string> = { ...effectsToCss(view.effects), ...toSemiThemeVariables({ colors: view.colors }),
    ...backdropVariables(backdrop),
    '--shell-default-base': defaultBackdrop[view.mode].base,
    '--shell-toolbar-inset': `${workspaceShell(view.shellId).toolbarInset}px`,
    ...toAgentSyntaxThemeVariables(view.mode),
    '--app-workspace-base': workspaceBase,
    '--app-workspace-tint': view.mode === 'light' ? workspaceBase : '#000000',
    '--app-workspace-composer': view.colors[view.mode === 'light' ? 'surface.elevated' : 'surface.muted'],
  };
  for (const key of Object.keys(COLOR_CSS_VARIABLES) as Array<keyof ColorTokens>) variables[COLOR_CSS_VARIABLES[key]] = view.colors[key];
  return variables;
}
