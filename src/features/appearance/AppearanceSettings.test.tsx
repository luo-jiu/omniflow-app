import { useContext, type ReactNode } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompactSelect } from '@/components/ui/compact-select';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ThemeContext, type ThemeContextType } from '@/contexts/theme.context';
import { getMinimalNodeIconSvg, MINIMAL_FOLDER_THEME_IDS, MINIMAL_ICON_THEME_ID, type MinimalFolderStyle } from '@/shared/minimal-node-icons';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { AppearanceControlContext, AppearanceViewContext, type AppearanceControls } from './appearance.context';
import { APPEARANCE_STORAGE_PREFIX } from './appearance-storage';
import { resolveDirectoryMenuIconTheme } from './node-icon-assets';
import AppearanceSettings from './AppearanceSettings';

vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null }));

const scope = 'user:900001';
const storageKey = APPEARANCE_STORAGE_PREFIX + scope;
let renderer: TestRenderer.ReactTestRenderer | undefined;
let controls: AppearanceControls;
let theme: ThemeContextType;
let menuTheme: ReturnType<typeof resolveDirectoryMenuIconTheme>;

function Probe() {
  controls = useContext(AppearanceControlContext)!;
  theme = useContext(ThemeContext)!;
  menuTheme = resolveDirectoryMenuIconTheme(useContext(AppearanceViewContext));
  return null;
}

function setup(children?: ReactNode) {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
  };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  vi.stubGlobal('document', { body: { setAttribute: vi.fn(), removeAttribute: vi.fn(), style: { setProperty: vi.fn() } } });
  const onOpenPreview = vi.fn();
  const onModeSaved = vi.fn();
  act(() => {
    renderer = TestRenderer.create(
      <ThemeProvider>
        <Probe />
        {children}
        <AppearanceSettings onOpenPreview={onOpenPreview} onModeSaved={onModeSaved} />
      </ThemeProvider>,
    );
  });
  act(() => controls.bindAccount(scope, 'light'));
  return { values, storage, onOpenPreview, onModeSaved };
}

function select(labelText: string) {
  const label = renderer!.root.findAllByType('label').find(node => node.children.includes(labelText));
  expect(label, `missing label ${labelText}`).toBeTruthy();
  const control = renderer!.root.findAllByType(CompactSelect).find(node => node.props['aria-labelledby'] === label!.props.id);
  expect(control, `missing select ${labelText}`).toBeTruthy();
  expect(renderer!.root.findAllByType('p').some(node => node.props.id === control!.props['aria-describedby'])).toBe(true);
  return control!;
}

function choose(labelText: string, value: string) {
  const control = select(labelText);
  expect(control.props.optionList).toContainEqual(expect.objectContaining({ value }));
  act(() => control.props.onChange(value));
}

function button(text: string) {
  const control = renderer!.root.findAllByType('button').find(node => node.children.includes(text));
  expect(control, `missing button ${text}`).toBeTruthy();
  return control!;
}

afterEach(() => { act(() => renderer?.unmount()); renderer = undefined; vi.unstubAllGlobals(); });

