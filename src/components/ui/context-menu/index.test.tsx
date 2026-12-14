import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@douyinfe/semi-ui', () => ({
  Divider: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
  Popover: ({ children, content, onVisibleChange, position, style, visible: controlled }: {
    children: React.ReactNode;
    content: React.ReactNode;
    onVisibleChange?: (visible: boolean) => void;
    position?: string;
    style?: React.CSSProperties;
    visible?: boolean;
  }) => {
    const [visible, setVisible] = React.useState(false);
    const change = (next: boolean) => { setVisible(next); onVisibleChange?.(next); };
    return <div data-popover data-position={position} style={style} onMouseEnter={() => change(true)} onMouseLeave={() => change(false)}>
      {children}{(controlled ?? visible) ? content : null}
    </div>;
  },
}));

import ContextMenu, { type ContextMenuItem } from './index';

describe('ContextMenu accessibility and existing activation', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    vi.stubGlobal('window', { requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn() });
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function render(items: ContextMenuItem[], props: Partial<React.ComponentProps<typeof ContextMenu>> = {}) {
    act(() => { renderer = TestRenderer.create(<ContextMenu items={items} {...props} />); });
    return renderer!;
  }

  function role(name: string) {
    return renderer!.root.findAll(node => typeof node.type === 'string' && node.props.role === name);
  }

  function click(node: TestRenderer.ReactTestInstance) {
    const stopPropagation = vi.fn();
    act(() => node.props.onClick({ stopPropagation }));
    expect(stopPropagation).toHaveBeenCalledOnce();
  }

  it('exposes the named menu, items and separator without decorative icon names', () => {
    render([
      { key: 'heading', type: 'title', label: '文件操作' },
      { key: 'open', label: '打开', icon: <img alt="folder-icon" /> },
      { key: 'separator', type: 'divider' },
      { key: 'delete', label: '删除', danger: true },
    ], { title: '文件菜单' });
    expect(role('menu')).toHaveLength(1);
    expect(role('menu')[0].props['aria-label']).toBe('文件菜单');
    expect(role('menuitem')).toHaveLength(2);
    expect(role('separator')).toHaveLength(1);
    expect(renderer!.root.findByProps({ className: 'menu-item-icon' }).props['aria-hidden']).toBe('true');
    expect(role('menuitem')[0].props['aria-haspopup']).toBeUndefined();
    expect(role('menuitem')[0].props['aria-expanded']).toBeUndefined();
  });

  it('keeps leaf activation and completion with the original data owner', () => {
    const data = { nodeId: 12 };
    const events: unknown[] = [];
    render([{ key: 'delete', label: '删除', onClick: value => events.push(value) }], {
      data, onItemClick: () => events.push('closed'),
    });
    click(role('menuitem')[0]);
    expect(events).toEqual([data, 'closed']);
  });

  it('projects disabled state and neither activates nor closes a disabled choice', () => {
    const onClick = vi.fn();
    const onItemClick = vi.fn();
    render([{ key: 'disabled', label: '不可用', disabled: true, onClick,
      children: [{ key: 'child', label: '子项' }] }], { onItemClick });
    const item = role('menuitem')[0];
    expect(item.props['aria-disabled']).toBe(true);
    expect(item.props['aria-expanded']).toBe(false);
    expect(renderer!.root.findAllByProps({ 'data-popover': true })).toHaveLength(0);
    click(item);
    expect(onClick).not.toHaveBeenCalled();
    expect(onItemClick).not.toHaveBeenCalled();
  });

  it('mirrors actual hover visibility and associates each submenu with its trigger', () => {
    const parentClick = vi.fn();
    const childClick = vi.fn();
    const onItemClick = vi.fn();
    render([{ key: 'more', label: '更多', onClick: parentClick, icon: <img src="closed" alt="" />, expandedIcon: <img src="open" alt="" />,
      children: [{ key: 'properties', label: '属性', onClick: childClick }] }], { onItemClick });
    let trigger = role('menuitem')[0];
    expect(trigger.props['aria-haspopup']).toBe('menu');
    expect(trigger.props['aria-expanded']).toBe(false);
    expect(trigger.findByType('img').props.src).toBe('closed');
    expect(trigger.props['aria-controls']).toBeUndefined();
    // Hover remains owned by Popover; no new shortcut or keyboard activation is advertised.
    expect(trigger.props.onKeyDown).toBeUndefined();
    expect(trigger.props['aria-keyshortcuts']).toBeUndefined();
    click(trigger);
    expect(parentClick).not.toHaveBeenCalled();
    expect(onItemClick).not.toHaveBeenCalled();

    const popover = renderer!.root.findByProps({ 'data-popover': true });
    act(() => popover.props.onMouseEnter());
    trigger = role('menuitem')[0];
    expect(trigger.props['aria-expanded']).toBe(true);
    expect(trigger.findByType('img').props.src).toBe('open');
    const submenu = role('menu')[1];
    expect(trigger.props['aria-controls']).toBe(submenu.props.id);
    expect(submenu.props['aria-labelledby']).toBe(trigger.props.id);
    expect(submenu.props['aria-label']).toBeUndefined();
    click(role('menuitem')[1]);
    expect(childClick).toHaveBeenCalledOnce();
    expect(onItemClick).toHaveBeenCalledOnce();

    act(() => popover.props.onMouseLeave());
    expect(role('menu')).toHaveLength(1);
    expect(role('menuitem')[0].props['aria-expanded']).toBe(false);
    expect(role('menuitem')[0].findByType('img').props.src).toBe('closed');
    expect(role('menuitem')[0].props['aria-controls']).toBeUndefined();
  });

  it('places a submenu inside the window containing its trigger', () => {
    let measure!: FrameRequestCallback;
    const host = {
      innerWidth: 400, innerHeight: 500,
      requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => { measure = callback; return 1; }),
      cancelAnimationFrame: vi.fn(),
    };
    const items: ContextMenuItem[] = [{ key: 'folder', label: '文件夹', children: [{ key: 'page', label: '书签' }] }];
    act(() => {
      renderer = TestRenderer.create(<ContextMenu items={items} />, { createNodeMock: () => ({
        ownerDocument: { defaultView: host },
        getBoundingClientRect: () => ({ left: 320, right: 380, top: 360, bottom: 390 }),
      }) });
    });
    const popover = renderer!.root.findByProps({ 'data-popover': true });
    act(() => popover.props.onMouseEnter());
    expect(host.requestAnimationFrame).toHaveBeenCalledOnce();
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    act(() => measure(0));
    expect(popover.props['data-position']).toBe('leftBottom');
  });

  it('anchors each nested bookmark flyout to its own folder', () => {
    render([{ key: 'outer', label: 'Outer', children: [{ key: 'inner', label: 'Inner', children: [
      { key: 'page', label: 'Page' },
    ] }] }], { anchorSubmenus: true });
    const folderAnchors = new Set<string>();
    for (let depth = 0; depth < 2; depth++) {
      const popover = renderer!.root.findAllByProps({ 'data-popover': true })[depth];
      const anchor = popover.props.style.positionAnchor;
      expect(anchor).toMatch(/^--submenu-/);
      expect(popover.findAll(node => typeof node.type === 'string' && node.props.style?.anchorName === anchor)).toHaveLength(1);
      folderAnchors.add(anchor);
      act(() => role('menuitem')[depth].props.onMouseEnter());
    }
    expect(folderAnchors.size).toBe(2);
  });

  it('keeps the bookmark branch across a gap, a diagonal crossing and a native context menu', () => {
    vi.useFakeTimers();
    render([
      { key: 'a', label: 'A', children: [{ key: 'first', label: 'First' }] },
      { key: 'b', label: 'B', children: [{ key: 'second', label: 'Second' }] },
      { key: 'leaf', label: 'Page' },
    ], { anchorSubmenus: true });
    const [a, b, leaf] = role('menuitem');
    act(() => b.props.onMouseEnter());
    act(() => {
      b.props.onMouseLeave();
      a.props.onMouseEnter();
      vi.advanceTimersByTime(80);
      a.props.onMouseLeave();
      vi.advanceTimersByTime(500);
    });
    expect(b.props['aria-expanded']).toBe(true);
    expect(role('menu')[1].props['aria-labelledby']).toBe(b.props.id);

    act(() => {
      leaf.props.onMouseEnter();
      role('menu')[0].props.onContextMenuCapture();
      vi.advanceTimersByTime(500);
    });
    expect(b.props['aria-expanded']).toBe(true);

    act(() => { a.props.onMouseEnter(); vi.advanceTimersByTime(500); });
    expect(b.props['aria-expanded']).toBe(false);
    expect(a.props['aria-expanded']).toBe(true);
    expect(role('menu')[1].props['aria-labelledby']).toBe(a.props.id);
    act(() => { leaf.props.onMouseEnter(); vi.advanceTimersByTime(500); });
    expect(role('menu')).toHaveLength(1);
  });

  it('preserves a custom render wrapper as the activation owner', () => {
    const directClick = vi.fn();
    const wrapperClick = vi.fn();
    const onItemClick = vi.fn();
    render([{ key: 'custom', label: '书签', onClick: directClick,
      render: content => <span data-custom-item onClick={wrapperClick}>{content}</span> }], { onItemClick });
    click(role('menuitem')[0]);
    expect(directClick).not.toHaveBeenCalled();
    expect(onItemClick).not.toHaveBeenCalled();
    act(() => renderer!.root.findByProps({ 'data-custom-item': true }).props.onClick());
    expect(wrapperClick).toHaveBeenCalledOnce();
  });
});
