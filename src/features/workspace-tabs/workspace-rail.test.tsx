import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import type { AppLocale } from '@/shared/i18n/locale';
import { I18nProvider } from '@/shared/i18n/react';
import { activateWorkspaceTab, beginWorkspaceSplit, moveWorkspaceTab, openWorkspaceContent, swapWorkspaceSplit } from './layout';
import { useWorkspaceTabWindows } from './use-workspace-tab-windows';
import { WorkspaceRail } from './WorkspaceWindowView';

const file: FileViewerTab = {
  id: 'note', libraryId: 3, nodeId: 10, fileUrl: 'file', fileName: '说明.md',
  fileType: 'text', loading: false, contentRevision: null,
};
const panel = { id: 'label:5', title: '封面', active: false, onActivate: vi.fn(), onClose: vi.fn() };
const other = { ...panel, id: 'settings', title: '设置' };
let view: ReactTestRenderer;
afterEach(() => {
  if (view) act(() => view.unmount());
  vi.unstubAllGlobals();
});

function renderRail({ pending = false, swapped = false, background = false, windowId = 'main' } = {}) {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  const onClose = vi.fn(), onSelect = vi.fn();
  function Harness() {
    const [ids, setIds] = React.useState([file.id, panel.id, other.id]);
    const close = (closed: string[]) => {
      onClose(closed);
      setIds(current => current.filter(id => !closed.includes(id)));
    };
    const owner = useWorkspaceTabWindows(ids, file.id, close, vi.fn());
    const { change } = owner;
    React.useLayoutEffect(() => {
      change(layout => {
        let next = moveWorkspaceTab(layout, file.id, windowId, null);
        next = beginWorkspaceSplit(next, windowId, file.id);
        if (!pending) next = openWorkspaceContent(next, windowId, panel.id);
        if (swapped) next = swapWorkspaceSplit(next, windowId, file.id);
        if (background) next = activateWorkspaceTab(next, windowId, other.id);
        return next;
      });
    }, [change]);
    return <WorkspaceRail owner={owner} windowId={windowId} files={ids.includes(file.id) ? [file] : []}
      panels={[panel, other].filter(item => ids.includes(item.id))}
      onCloseContents={close} onSelect={onSelect} onContextMenu={vi.fn()} />;
  }
  const render = (locale: AppLocale) => <I18nProvider locale={locale}><Harness /></I18nProvider>;
  act(() => { view = create(render('zh-CN')); });
  const buttons = () => view.root.findAll(node => node.type === 'button');
  const click = (label: string) => {
    const button = buttons().find(node => node.props['aria-label'] === label)!;
    const stopPropagation = vi.fn();
    act(() => {
      button.props.onPointerDown({ stopPropagation });
      button.props.onClick({ stopPropagation });
    });
    expect(stopPropagation).toHaveBeenCalledTimes(2);
  };
  const tab = (id: string) => view.root.findAll(node => node.type === 'div' && node.props['data-file-tab-id'] === id)[0];
  return { click, tab, onClose, onSelect, setLocale: (locale: AppLocale) => act(() => view.update(render(locale))) };
}

it.each([
  { windowId: 'main', swapped: false, target: '关闭左侧：说明.md', closed: file.id, survivor: panel.id },
  { windowId: 'aux', swapped: false, target: '关闭右侧：封面', closed: panel.id, survivor: file.id },
  { windowId: 'aux', swapped: true, target: '关闭右侧：说明.md', closed: file.id, survivor: panel.id },
])('closes just the named member in $windowId after swap=$swapped', ({ windowId, swapped, target, closed, survivor }) => {
  const { click, tab, onClose, onSelect } = renderRail({ windowId, swapped });
  click(target);
  expect(onClose.mock.calls).toEqual([[[closed]]]);
  expect(onSelect.mock.calls).toEqual([[survivor, windowId]]);
  expect(tab(survivor).props.role).toBe('button');
  expect(tab(closed)).toBeUndefined();
});

it('reclaims the row for Recent while leaving a docking target when the only tab is detached', () => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  function Harness({ detached }: { detached: boolean }) {
    const owner = useWorkspaceTabWindows([file.id], file.id, vi.fn(), vi.fn());
    const { change } = owner;
    React.useLayoutEffect(() => {
      change(layout => moveWorkspaceTab(layout, file.id, detached ? 'aux' : 'main', null));
    }, [change, detached]);
    return <WorkspaceRail owner={owner} windowId="main" files={[file]} panels={[]}
      onCloseContents={vi.fn()} onSelect={vi.fn()} onContextMenu={vi.fn()} />;
  }
  act(() => { view = create(<Harness detached />); });
  const target = view.root.findByProps({ 'data-workspace-tab-rail': '' });
  expect(target.props.style).toMatchObject({ position: 'absolute', pointerEvents: 'none', top: 'var(--workspace-toolbar-height, 38px)', height: 37 });
  expect(view.root.findAllByProps({ className: 'file-tabs-bar' })).toHaveLength(0);
  act(() => view.update(<Harness detached={false} />));
  expect(view.root.findAllByProps({ 'data-file-tab-id': file.id })).not.toHaveLength(0);
});

it('cancels an empty right picker without closing the left content', () => {
  const { click, tab, onClose } = renderRail({ pending: true });
  click('取消分屏');
  expect(onClose).not.toHaveBeenCalled();
  expect(tab(file.id).props.role).toBe('button');
});

it('keeps the raw split member name and closes the same tab after switching to English', () => {
  const { click, tab, onClose, onSelect, setLocale } = renderRail({ windowId: 'aux' });
  setLocale('en-US');
  click('Close right tab: 封面');
  expect(onClose.mock.calls).toEqual([[[panel.id]]]);
  expect(onSelect.mock.calls).toEqual([[file.id, 'aux']]);
  expect(tab(file.id).props.role).toBe('button');
});

it('places each close button immediately after its own visible name', () => {
  const { tab } = renderRail();
  const items = tab(file.id).findAll(node =>
    (node.type === 'span' && node.props['data-file-tab-name'] === true)
    || (node.type === 'button' && node.props.title));
  expect(items.map(item => item.props.title ?? item.props.children)).toEqual([
    '说明.md', '关闭左侧：说明.md', '封面', '关闭右侧：封面',
  ]);
});

it('preserves the current tab when a background split loses one member', () => {
  const { click, tab, onSelect } = renderRail({ background: true });
  click('关闭左侧：说明.md');
  expect(onSelect).not.toHaveBeenCalled();
  expect(tab(panel.id).props.role).toBe('button');
});

it('keeps the layout stable when browser tab metadata changes during a selection', () => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  const renders: Array<string | null> = [];
  function Harness({ titles }: { titles: string[] }) {
    const ids = titles.map((_, i) => String(i));
    const owner = useWorkspaceTabWindows(ids, '0', vi.fn(), vi.fn());
    renders.push(owner.layout.windows.main.activeId);
    return <button onClick={() => owner.change(layout => activateWorkspaceTab(layout, 'main', '1'))} />;
  }
  act(() => { view = create(<Harness titles={['A', 'B']} />); });
  act(() => {
    view.root.findByType('button').props.onClick();
    view.update(<Harness titles={['A1', 'B1']} />);
  });
  expect(renders).toEqual(['0', '1']);
});
