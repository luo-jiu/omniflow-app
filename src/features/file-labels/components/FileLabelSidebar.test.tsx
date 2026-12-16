import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { FILE_LABEL_PRESETS } from '@/shared/file-label-presets';
import { FileLabelSidebar } from './FileLabelSidebar';

vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({}),
  ViewerContextMenu: () => null,
}));

it('keeps a continuous drop target across row gaps and the expanded All Labels divider', () => {
  const labels = [...FILE_LABEL_PRESETS, { name: '封面样例', color: '#56a3b1' }]
    .map((label, index) => ({ ...label, id: index + 1, enabled: 1, sortOrder: index }));
  const onReorder = vi.fn();
  const list = {
    closest: () => null,
    contains: (node: unknown) => node === list,
    ownerDocument: { elementFromPoint: (x: number) => x < 260 ? list : null },
  };
  const view = create(
    <FileLabelSidebar libraryId={42} labels={labels} activeLabelId={8} onReorder={onReorder}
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
