import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { DIRECTORY_MENU_ACTION_PATHS } from '@/shared/directory-menu-action-icons';
import { DirectoryContextMenuOverlayAdapter } from './DirectoryContextMenuOverlayAdapter';

vi.mock('@douyinfe/semi-ui', () => ({ Divider: () => <hr />, Popover: () => null }));

afterEach(() => vi.unstubAllGlobals());

it.each([
  { isFolder: true, typeCount: 6, labelCount: 7, target: '图集', action: '设置内置类型:GALLERY' },
  { isFolder: false, typeCount: 3, labelCount: 1, target: 'ASMR', action: '设置内置类型:ASMR' },
  { isFolder: false, typeCount: 3, labelCount: 1, target: '漫画', action: '设置内置类型:DEF' },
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
  { archiveMode: 0, label: '开启归档...', stroke: 'currentColor' },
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
