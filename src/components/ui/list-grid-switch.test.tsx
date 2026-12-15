import { act, create } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { APP_LOCALES, getTranslator } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import { ListGridSwitch, type ListGridMode } from './list-grid-switch';

describe('ListGridSwitch', () => {
  it.each(APP_LOCALES)('keeps tooltips and accessible names in sync with the active locale (%s)', locale => {
    const t = getTranslator(locale);
    const onChange = vi.fn();
    const render = (mode: ListGridMode, disabled = false) => (
      <I18nProvider locale={locale}>
        <ListGridSwitch label="Layout" mode={mode} disabled={disabled} onChange={onChange} />
      </I18nProvider>
    );
    const renderer = create(render('list'));
    const group = renderer.root.find(node => typeof node.type === 'string' && node.props.role === 'group');
    expect(group.props['aria-label']).toBe('Layout');
    const buttons = group.findAllByType('button');
    expect(buttons).toHaveLength(2);
    const [list, grid] = buttons;
    const labels = [t('common.view.list'), t('common.view.compactGrid')];
    expect(labels[0]).not.toBe(labels[1]);
    buttons.forEach(({ props }, index) => expect(props).toMatchObject({
      type: 'button', 'aria-label': labels[index], title: labels[index], disabled: false,
    }));

    const pressed = () => buttons.map(button => button.props['aria-pressed']);
    act(() => grid.props.onClick());
    expect(pressed()).toEqual([true, false]);
    act(() => renderer.update(render('grid')));
    expect(pressed()).toEqual([false, true]);
    act(() => list.props.onClick());
    expect(onChange.mock.calls).toEqual([['grid'], ['list']]);
    act(() => renderer.update(render('list', true)));
    expect(pressed()).toEqual([true, false]);
    expect(buttons.map(button => button.props.disabled)).toEqual([true, true]);
  });
});
