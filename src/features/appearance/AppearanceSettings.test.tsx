import { useContext, type ReactNode } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompactSelect } from '@/components/ui/compact-select';
import { I18nProvider } from '@/shared/i18n/react';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ThemeContext, type ThemeContextType } from '@/contexts/theme.context';
import { getMinimalNodeIconSvg, MINIMAL_FOLDER_THEME_IDS, MINIMAL_ICON_THEME_ID, type MinimalFolderStyle } from '@/shared/minimal-node-icons';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { AppearanceControlContext, AppearanceViewContext, type AppearanceControls } from './appearance.context';
import { APPEARANCE_STORAGE_PREFIX } from './appearance-storage';
import { resolveDirectoryMenuIconTheme } from './node-icon-assets';
import AppearanceSettings from './AppearanceSettings';
import FileTabPreview from './FileTabPreview';
import { discardWallpaper, importWallpaper } from './wallpaper-image';

vi.mock('./wallpaper-image', async importOriginal => ({
  ...await importOriginal<typeof import('./wallpaper-image')>(),
  importWallpaper: vi.fn(),
  readWallpaper: vi.fn().mockResolvedValue(undefined),
  discardWallpaper: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Switch: ({ checked, onChange, className }: { checked: boolean; onChange: (next: boolean) => void; className: string }) => (
    <button role="switch" className={className} aria-checked={checked} onClick={() => onChange(!checked)} />
  ),
}));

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

