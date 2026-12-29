import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { FILE_LABEL_PRESETS } from '@/shared/file-label-presets';
import { FileLabelSidebar } from './FileLabelSidebar';

vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({}),
  ViewerContextMenu: () => null,
}));

it('keeps a continuous drop target across row gaps and the expanded All Labels divider', () => {
  const labels = [...FILE_LABEL_PRESETS, { name: '封面样例', color: '#56a3b1' }]
    .map((label, index) => ({ ...label, usage: 'file_label' as const, id: index + 1, enabled: 1, sortOrder: index }));
  const onReorder = vi.fn();
  const list = {
    closest: () => null,
    contains: (node: unknown) => node === list,
    ownerDocument: { elementFromPoint: (x: number) => x < 260 ? list : null },
  };
  const view = create(
    <FileLabelSidebar libraryId={42} labels={labels} disabledLabels={[]} onEnable={vi.fn()} activeLabelId={8} onReorder={onReorder}
      onSelect={vi.fn()} onCreate={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onProperties={vi.fn()} />,
    { createNodeMock: () => list },
  );
  const drag = () => view.root.find(node => Boolean(node.props.collisionDetection)).props;
  const active = { id: 'red' };
  const droppableRects = new Map<string | number, { top: number; bottom: number }>(
    FILE_LABEL_PRESETS.map(({ presetKey }, i) => [presetKey, { top: i * 26, bottom: i * 26 + 24 }]),
  );
  const target = (y: number, x = 40) => drag().collisionDetection({
    active, droppableRects, pointerCoordinates: { x, y },
  })[0];

  try {
    drag().onDragEnd({ active, over: target(194) });
    expect(onReorder).not.toHaveBeenCalled();
    const toggle = view.root.find(node => node.type === 'button' && node.props['aria-expanded'] === false);
    act(() => toggle.props.onClick());
    droppableRects.set(8, { top: 208, bottom: 232 });
    expect(target(155)?.id).toBe('indigo');
    expect(target(155.5)?.id).toBe('violet');
    for (let y = 180; y <= 208; y++) expect(target(y)?.id).toBe(y <= 194 ? 'violet' : 8);
    expect(target(196, 300)).toBeUndefined();
    drag().onDragEnd({ active, over: target(196) });
    expect(onReorder.mock.calls).toEqual([['red', 8]]);
  } finally {
    act(() => view.unmount());
  }
});

it('offers enable only inside All tags, with no drag or search action for disabled items', async () => {
  const disabled = [
    { ...FILE_LABEL_PRESETS[0], id: 10 },
    { name: '待整理', color: '#8245bf', id: 11 },
  ].map(tag => ({ ...tag, libraryId: 42, usage: 'file_label' as const, enabled: 0, sortOrder: 0 }));
  let finish!: () => void;
  const onEnable = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const onSelect = vi.fn();
  const view = create(<I18nProvider locale="en-US">
    <FileLabelSidebar libraryId={42} labels={[]} disabledLabels={disabled} onEnable={onEnable}
      activeLabelId={null} onSelect={onSelect} onReorder={vi.fn()} onCreate={vi.fn()} onRename={vi.fn()}
      onDelete={vi.fn()} onProperties={vi.fn()} />
  </I18nProvider>);
  const buttons = () => view.root.findAllByType('button').filter(item => item.props['aria-label']?.startsWith('Enable '));
  try {
    expect(buttons()).toHaveLength(0);
    const toggle = view.root.find(node => node.type === 'button' && node.props['aria-expanded'] === false);
    act(() => toggle.props.onClick());
    expect(buttons().map(button => button.props['aria-label'])).toEqual(['Enable “红色”', 'Enable “待整理”']);
    expect(buttons().every(button => !button.props.onContextMenu && !button.props['aria-keyshortcuts'])).toBe(true);
    act(() => { void buttons()[1].props.onClick(); });
    expect(onEnable).toHaveBeenCalledWith(disabled[1]);
    expect(buttons()[1].props.disabled).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    await act(async () => { finish(); });
    expect(buttons()[1].props.disabled).toBe(false);
    act(() => toggle.props.onClick());
    expect(buttons()).toHaveLength(0);
  } finally {
    act(() => view.unmount());
  }
});