describe('appearance settings', () => {
  it('labels the system mode and icon dropdowns and cancels both choices together', () => {
    const { values, onOpenPreview, onModeSaved } = setup();
    expect(select('显示模式').props.optionList).toEqual([
      { value: 'system', label: '跟随系统' }, { value: 'light', label: '亮色' }, { value: 'dark', label: '暗色' },
    ]);
    expect(select('文件和文件夹图标').props.optionList).toContainEqual({ value: MINIMAL_ICON_THEME_ID, label: '简约线条' });
    act(() => button('主题预览').props.onClick());
    expect(onOpenPreview).toHaveBeenCalledOnce();

    choose('显示模式', 'dark');
    choose('文件和文件夹图标', MINIMAL_ICON_THEME_ID);
    expect(controls.selection).toMatchObject({ mode: 'dark', iconThemeId: MINIMAL_ICON_THEME_ID });
    expect(controls.committedMode).toBe('light');
    expect(values.has(storageKey)).toBe(false);
    expect(button('主题预览').props.disabled).toBe(true);
    act(() => button('取消预览').props.onClick());
    expect(controls.selection).toMatchObject({ mode: 'light', iconThemeId: 'omniflow.material' });
    expect(button('主题预览').props.disabled).toBe(false);
    expect(onModeSaved).not.toHaveBeenCalled();
  });

  it('mirrors a mode change only after saving the shared appearance draft', () => {
    const { values, onModeSaved } = setup();
    onModeSaved.mockImplementation(() => {
      expect(JSON.parse(values.get(storageKey)!)).toMatchObject({ mode: 'dark', iconThemeId: MINIMAL_ICON_THEME_ID });
    });
    choose('文件和文件夹图标', MINIMAL_ICON_THEME_ID);
    choose('显示模式', 'dark');
    expect(onModeSaved).not.toHaveBeenCalled();
    act(() => button('保存外观').props.onClick());
    expect(onModeSaved.mock.calls).toEqual([['dark']]);
    expect(controls.committedMode).toBe('dark');

    choose('文件和文件夹图标', 'omniflow.outline');
    act(() => button('保存外观').props.onClick());
    expect(onModeSaved).toHaveBeenCalledTimes(1);
    act(() => expect(theme.toggleTheme()).toBe('system'));
    act(() => expect(theme.toggleTheme()).toBe('light'));
  });

  it('keeps unavailable saved theme and icon IDs visible until the user selects replacements', () => {
    setup();
    act(() => {
      const token = controls.preview({ ...controls.selection, colorThemeId: 'missing.theme', iconThemeId: 'missing.icons' });
      controls.confirm(token);
    });
    expect(select('界面配色').props).toMatchObject({
      value: 'missing.theme', optionList: expect.arrayContaining([{ value: 'missing.theme', label: '不可用的主题' }]),
    });
    expect(select('文件和文件夹图标').props).toMatchObject({
      value: 'missing.icons', optionList: expect.arrayContaining([{ value: 'missing.icons', label: '不可用的图标包' }]),
    });
  });

  it('applies folder styles live, preserves file art, and restores the saved selection', () => {
    const { values, onModeSaved } = setup(
      <div id="icon-fixture">
        {getDirectoryBuiltInIcon('AUDIO', 1)}
        {getDirectoryBuiltInIcon('AUDIO', 1, true)}
        {getDirectoryBuiltInIcon('DEF')}
        {getFileNodeIcon('wav', 'track.wav')}
        {getFileNodeIcon('pdf', 'notes.pdf')}
        {getFileNodeIcon('ts', 'script.ts')}
      </div>,
    );
    const iconSources = () => renderer!.root.findByProps({ id: 'icon-fixture' })
      .findAllByType('img').map(({ props }) => props.src as string);
    const iconUrl = (asset: string, mode: 'light' | 'dark', style?: MinimalFolderStyle) =>
      `data:image/svg+xml,${encodeURIComponent(getMinimalNodeIconSvg(asset, mode, style)!)}`;
    const expectedFolderUrls = (mode: 'light' | 'dark', style: MinimalFolderStyle) =>
      ['folder-audio', 'folder-audio-open', 'folder-base'].map(asset => iconUrl(asset, mode, style));
    const iconSelectLabel = '文件和文件夹图标';
    const options = select(iconSelectLabel).props.optionList;
    const variants = [
      ['colored-outline', '简约线条 · 彩色描边'],
      ['soft-fill', '简约线条 · 描边加淡底'],
      ['full-fill', '简约线条 · 整面淡底'],
      ['inner-tint', '简约线条 · 内沿淡底'],
    ] as const;
    for (const [style, name] of variants) {
      expect(options).toContainEqual({ value: MINIMAL_FOLDER_THEME_IDS[style], label: name });
    }

    choose(iconSelectLabel, MINIMAL_ICON_THEME_ID);
    act(() => button('保存外观').props.onClick());
    const original = iconSources();
    const savedOriginal = values.get(storageKey);

    for (const mode of ['light', 'dark'] as const) {
      choose('显示模式', mode);
      const displayedAudioIcons = new Set([iconUrl('folder-audio', mode)]);
      const files = [iconUrl('file-audio', mode), iconUrl('file-pdf', mode), original[5]];
      for (const [style] of variants) {
        choose(iconSelectLabel, MINIMAL_FOLDER_THEME_IDS[style]);
        const sources = iconSources();
        expect(sources).toEqual([...expectedFolderUrls(mode, style), ...files]);
        expect(sources[2]).toBe(iconUrl('folder-base', mode));
        expect(displayedAudioIcons.has(sources[0])).toBe(false);
        displayedAudioIcons.add(sources[0]);
        expect(menuTheme).toBe(`minimal-${style}-${mode}`);
      }
    }
    expect(values.get(storageKey)).toBe(savedOriginal);
    act(() => button('取消预览').props.onClick());
    expect(iconSources()).toEqual(original);
    expect(theme.resolvedTheme).toBe('light');

    const innerTint = MINIMAL_FOLDER_THEME_IDS['inner-tint'];
    choose(iconSelectLabel, innerTint);
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!).iconThemeId).toBe(innerTint);
    expect(onModeSaved).not.toHaveBeenCalled();
    act(() => controls.bindAccount('user:900002', 'light'));
    expect(select(iconSelectLabel).props.value).toBe('omniflow.material');
    act(() => controls.bindAccount(scope, 'dark'));
    expect(select(iconSelectLabel).props.value).toBe(innerTint);
    expect(iconSources()).toEqual([...expectedFolderUrls('light', 'inner-tint'), ...original.slice(3)]);
  });

  it('restores the saved appearance and skips the legacy mode mirror if local save fails', () => {
    const { values, storage, onModeSaved } = setup();
    choose('文件和文件夹图标', MINIMAL_ICON_THEME_ID);
    act(() => button('保存外观').props.onClick());
    act(() => button('恢复默认').props.onClick());
    expect(controls.selection).toMatchObject({ mode: 'system', colorThemeId: 'omniflow.default', iconThemeId: 'omniflow.material' });

    storage.setItem.mockImplementation(() => { throw new Error('quota'); });
    act(() => button('保存外观').props.onClick());
    expect(controls.selection).toMatchObject({ mode: 'light', iconThemeId: MINIMAL_ICON_THEME_ID });
    expect(JSON.parse(values.get(storageKey)!)).toMatchObject({ mode: 'light', iconThemeId: MINIMAL_ICON_THEME_ID });
    expect(renderer!.root.findByProps({ role: 'alert' }).children.join('')).toContain('保存失败');
    expect(onModeSaved).not.toHaveBeenCalled();
  });
});