function setup(children?: ReactNode, locale: 'zh-CN' | 'en-US' = 'zh-CN') {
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
        <I18nProvider locale={locale}>
          <AppearanceSettings onOpenPreview={onOpenPreview} onModeSaved={onModeSaved} />
        </I18nProvider>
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

function input(label: string) {
  const id = renderer!.root.findAllByType('label').find(node => node.children.includes(label))!.props.htmlFor;
  return renderer!.root.findAllByType('input').find(field => field.props.id === id)!;
}

function pickImage() {
  renderer!.root.findByProps({ type: 'file' }).props.onChange({ currentTarget: { files: [{}] } });
}

afterEach(() => { act(() => renderer?.unmount()); renderer = undefined; vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('appearance settings', () => {
  const slider = () => renderer!.root.findAllByType('input').find(node => node.props.type === 'range' && node.props.max === 50)!;
  const toggle = () => renderer!.root.findByProps({ role: 'switch', className: 'tab-switch' });
  const changeRange = (valueAsNumber: number) => act(() => slider().props.onChange({ currentTarget: { valueAsNumber } }));

  it('offers a neutral default independently of matching the palette or pinning a preset', () => {
    const { values } = setup();
    const swatch = (name: string) => button(name).findByProps({ className: 'immersive-backdrop-sample' }).props.style;
    expect(button('默认').props['aria-pressed']).toBe(true);
    expect(swatch('默认')['--shell-base']).toBe('#ffffff');
    expect(button('跟随配色').props['aria-pressed']).toBe(false);
    act(() => button('跟随配色').props.onClick());
    expect(button('跟随配色').props['aria-pressed']).toBe(true);
    expect(swatch('跟随配色')).toEqual(swatch('松雾'));
    act(() => button('海蓝').props.onClick());
    expect(swatch('跟随配色')).toEqual(swatch('潮汐'));
    act(() => button('暮色').props.onClick());
    const pinned = swatch('暮色');
    act(() => button('森林').props.onClick());
    expect(swatch('暮色')).toEqual(pinned);
    expect(button('暮色').props['aria-pressed']).toBe(true);
    expect(values.has(storageKey)).toBe(false);
    act(() => button('取消预览').props.onClick());
    expect(button('默认').props['aria-pressed']).toBe(true);
    act(() => button('紫罗兰').props.onClick());
    expect(swatch('跟随配色')).toEqual(swatch('暮色'));
    expect(swatch('默认')['--shell-base']).toBe('#ffffff');
    act(() => button('跟随配色').props.onClick());
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!).immersiveBackdrop.kind).toBe('theme');
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(button('默认').props['aria-pressed']).toBe(true);
    expect(swatch('默认')['--shell-base']).toBe('#191919');
    act(() => controls.bindAccount(scope, 'light'));
    expect(button('跟随配色').props['aria-pressed']).toBe(true);
  });

  it('keeps custom colors across preset, shell, and account changes without saving on preview', () => {
    const { values, onModeSaved } = setup(undefined, 'en-US');
    act(() => button('Gradient').props.onClick());
    act(() => input('Primary').props.onChange({ currentTarget: { value: '#0077cc' } }));
    act(() => input('Secondary').props.onChange({ currentTarget: { value: '#ac5588' } }));
    act(() => input('Intensity').props.onChange({ currentTarget: { valueAsNumber: 33 } }));
    expect(input('Intensity').props['aria-valuetext']).toBe('33%');
    act(() => button('Tide').props.onClick());
    act(() => button('Classic').props.onClick());
    expect(button('Tide').props['aria-pressed']).toBe(true);
    expect(button('Forest').props['aria-pressed']).toBe(true);
    expect(values.has(storageKey)).toBe(false);
    act(() => button('Save appearance').props.onClick());
    expect(onModeSaved).not.toHaveBeenCalled();
    expect(JSON.parse(values.get(storageKey)!).immersiveBackdrop).toMatchObject({
      kind: 'tide', primary: '#0077cc', secondary: '#ac5588', intensity: 33,
    });
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(button('Default').props['aria-pressed']).toBe(true);
    act(() => controls.bindAccount(scope, 'light'));
    act(() => button('Immersive').props.onClick());
    expect(button('Tide').props['aria-pressed']).toBe(true);
    act(() => button('Gradient').props.onClick());
    expect(input('Primary').props.value).toBe('#0077cc');
    expect(input('Secondary').props.value).toBe('#ac5588');
    expect(input('Intensity').props.value).toBe(33);
  });

  it('shares a solid background and cover preference but keeps independent panel transparency', () => {
    const { values } = setup();
    act(() => button('纯色').props.onClick());
    act(() => input('主色').props.onChange({ currentTarget: { value: '#218080' } }));
    act(() => input('面板透明度').props.onChange({ currentTarget: { valueAsNumber: 72 } }));
    act(() => button('经典').props.onClick());
    expect(input('主色').props.value).toBe('#218080');
    expect(input('面板透明度').props.value).not.toBe(72);
    act(() => input('面板透明度').props.onChange({ currentTarget: { valueAsNumber: 24 } }));
    act(() => renderer!.root.findByProps({ role: 'switch', className: 'backdrop-switch' }).props.onClick());
    act(() => button('沉浸').props.onClick());
    expect(input('面板透明度').props.value).toBe(72);
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!).immersiveBackdrop).toMatchObject({
      kind: 'solid', primary: '#218080', followCover: false, classicTransparency: 24, immersiveTransparency: 72,
    });
  });

  it('uses a local image in classic and immersive, and lets the user remove it', async () => {
    vi.useFakeTimers();
    const { values } = setup();
    const imageId = crypto.randomUUID();
    vi.mocked(importWallpaper).mockResolvedValueOnce(imageId);
    act(() => button('经典').props.onClick());
    expect(button('默认').props['aria-pressed']).toBe(true);
    await act(async () => pickImage());
    expect(button('图片').props['aria-pressed']).toBe(true);
    expect(controls.selection.immersiveBackdrop?.imageId).toBe(imageId);
    act(() => input('图片浓度').props.onChange({ currentTarget: { valueAsNumber: 85 } }));
    act(() => input('图片模糊').props.onChange({ currentTarget: { valueAsNumber: 12 } }));
    expect(input('图片模糊').props['aria-valuetext']).toBe('12 px');
    act(() => button('沉浸').props.onClick());
    expect(button('图片').props['aria-pressed']).toBe(true);
    expect(input('图片浓度').props['aria-valuetext']).toBe('85%');
    expect(values.has(storageKey)).toBe(false);
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!).immersiveBackdrop).toMatchObject({
      kind: 'image', imageId, imageIntensity: 85, blur: 12,
    });
    await act(async () => { await vi.runAllTimersAsync(); });
    expect(renderer!.root.findByProps({ role: 'alert' }).children.join('')).toContain('本机图片不可用');
    act(() => button('移除图片').props.onClick());
    expect(controls.selection.immersiveBackdrop).toMatchObject({ kind: 'auto', imageId: '' });
    expect(discardWallpaper).not.toHaveBeenCalledWith(imageId);
    act(() => button('保存外观').props.onClick());
    expect(discardWallpaper).toHaveBeenCalledWith(imageId);
  });

  it.each(['cancel', 'save', 'switch', 'unmount'])('discards an image that finishes importing after %s', async action => {
    setup(undefined, 'en-US');
    const imageId = crypto.randomUUID();
    let finish!: (id: string) => void;
    vi.mocked(importWallpaper).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    act(() => button('Classic').props.onClick());
    act(pickImage);
    act(() => {
      if (action === 'cancel') button('Cancel preview').props.onClick();
      if (action === 'save') button('Save appearance').props.onClick();
      if (action === 'switch') controls.bindAccount('user:900002', 'dark');
      if (action === 'unmount') renderer!.unmount();
    });
    await act(async () => finish(imageId));
    expect(discardWallpaper).toHaveBeenCalledWith(imageId);
    expect(controls.selection.immersiveBackdrop?.imageId).toBe('');
  });

  it('does not change the preview or show internal errors after an image import failure', async () => {
    setup(undefined, 'en-US');
    vi.mocked(importWallpaper).mockRejectedValueOnce(new Error('internal detail'));
    act(() => button('Dusk').props.onClick());
    await act(async () => pickImage());
    expect(button('Dusk').props['aria-pressed']).toBe(true);
    expect(renderer!.root.findByProps({ role: 'alert' }).children.join('')).toContain('Couldn’t import');
  });

  it('uses the latest image when two imports finish out of order', async () => {
    setup();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    let finish!: (id: string) => void;
    vi.mocked(importWallpaper).mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(second);
    act(pickImage);
    await act(async () => pickImage());
    await act(async () => finish(first));
    expect(controls.selection.immersiveBackdrop?.imageId).toBe(second);
    expect(discardWallpaper).toHaveBeenCalledWith(first);
    act(() => button('取消预览').props.onClick());
    expect(discardWallpaper).toHaveBeenCalledWith(second);
  });

  it('previews, cancels and saves the workspace style independently for each account', () => {
    const { values, onModeSaved } = setup();
    expect(button('沉浸').props['aria-pressed']).toBe(true);
    act(() => button('经典').props.onClick());
    expect(button('经典').props['aria-pressed']).toBe(true);
    expect(values.has(storageKey)).toBe(false);
    act(() => button('取消预览').props.onClick());
    expect(button('沉浸').props['aria-pressed']).toBe(true);
    act(() => button('海蓝').props.onClick());
    act(() => button('经典').props.onClick());
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!)).toMatchObject({ shellId: 'omniflow.classic', colorThemeId: 'omniflow.ocean' });
    expect(onModeSaved).not.toHaveBeenCalled();
    act(() => button('恢复默认').props.onClick());
    expect(button('沉浸').props['aria-pressed']).toBe(true);
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(button('沉浸').props['aria-pressed']).toBe(true);
    act(() => controls.bindAccount(scope, 'dark'));
    expect(button('经典').props['aria-pressed']).toBe(true);
  });

  it('restores the saved style on a failed save', () => {
    const { storage } = setup(undefined, 'en-US');
    act(() => button('Classic').props.onClick());
    expect(button('Classic').props['aria-pressed']).toBe(true);
    storage.setItem.mockImplementationOnce(() => { throw new Error('quota'); });
    act(() => button('Save appearance').props.onClick());
    expect(button('Immersive').props['aria-pressed']).toBe(true);
    expect(renderer!.root.findByProps({ role: 'alert' }).children.join('')).toContain('Couldn’t save');
  });

  it('mounts the folder comparison only while expanded and preserves its zoom choice', () => {
    setup();
    const preview = renderer!.root.findByType('details');
    const expand = (open: boolean) => act(() => preview.props.onToggle({ currentTarget: { open } }));
    const backgrounds = () => preview.findAllByProps({ className: 'folder-preview-mode' })
      .map(node => node.props.style.backgroundColor);
    expect(preview.findAllByType('img')).toHaveLength(0);
    expand(true);
    const initial = backgrounds();
    expect(initial).toHaveLength(2);
    expect(preview.findAllByType('img')).toHaveLength(120);
    act(() => button('放大 2×').props.onClick());
    expand(false);
    expect(preview.findAllByType('img')).toHaveLength(0);
    act(() => button('海蓝').props.onClick());
    expand(true);
    expect(backgrounds()).not.toEqual(initial);
    expect(button('放大 2×').props['aria-pressed']).toBe(true);
  });

  it('opens a live tab sample without writes and commits one preview per drag', () => {
    const { values, onModeSaved } = setup();
    expect(renderer!.root.findAllByType(FileTabPreview)).toHaveLength(0);
    expect(slider().props).toMatchObject({ value: 15, min: 0, max: 50, 'aria-valuetext': '15%' });
    expect(toggle().props['aria-checked']).toBe(true);
    act(() => slider().props.onPointerDown({ button: 0 }));
    expect(button('标签预览').props['aria-expanded']).toBe(true);
    changeRange(31);
    changeRange(50);
    expect(slider().props.value).toBe(50);
    expect(controls.phase).toBe('committed');
    expect(controls.selection.fileTabTransparency).toBe(15);
    act(() => slider().props.onPointerUp({ currentTarget: { valueAsNumber: 50 } }));
    act(() => toggle().props.onClick());
    expect(controls.selection).toMatchObject({ fileTabTransparency: 50, showInactiveFileTabBackground: false });
    expect(values.has(storageKey)).toBe(false);
    act(() => button('保存外观').props.onClick());
    expect(JSON.parse(values.get(storageKey)!)).toMatchObject({ fileTabTransparency: 50, showInactiveFileTabBackground: false });
    expect(onModeSaved).not.toHaveBeenCalled();

    choose('显示模式', 'dark');
    act(() => button('重置标签外观').props.onClick());
    expect(controls.selection).toMatchObject({ mode: 'dark', fileTabTransparency: 15, showInactiveFileTabBackground: true });
    act(() => button('取消预览').props.onClick());
    expect(controls.selection).toMatchObject({ mode: 'light', fileTabTransparency: 50, showInactiveFileTabBackground: false });
    act(() => button('标签预览').props.onClick());
    expect(renderer!.root.findAllByType(FileTabPreview)).toHaveLength(0);
  });

  it('discards an unfinished drag when the account changes', () => {
    const { values } = setup();
    const beforeDrag = new Map(values);
    act(() => slider().props.onPointerDown({ button: 0 }));
    changeRange(44);
    act(() => controls.bindAccount('user:900002', 'dark'));
    expect(slider().props.value).toBe(15);
    act(() => slider().props.onPointerUp({ currentTarget: { valueAsNumber: 44 } }));
    expect(controls.phase).toBe('committed');
    expect(controls.selection.fileTabTransparency).toBe(15);
    expect(values).toEqual(beforeDrag);
  });

  it('supports keyboard changes, restores the saved value on error and discards a canceled drag', () => {
    const { storage } = setup(undefined, 'en-US');
    act(() => slider().props.onClick());
    expect(button('Tab preview').props['aria-expanded']).toBe(true);
    act(() => slider().props.onPointerDown({ button: 0 }));
    changeRange(42);
    act(() => slider().props.onPointerCancel());
    expect(slider().props.value).toBe(15);
    expect(controls.phase).toBe('committed');
    changeRange(0);
    expect(slider().props['aria-valuetext']).toBe('0%');
    act(() => toggle().props.onClick());
    storage.setItem.mockImplementation(() => { throw new Error('quota'); });
    act(() => button('Save appearance').props.onClick());
    expect(slider().props['aria-valuetext']).toBe('15%');
    expect(toggle().props['aria-checked']).toBe(true);
    expect(renderer!.root.findByProps({ role: 'alert' }).children.join('')).toContain('Couldn’t save');
  });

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
