import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { BrowserAddressSuggestions } from './BrowserAddressSuggestions';

const row = { title: 'Fixture article', url: 'https://fixture.invalid/read', iconUrl: '', removeToken: 'first' };

it.each(['zh-CN', 'en-US'] as const)('keeps removal separate from activation and labels the URL in %s', locale => {
  const choose = vi.fn(), remove = vi.fn(), dismiss = vi.fn();
  const props = { id: 'recent', input: { current: null }, selected: 0, reservedCount: 0, onChoose: choose, onRemove: remove, onDismiss: dismiss };
  const list = (item: typeof row) => <I18nProvider locale={locale}>
    <BrowserAddressSuggestions {...props} rows={[item]} />
  </I18nProvider>;
  const view = create(list(row));
  try {
    const option = view.root.findByProps({ role: 'option' });
    const parent = option.parent!;
    const button = parent.findByProps({ className: 'address-suggestion-remove' });
    expect(button.parent).toBe(parent);
    expect(button.props['aria-label']).toContain(locale === 'zh-CN' ? '所有访问记录' : 'all visits');
    expect(button.props['aria-label']).toContain(row.url);
    const preventDefault = vi.fn(), stopPropagation = vi.fn();
    parent.props.onPointerDown({ button: 0, preventDefault });
    parent.props.onMouseDown({ button: 0, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
    button.props.onClick({ stopPropagation });
    expect(remove).toHaveBeenCalledWith(row);
    expect(choose).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalledOnce();
    // A new visit can refresh the same URL between pointerdown and click.
    act(() => view.update(list({ ...row, removeToken: 'later-visit' })));
    expect(view.root.findByProps({ className: 'address-suggestion-remove' })).not.toBe(button);
    option.props.onClick();
    expect(choose).toHaveBeenCalledWith(row.url);
  } finally { act(() => view.unmount()); }
});

it('keeps the shortcut on the same-document option when the visual list is in a native window', () => {
  const view = create(<BrowserAddressSuggestions id="recent" nativeTab="tab-1" input={{ current: null }}
    rows={[row]} selected={0} reservedCount={0} onChoose={vi.fn()} onRemove={vi.fn()} onDismiss={vi.fn()} />);
  try {
    expect(view.root.findByProps({ role: 'option' }).props).toMatchObject({
      id: 'recent-0', 'aria-selected': true, 'aria-keyshortcuts': 'Shift+Delete',
    });
    expect(view.root.findAllByProps({ className: 'address-suggestion-remove' })).toHaveLength(0);
  } finally { act(() => view.unmount()); }
});
