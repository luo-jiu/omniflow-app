import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { DIRECTORY_MENU_ACTION_PATHS } from '@/shared/directory-menu-action-icons';
import { getFileLabelPaletteEntries } from '@/shared/directory-menu';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import { resolveFileLabelPresets } from '@/features/file-labels/services/file-label-presets';
import { buildQuickFileLabelEntries } from '@/features/file-labels/services/file-label-quick-actions';
import { DirectoryContextMenuOverlayAdapter } from './DirectoryContextMenuOverlayAdapter';

vi.mock('@douyinfe/semi-ui', () => ({ Divider: () => <hr />, Popover: () => null }));

afterEach(() => vi.unstubAllGlobals());

it('reformats only virtual names in the fallback palette and dispatches the original key', () => {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const onResolve = vi.fn();
  const tags = resolveFileLabelPresets(3, [
    { id: 19, libraryId: 3, usage: 'file_label', name: '小橙子', presetKey: 'orange', color: '#FFA45B', enabled: 1, sortOrder: 1 },
    { id: 20, libraryId: 3, usage: 'file_label', name: '黄色', presetKey: 'yellow', color: '#FFD654', enabled: 1, sortOrder: 2 },
  ]);
  const entries = buildQuickFileLabelEntries(tags, tag => tag.id === 19);
  const palette = { key: 'quick-file-label-colors', type: 'file-label-palette', entries } as const;
  expect(getFileLabelPaletteEntries(palette, 'en-US').slice(0, 3).map(entry => entry.name)).toEqual(['Red', '小橙子', '黄色']);
  expect(getFileLabelPaletteEntries(palette, 'zh-CN').slice(0, 3).map(entry => entry.name)).toEqual(['红色', '小橙子', '黄色']);
  const app = (locale: AppLocale) => <I18nProvider locale={locale}>
    <DirectoryContextMenuOverlayAdapter onCancel={vi.fn()} onResolve={onResolve} props={{
      x: 50, y: 50, position: 'rightBottom', submenuPreferredHorizontal: 'right', boundaryRect: null,
      isFolder: true, node: { key: '70', label: '原始目录', type: 'dir', builtInType: 'DEF', archiveMode: 0 }, fileLabelEntries: entries,
    }} />
  </I18nProvider>;
  let view!: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(app('zh-CN')); });
  try {
    const labels = () => view.root.findAll(node => node.type === 'button' && node.props.role === 'menuitemcheckbox');
    expect(labels().slice(0, 2).map(button => button.props['aria-label'])).toEqual(['红色', '小橙子']);
    act(() => view.update(app('en-US')));
    expect(labels().slice(0, 2).map(button => button.props['aria-label'])).toEqual(['Red', '小橙子']);
    expect(labels()[1].props['aria-checked']).toBe(true);
    act(() => labels()[0].props.onClick({ stopPropagation: vi.fn() }));
    expect(onResolve.mock.calls).toEqual([[{ type: 'action', action: 'file-label-preset:red' }]]);
  } finally {
    act(() => view.unmount());
  }
});

it.each([
  { isFolder: true, typeCount: 6, labelCount: 7, target: '图集', action: 'set-built-in-type:GALLERY' },
  { isFolder: false, typeCount: 3, labelCount: 1, target: 'ASMR', action: 'set-built-in-type:ASMR' },
  { isFolder: false, typeCount: 3, labelCount: 1, target: '漫画', action: 'set-built-in-type:DEF' },
])('exposes only real quick types and tags and resolves $target once (folder=$isFolder)', ({
  isFolder, typeCount, labelCount, target, action,
}) => {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const onResolve = vi.fn();
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<DirectoryContextMenuOverlayAdapter onCancel={vi.fn()} onResolve={onResolve}
      props={{
        x: 50, y: 50, position: 'rightBottom', submenuPreferredHorizontal: 'right', boundaryRect: null,
        isFolder, quickBuiltInTypes: true,
        node: { key: '42', label: '漫画测试', type: isFolder ? 'dir' : 'file', builtInType: 'COMIC', archiveMode: 0 },
        checkedFileLabelPresets: ['red'],
        fileLabelEntries: isFolder ? undefined : [{ key: 'file-label-custom:5', name: '封面', color: '#ffdd00', checked: true }],
      }} />);
  });
  try {
    const choices = view.root.findAll(node => node.type === 'button' && node.props.role === 'menuitemradio');
    expect(choices).toHaveLength(typeCount);
    expect(choices.filter(node => node.props['aria-checked']).map(node => node.props.title)).toEqual(['漫画（当前）']);
    expect(choices.every(node => !!node.findByType('img').props.src)).toBe(true);
    expect(view.root.findAll(node => node.type === 'button' && node.props.role === 'menuitemcheckbox')).toHaveLength(labelCount);
    const choice = choices.find(node => node.props['aria-label'] === target)!;
    act(() => choice.props.onClick());
    expect(onResolve.mock.calls).toEqual([[{ type: 'action', action }]]);
  } finally {
    act(() => view.unmount());
  }
});

it.each([
  { archiveMode: 0, label: '开启归档', stroke: 'currentColor' },
  { archiveMode: 1, label: '关闭归档', stroke: '#009688' },
])('uses the archive box and its state-dependent stroke for $label', ({ archiveMode, label, stroke }) => {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<DirectoryContextMenuOverlayAdapter onCancel={vi.fn()} onResolve={vi.fn()}
      props={{
        x: 50, y: 50, position: 'rightBottom', submenuPreferredHorizontal: 'right', boundaryRect: null,
        isFolder: true, quickBuiltInTypes: true,
        node: { key: '42', label: '漫画测试', type: 'dir', builtInType: 'COMIC', archiveMode },
      }} />);
  });
  try {
    const row = view.root.findAll(node => node.props.role === 'menuitem')
      .find(node => node.findAll(candidate => candidate.type === 'span' && candidate.props.children === label).length);
    const icon = row?.findByType('svg');
    expect(icon?.props.stroke).toBe(stroke);
    expect(icon?.findAllByType('path').map(path => path.props.d)).toEqual(DIRECTORY_MENU_ACTION_PATHS['archive-mode']);
  } finally {
    act(() => view.unmount());
  }
});

it('uses the mixed selection when choosing a quick type from the fallback menu', () => {
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const onResolve = vi.fn();
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<I18nProvider locale="en-US">
      <DirectoryContextMenuOverlayAdapter onCancel={vi.fn()} onResolve={onResolve} props={{
        x: 50, y: 50, position: 'rightBottom', submenuPreferredHorizontal: 'right', boundaryRect: null,
        isFolder: true, node: { key: '7', label: 'Folder', type: 'dir', builtInType: 'COMIC', archiveMode: 1 },
        bulkSelection: { kind: 'mixed' }, quickBuiltInTypes: true,
      }} />
    </I18nProvider>);
  });
  try {
    const types = view.root.findAll(node => node.type === 'button' && node.props.role === 'menuitemradio');
    expect(types.map(button => button.props['aria-label'])).toEqual(['Default', 'Comic', 'ASMR']);
    expect(types.every(button => button.props['aria-checked'] === false)).toBe(true);
    act(() => types[1].props.onClick());
    expect(onResolve.mock.calls).toEqual([[{ type: 'action', action: 'set-built-in-type:COMIC' }]]);
  } finally {
    act(() => view.unmount());
  }
});
