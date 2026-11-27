import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import PdfPageJump from './pdf-page-jump';

function mountPageJump() {
  const props = { page: 8, total: 80, active: true, onJump: vi.fn() };
  const trigger = { focus: vi.fn() };
  const input = {
    value: '', focus: vi.fn(), select: vi.fn(), setCustomValidity: vi.fn(), reportValidity: vi.fn(),
  };
  const renderer = TestRenderer.create(<PdfPageJump {...props} />, {
    createNodeMock: ({ type }) => type === 'input' ? input : trigger,
  });
  return { renderer, props, trigger, input };
}

describe('PDF page jump', () => {
  it('edits in place and submits only an in-range page', () => {
    const { renderer, props, trigger, input } = mountPageJump();
    const controls = renderer.root;
    expect(controls.findAllByType('input')).toHaveLength(0);

    act(() => controls.findByType('button').props.onClick());
    expect(controls.findByType('input').props.defaultValue).toBe(8);
    expect(input.focus).toHaveBeenCalledOnce();
    expect(input.select).toHaveBeenCalledOnce();

    const submit = controls.findByType('form').props.onSubmit;
    const event = { preventDefault: vi.fn() };
    for (const value of ['', '0', '81', '1.5', '1e1']) {
      input.value = value;
      act(() => submit(event));
    }
    expect(input.reportValidity).toHaveBeenCalledTimes(5);
    expect(props.onJump).not.toHaveBeenCalled();

    input.value = ' 60 ';
    act(() => controls.findByType('input').props.onChange({ currentTarget: input }));
    expect(input.setCustomValidity).toHaveBeenLastCalledWith('');
    expect(props.onJump).not.toHaveBeenCalled();
    act(() => submit(event));
    expect(props.onJump.mock.calls).toEqual([[60]]);
    expect(controls.findAllByType('input')).toHaveLength(0);
    expect(trigger.focus).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });

  it('discards an edit on Escape, blur or tab switch without navigating', () => {
    const { renderer, props, trigger } = mountPageJump();
    const controls = renderer.root;
    const open = () => act(() => controls.findByType('button').props.onClick());

    open();
    act(() => controls.findByType('input').props.onKeyDown({
      key: 'Escape', nativeEvent: {}, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    }));
    expect(controls.findAllByType('input')).toHaveLength(0);
    expect(trigger.focus).toHaveBeenCalledOnce();

    open();
    act(() => controls.findByType('input').props.onBlur());
    expect(controls.findAllByType('input')).toHaveLength(0);
    expect(trigger.focus).toHaveBeenCalledOnce();

    open();
    act(() => renderer.update(<PdfPageJump {...props} active={false} />));
    act(() => renderer.update(<PdfPageJump {...props} />));
    expect(controls.findAllByType('input')).toHaveLength(0);
    expect(props.onJump).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});
