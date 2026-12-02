import { create, act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import { FileLabelPickerDialog, type FileLabelPickerView } from './FileLabelPickerDialog';

vi.mock('@douyinfe/semi-ui', () => ({
  ColorPicker: Object.assign(
    ({ value, onChange }: { value: { hex: string }; onChange: (color: { hex: string }) => void }) =>
      <input aria-label="HEX" value={value.hex} onChange={event => onChange({ hex: event.target.value })} />,
    { colorStringToValue: (hex: string) => ({ hex }) },
  ),
}));

vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ children, title, okText, cancelText, onOk, onCancel }: {
    children: ReactNode; title: ReactNode; okText: string; cancelText: string; onOk: () => void; onCancel: () => void;
  }) => <section data-confirm-label={okText} data-cancel-label={cancelText}>
    <header>{title}</header>
    {children}
    <button type="button" onClick={onOk}>提交</button>
    <button type="button" onClick={onCancel}>关闭</button>
  </section>,
}));

const view: FileLabelPickerView = {
  count: 2,
  presets: [{ id: 9, name: '红色', color: '#e34d59', enabled: true, state: 'some' }],
  entries: [
    { id: 15, name: '停用的标签', color: '#b0a1ac', enabled: false, state: 'all' },
    { id: 19, name: '待整理', color: '#35966a', enabled: true, state: 'none' },
  ],
  keyword: '',
  pageIndex: 0,
  hasMore: true,
  draft: { desired: {}, customName: '', customColor: '#3886d8', creating: false },
};

