import React, { useContext } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { AppearanceControlContext, AppearanceViewContext, type AppearanceControls } from './appearance.context';
import { ThemeContext } from '@/contexts/theme.context';
import { APPEARANCE_STORAGE_PREFIX, defaultSelection } from './appearance-storage';
import { BUILT_IN_COLOR_THEMES, findBuiltInColorTheme } from './built-in-themes';
import { resolveAppearanceTheme } from './appearance-theme';
import { getMinimalNodeIconSvg, MINIMAL_ICON_THEME_ID } from '@/shared/minimal-node-icons';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { resolveDirectoryMenuIconTheme } from './node-icon-assets';
import { toPluginThemeSnapshot } from './plugin-theme';
import { validateThemeView } from './theme-view';
import { normalizeBackdrop, resolveBackdrop } from '@/shells/immersive/backdrop';

let renderer: TestRenderer.ReactTestRenderer | undefined;
let controls: AppearanceControls;
let context: NonNullable<React.ContextType<typeof ThemeContext>>;
let view: NonNullable<React.ContextType<typeof AppearanceViewContext>>;
function Probe() { controls = useContext(AppearanceControlContext)!; context = useContext(ThemeContext)!; view = useContext(AppearanceViewContext)!; return null; }
afterEach(() => { act(() => renderer?.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

function setup(children?: React.ReactNode) {
  const values = new Map<string, string>();
  const variables = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { values.set(key, value); }) };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  vi.stubGlobal('document', { body: { setAttribute: vi.fn(), removeAttribute: vi.fn(), style: { setProperty: (key: string, value: string) => variables.set(key, value) } } });
  act(() => { renderer = TestRenderer.create(<ThemeProvider><Probe />{children}</ThemeProvider>); });
  return { values, storage, variables };
}
describe('appearance owner integration', () => {
  it('follows the active palette by default and restores the last saved backdrop after cancellation or an account switch', () => {
    const { values, variables } = setup();
    const key = APPEARANCE_STORAGE_PREFIX + 'user:900001';
    const legacy = JSON.stringify({ ...defaultSelection('dark'), colorThemeId: 'omniflow.ocean' });
    values.set(key, legacy);
    act(() => controls.bindAccount('user:900001', 'light'));
    expect(controls.selection.immersiveBackdrop?.kind).toBe('auto');
    const ocean = resolveBackdrop(normalizeBackdrop(undefined), 'omniflow.ocean', 'dark');
    expect(view.immersiveBackdrop).toEqual(ocean);
    expect(variables.get('--shell-sky')).toBe(ocean.sky);

    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...controls.selection, colorThemeId: 'omniflow.violet' }); });
    expect(view.immersiveBackdrop).not.toEqual(ocean);
    act(() => controls.cancel(token));
    expect(view.immersiveBackdrop).toEqual(ocean);
    expect(values.get(key)).toBe(legacy);

    const custom = normalizeBackdrop({ kind: 'custom', primary: '#47a5db', secondary: '#66baac', intensity: 85 });
    act(() => { token = controls.preview({ ...controls.selection, immersiveBackdrop: custom }); });
    const customColors = resolveBackdrop(custom, 'omniflow.ocean', 'dark');
    expect(view.immersiveBackdrop).toEqual(customColors);
    expect(validateThemeView(view)?.immersiveBackdrop).toEqual(customColors);
    expect(view.immersiveBackdrop).not.toHaveProperty('primary');
    expect(toPluginThemeSnapshot(view, 1)).not.toHaveProperty('immersiveBackdrop');
    act(() => { token = controls.preview({ ...controls.selection, colorThemeId: 'omniflow.default', shellId: 'omniflow.classic' }); });
    expect(view.immersiveBackdrop).toEqual(customColors);
    act(() => { expect(controls.confirm(token)).toBe(true); });
    expect(JSON.parse(values.get(key)!)).toMatchObject({ shellId: 'omniflow.classic', immersiveBackdrop: custom });
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(controls.selection.immersiveBackdrop?.kind).toBe('auto');
    expect(variables.get('--shell-sky')).not.toBe(customColors.sky);
    act(() => controls.bindAccount('user:900001', 'light'));
    act(() => { token = controls.preview({ ...controls.selection, shellId: 'omniflow.immersive' }); });
    expect(controls.selection.immersiveBackdrop).toEqual(custom);
    expect(variables.get('--shell-sky')).toBe(customColors.sky);
    act(() => context.setTheme('light'));
    expect(view.immersiveBackdrop).toEqual(resolveBackdrop(custom, 'omniflow.default', 'light'));
    act(() => controls.cancel(token));
    expect(view.immersiveBackdrop).toEqual(customColors);
  });

  it('projects file-tab preferences from an old appearance through preview, rollback and account changes', () => {
    const { values, storage, variables } = setup();
    const key = APPEARANCE_STORAGE_PREFIX + 'user:900001';
    const legacy = JSON.stringify({ ...defaultSelection('dark'), colorThemeId: 'omniflow.ocean' });
    values.set(key, legacy);
    const tabs = () => [
      variables.get('--app-file-tab-opacity'),
      variables.get('--app-inactive-file-tab-opacity'),
      variables.get('--app-inactive-file-tab-filter'),
    ];
    act(() => controls.bindAccount('user:900001', 'light'));
    expect(controls.selection).toMatchObject({ colorThemeId: 'omniflow.ocean', fileTabTransparency: 15, showInactiveFileTabBackground: true });
    expect(tabs()).toEqual(['85%', '85%', 'blur(4px)']);

    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...controls.selection, fileTabTransparency: 0 }); });
    expect(tabs()).toEqual(['100%', '100%', 'blur(4px)']);
    act(() => controls.cancel(token));
    expect(tabs()).toEqual(['85%', '85%', 'blur(4px)']);
    expect(values.get(key)).toBe(legacy);

    const chosen = { ...controls.selection, fileTabTransparency: 50, showInactiveFileTabBackground: false };
    act(() => { token = controls.preview(chosen); });
    expect(tabs()).toEqual(['50%', '0%', 'none']);
    act(() => { expect(controls.confirm(token)).toBe(true); });
    act(() => context.setTheme('light'));
    expect(JSON.parse(values.get(key)!)).toMatchObject({ ...chosen, mode: 'light' });
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(tabs()).toEqual(['85%', '85%', 'blur(4px)']);
    act(() => controls.bindAccount('user:900001', 'dark'));
    expect(tabs()).toEqual(['50%', '0%', 'none']);

    act(() => { token = controls.preview(defaultSelection()); });
    expect(tabs()).toEqual(['85%', '85%', 'blur(4px)']);
    storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    act(() => { expect(controls.confirm(token)).toBe(false); });
    expect(tabs()).toEqual(['50%', '0%', 'none']);
    expect(controls.selection).toMatchObject({ ...chosen, mode: 'light' });
  });

  it('repaints existing node icons during a minimal theme preview and restores the saved legacy assets', () => {
    const { values } = setup(<>
      {getDirectoryBuiltInIcon('AUDIO', 1, true)}
      {getFileNodeIcon('txt', 'notes.txt')}
      {getFileNodeIcon('wav', 'voice.wav')}
      {getFileNodeIcon('ts', 'program.ts')}
      {getFileNodeIcon('ts', 'segment.ts', { previewKind: 'video' })}
      {getFileNodeIcon('env', '.env')}
    </>);
    act(() => controls.bindAccount('user:900001', 'light'));
    const imageSources = () => renderer!.root.findAllByType('img').map(({ props }) => props.src as string);
    const legacy = imageSources();
    const minimal = (name: string, mode: 'light' | 'dark') =>
      `data:image/svg+xml,${encodeURIComponent(getMinimalNodeIconSvg(name, mode)!)}`;

    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...controls.selection, iconThemeId: MINIMAL_ICON_THEME_ID }); });
    expect(imageSources()).toEqual([
      minimal('folder-audio-open', 'light'), minimal('file-text', 'light'), minimal('file-audio', 'light'),
      legacy[3], minimal('file-video', 'light'), legacy[5],
    ]);
    expect(resolveDirectoryMenuIconTheme(view)).toBe('minimal-light');
    act(() => context.setTheme('dark'));
    expect(imageSources()[0]).toBe(minimal('folder-audio-open', 'dark'));
    expect(imageSources()[1]).toBe(minimal('file-text', 'dark'));
    expect(resolveDirectoryMenuIconTheme(view)).toBe('minimal-dark');
    expect(values.has(APPEARANCE_STORAGE_PREFIX + 'user:900001')).toBe(false);

    act(() => controls.cancel(token));
    expect(imageSources()).toEqual(legacy);
    act(() => { token = controls.preview({ ...controls.selection, iconThemeId: MINIMAL_ICON_THEME_ID }); });
    act(() => { expect(controls.confirm(token)).toBe(true); });
    expect(JSON.parse(values.get(APPEARANCE_STORAGE_PREFIX + 'user:900001')!).iconThemeId).toBe(MINIMAL_ICON_THEME_ID);
    act(() => controls.bindAccount('user:900002', 'light'));
    expect(imageSources()).toEqual(legacy);
    act(() => controls.bindAccount('user:900001', 'dark'));
    expect(imageSources()[1]).toBe(minimal('file-text', 'light'));
  });

  it('previews independently, cancels, saves and restores the scoped choice', () => {
    const { values } = setup();
    act(() => controls.bindAccount('user:900001', 'dark'));
    const before = controls.selection;
    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...before, colorThemeId: 'omniflow.ocean', iconThemeId: 'omniflow.outline' }); });
    expect(view.colors['surface.app']).toBe('#172231');
    expect(values.has(APPEARANCE_STORAGE_PREFIX + 'user:900001')).toBe(false);
    act(() => controls.cancel(token));
    expect(view.colors['surface.app']).toBe('#1e1e1e');
    act(() => { token = controls.preview({ ...before, colorThemeId: 'omniflow.ocean', iconThemeId: 'omniflow.outline' }); });
    act(() => { expect(controls.confirm(token)).toBe(true); });
    expect(JSON.parse(values.get(APPEARANCE_STORAGE_PREFIX + 'user:900001')!).colorThemeId).toBe('omniflow.ocean');
    act(() => controls.bindAccount('user:900002', 'light'));
    expect(view.colors['surface.app']).toBe('#f5f5f0');
    act(() => controls.bindAccount('user:900001', 'light'));
    expect(view.colors['surface.app']).toBe('#172231');
    expect(view.iconThemeId).toBe('omniflow.outline');
  });
  it('rolls back a failed local save and ignores an old account preview', () => {
    const { storage } = setup();
    act(() => controls.bindAccount('user:900001', 'light'));
    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...controls.selection, colorThemeId: 'omniflow.ocean' }); });
    storage.setItem.mockImplementation(() => { throw new Error('quota'); });
    act(() => { expect(controls.confirm(token)).toBe(false); });
    expect(view.colors['surface.app']).toBe('#f5f5f0');
    act(() => controls.bindAccount('user:900002', 'dark'));
    act(() => { expect(controls.confirm(token)).toBe(false); });
    expect(context.resolvedTheme).toBe('dark');
  });
  it('retains a preview token when changing mode and cancels all unsaved choices', () => {
    const { values } = setup();
    act(() => controls.bindAccount('user:900001', 'light'));
    let token!: ReturnType<AppearanceControls['preview']>;
    act(() => { token = controls.preview({ ...controls.selection, colorThemeId: 'omniflow.ocean' }); });
    act(() => context.setTheme('dark'));
    expect(view.colors['surface.app']).toBe('#172231');
    expect(values.has(APPEARANCE_STORAGE_PREFIX + 'user:900001')).toBe(false);
    act(() => controls.cancel(token));
    expect(context.theme).toBe('light');
    expect(view.colors['surface.app']).toBe('#f5f5f0');
  });
  it('retains unavailable choices while projecting the built-in fallback', () => {
    const { values } = setup();
    values.set(APPEARANCE_STORAGE_PREFIX + 'user:900001', JSON.stringify({ mode: 'dark', colorThemeId: 'missing.theme', iconThemeId: 'missing.icons' }));
    act(() => controls.bindAccount('user:900001', 'light'));
    expect(controls.selection.colorThemeId).toBe('missing.theme');
    expect(view.colors['surface.app']).toBe('#1e1e1e');
    expect(view.iconThemeId).toBe('missing.icons');
  });
  it('validates every built-in color variant', () => {
    for (const theme of BUILT_IN_COLOR_THEMES) for (const mode of ['light', 'dark'] as const) {
      expect(resolveAppearanceTheme({ theme: findBuiltInColorTheme(theme.id), mode }).errors).toEqual([]);
    }
  });
});
