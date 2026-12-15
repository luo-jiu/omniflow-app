import { act, create, type ReactTestInstance } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { PageTabs } from './page-tabs';

const items = [['text', 'Text'], ['audio', 'Audio'], ['video', 'Video'], ['image', 'Image']] as const;
type Mode = (typeof items)[number][0];

function mountTabs(initial: Mode) {
  const onChange = vi.fn();
  const render = (value: Mode) => (
    <PageTabs label="Media" panelId="media-panel" items={items} value={value} onChange={onChange} />
  );
  const renderer = create(render(initial));
  const group = renderer.root.find(node => typeof node.type === 'string' && node.props.role === 'tablist');
  const tabs = () => group.findAll(node => node.type === 'button' && node.props.role === 'tab');
  const focus = vi.fn();
  function press(key: string) {
    const preventDefault = vi.fn();
    const buttons = tabs();
    const active = buttons.find(tab => tab.props.tabIndex === 0)!;
    const targets = buttons.map(tab => ({ focus: () => focus(tab.props.id) }));
    const currentTarget = { parentElement: { querySelectorAll: () => targets } };
    act(() => active.props.onKeyDown({ key, currentTarget, preventDefault }));
    return preventDefault;
  }
  return { group, tabs, onChange, focus, press, select: (value: Mode) => act(() => renderer.update(render(value))) };
}

function expectSelection(tabs: ReactTestInstance[], value: Mode) {
  expect(tabs).toHaveLength(items.length);
  items.forEach(([key, label], index) => {
    expect(tabs[index].children).toEqual([label]);
    expect(tabs[index].props).toMatchObject({
      type: 'button',
      id: `media-panel-tab-${key}`,
      'aria-controls': 'media-panel',
      'aria-selected': key === value,
      tabIndex: key === value ? 0 : -1,
    });
  });
}

describe('PageTabs', () => {
  it('keeps a single tab in the tab order and waits for its owner to accept a click', () => {
    const { group, tabs, onChange, select } = mountTabs('audio');
    expect(group.props['aria-label']).toBe('Media');
    expectSelection(tabs(), 'audio');
    act(() => tabs()[3].props.onClick());
    expect(onChange.mock.calls).toEqual([['image']]);
    expectSelection(tabs(), 'audio');
    select('image');
    expectSelection(tabs(), 'image');
  });

  it('moves focus and requests the same selection, wrapping at both ends', () => {
    const { tabs, press, focus, onChange, select } = mountTabs('image');
    for (const [key, next] of [
      ['ArrowRight', 'text'], ['ArrowLeft', 'image'], ['ArrowLeft', 'video'],
      ['Home', 'text'], ['ArrowRight', 'audio'], ['End', 'image'],
    ] as const) {
      expect(press(key)).toHaveBeenCalledOnce();
      expect(onChange.mock.calls).toEqual([[next]]);
      expect(focus.mock.calls).toEqual([[`media-panel-tab-${next}`]]);
      select(next);
      expectSelection(tabs(), next);
      focus.mockClear();
      onChange.mockClear();
    }
  });

  it('leaves Tab, native button activation and vertical arrows to the browser', () => {
    const { tabs, press, focus, onChange } = mountTabs('video');
    for (const key of ['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown']) {
      expect(press(key)).not.toHaveBeenCalled();
    }
    expect(focus).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expectSelection(tabs(), 'video');
  });
});