describe('FileLabelPickerDialog', () => {
  it('changes picker labels in place and applies the same draft with original file and tag names', () => {
    const done = vi.fn();
    const props: FileLabelPickerView = {
      ...view,
      count: 1,
      targetName: '原始画页.png',
      pageIndex: 1,
      presets: [
        { ...view.presets[0], id: -1, presetKey: 'red' },
        { ...view.presets[0], id: 9, presetKey: 'orange', name: '小橙子' },
      ],
      error: { key: 'tags.filePicker.saveFailed', requestId: 'tags-42' },
    };
    const render = (locale: AppLocale) => <I18nProvider locale={locale}>
      <FileLabelPickerDialog props={props} onResolve={done} onCancel={vi.fn()} />
    </I18nProvider>;
    const picker = create(render('zh-CN'));
    const input = (label: string) => picker.root.find(node => node.type === 'input' && node.props['aria-label'] === label);
    const button = (name: string) => picker.root.find(node => node.type === 'button' &&
      (node.props['aria-label'] === name || node.props.children === name ||
        Array.isArray(node.props.children) && node.props.children.includes(name)));
    const check = (heading: string, apply: string, cancel: string, page: string, error: RegExp) => {
      expect(picker.root.findByType('header').findByType('span').props.title).toBe(heading);
      expect(picker.root.findByType('section').props).toMatchObject({ 'data-confirm-label': apply, 'data-cancel-label': cancel });
      expect(picker.root.findByProps({ className: 'pager' }).findByType('span').props.children).toBe(page);
      expect(picker.root.findByProps({ role: 'alert' }).props.children).toMatch(error);
    };
    check('标签 · 原始画页.png', '应用', '取消', '第 2 页', /无法保存文件标签.*tags-42/);
    act(() => button('红色').props.onClick());
    act(() => button('新建标签').props.onClick());
    act(() => input('新标签名称').props.onChange({ target: { value: '归档草稿' } }));
    act(() => input('搜索标签').props.onChange({ target: { value: '原关键词' } }));

    act(() => picker.update(render('en-US')));
    check('Tags · 原始画页.png', 'Apply', 'Cancel', 'Page 2', /Couldn't save file tags.*Request ID: tags-42/);
    expect(button('Red').props['aria-checked']).toBe(true);
    expect(button('小橙子').props['aria-checked']).toBe('mixed');
    expect(button('Previous page').props.disabled).toBe(false);
    expect(button('Next page').props.disabled).toBe(false);
    expect(input('New tag name').props.value).toBe('归档草稿');
    expect(input('Search tags').props.value).toBe('原关键词');
    act(() => button('小橙子').props.onClick());
    act(() => button('提交').props.onClick());
    expect(done).toHaveBeenCalledWith({
      type: 'confirm',
      draft: { ...props.draft, desired: { '-1': true, 9: true }, customName: '归档草稿', creating: true },
    });
    act(() => picker.unmount());
  });

  it('turns a partly applied tag into an explicit add and retains the delta across pages', () => {
    const done = vi.fn();
    const picker = create(<FileLabelPickerDialog props={view} onResolve={done} onCancel={vi.fn()} />);
    const readRed = () => picker.root.find(node => node.type === 'button' && node.props['aria-label'] === '红色');
    expect(readRed().props['aria-checked']).toBe('mixed');
    act(() => readRed().props.onClick());
    expect(readRed().props['aria-checked']).toBe(true);
    expect(picker.root.findAll(node => node.type === 'button' && node.props['aria-label'] === '待整理')).toHaveLength(0);
    act(() => picker.root.find(node => node.type === 'button' && node.props['aria-expanded'] === false).props.onClick());
    expect(picker.root.findAll(node => node.type === 'button' && node.props['aria-label'] === '待整理')).toHaveLength(1);
    act(() => picker.root.find(node => node.type === 'button' && node.props.children === '下一页').props.onClick());
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith({
      type: 'browse', keyword: '', page: 'next', draft: { ...view.draft, desired: { 9: true } },
    });
  });

  it('allows removing a bound disabled tag without turning it back on', () => {
    const done = vi.fn();
    const picker = create(<FileLabelPickerDialog props={view} onResolve={done} onCancel={vi.fn()} />);
    const readDisabled = () => picker.root.find(node => node.type === 'button' && node.props['aria-label'] === '停用的标签');
    expect(readDisabled().props.disabled).toBe(false);
    act(() => readDisabled().props.onClick());
    expect(readDisabled().props.disabled).toBe(true);
    act(() => picker.root.find(node => node.type === 'button' && node.props.children === '提交').props.onClick());
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith({
      type: 'confirm', draft: { ...view.draft, desired: { 15: false } },
    });
  });

  it('shows the filename in the heading and searches without dropping staged choices', () => {
    const done = vi.fn();
    const picker = create(<FileLabelPickerDialog props={{ ...view, count: 1, targetName: 'original.html' }} onResolve={done} onCancel={vi.fn()} />);
    expect(picker.root.findByType('header').findByType('span').props.title).toBe('标签 · original.html');
    act(() => picker.root.find(node => node.type === 'button' && node.props['aria-label'] === '红色').props.onClick());
    act(() => picker.root.find(node => node.type === 'input' && node.props.type === 'search').props.onChange({ target: { value: '待整理' } }));
    act(() => picker.root.findByType('form').props.onSubmit({ preventDefault: vi.fn() }));
    expect(done).toHaveBeenCalledWith({
      type: 'browse', keyword: '待整理', page: 'search', draft: { ...view.draft, desired: { 9: true } },
    });
  });

  it('keeps the selected color in the draft after collapsing the editor', () => {
    const done = vi.fn();
    const cancel = vi.fn();
    const picker = create(<FileLabelPickerDialog props={{ ...view, count: 0, draft: { ...view.draft, creating: true } }}
      onResolve={done} onCancel={cancel} />);
    const input = (label: string) => picker.root.find(node => node.type === 'input' && node.props['aria-label'] === label);
    const trigger = () => picker.root.find(node => node.type === 'button' && node.props['aria-label'] === '新标签颜色');

    act(() => input('新标签名称').props.onChange({ target: { value: '归档检查' } }));
    act(() => trigger().props.onClick());
    expect(trigger().props['aria-expanded']).toBe(true);
    act(() => input('HEX').props.onChange({ target: { value: '#a2b3c4' } }));
    act(() => input('HEX').props.onChange({ target: { value: '#foo' } }));
    expect(input('HEX').props.value).toBe('#A2B3C4');

    const panel = picker.root.find(node => node.type === 'div' && node.props['data-color-picker-open'] === true);
    const stopPropagation = vi.fn();
    act(() => panel.props.onKeyDown({ key: 'Escape', nativeEvent: {}, preventDefault: vi.fn(), stopPropagation }));
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
    expect(trigger().props['aria-expanded']).toBe(false);
    act(() => picker.root.find(node => node.type === 'button' && node.props.children === '提交').props.onClick());
    expect(done).toHaveBeenCalledWith({
      type: 'confirm', draft: { ...view.draft, creating: true, customName: '归档检查', customColor: '#A2B3C4' },
    });
  });
});
