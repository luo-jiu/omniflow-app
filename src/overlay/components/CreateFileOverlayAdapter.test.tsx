import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateFileOverlayProps, OverlayStorageProvider } from '@/service/overlay/types';
import { I18nProvider } from '@/shared/i18n/react';

vi.mock('@douyinfe/semi-icons', () => ({
  IconChevronDownStroked: () => null,
  IconCrossStroked: () => null,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Input: (props: any) => <input {...props} />,
  Select: Object.assign(
    (props: any) => <select {...props} />,
    { Option: (props: any) => <option {...props} /> },
  ),
}));

import CreateNodeModal from '@/features/file-explorer/components/directory-tree/modals/CreateNodeModal';
import { CreateFileOverlayAdapter } from './CreateFileOverlayAdapter';

function provider(alias: string, healthStatus?: OverlayStorageProvider['healthStatus']): OverlayStorageProvider {
  return { alias, healthStatus, type: 'minio', endpoint: '', bucket: '', label: alias, useSSL: false };
}

describe('create file overlay form', () => {
  let renderer: TestRenderer.ReactTestRenderer;
  let props: CreateFileOverlayProps;
  let onResolve: ReturnType<typeof vi.fn>;
  let onCancel: ReturnType<typeof vi.fn>;
  let windowEvents: EventTarget;

  beforeEach(() => {
    windowEvents = new EventTarget();
    vi.stubGlobal('window', windowEvents);
    props = {
      initialName: 'notes.txt',
      initialStorageProvider: '',
      defaultProvider: 'default',
      providers: [provider('default', 'ok'), provider('other', 'unknown')],
      providerLoading: false,
    };
    onResolve = vi.fn();
    onCancel = vi.fn();
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    vi.unstubAllGlobals();
  });

  function render() {
    act(() => {
      renderer = TestRenderer.create(<CreateFileOverlayAdapter props={props} onResolve={onResolve} onCancel={onCancel} />);
    });
  }

  function update(nextProps: Partial<CreateFileOverlayProps>) {
    props = { ...props, ...nextProps };
    act(() => renderer.update(<CreateFileOverlayAdapter props={props} onResolve={onResolve} onCancel={onCancel} />));
  }

  function confirmButton() {
    return renderer.root.findAllByType('button').find(button => button.children.includes('确定'))!;
  }

  function pressEnter(isComposing = false) {
    const event = { key: 'Enter', nativeEvent: { isComposing }, preventDefault: vi.fn() };
    act(() => renderer.root.findByType('input').props.onKeyDown(event));
  }

  it.each([
    { providers: [provider('other', 'ok'), provider('default', 'ok')], expected: 'default' },
    { providers: [provider('default', 'error'), provider('other', 'ok')], expected: 'other' },
    { providers: [provider('unknown', 'unknown'), provider('default', 'error')], expected: 'default' },
    { providers: [provider('failed', 'error'), provider('unknown')], expected: 'unknown' },
    { providers: [provider('failed', 'error'), provider('also-failed', 'error')], expected: 'failed' },
  ])('selects $expected using health and default preference', ({ providers, expected }) => {
    props.providers = providers;
    render();
    expect(renderer.root.findByType('select').props.value).toBe(expected);
  });

  it('updates automatic provider selection without resetting the edited name', () => {
    props.providers = [provider('default', 'unknown'), provider('other', 'unknown')];
    render();
    act(() => renderer.root.findByType('input').props.onChange('edited.md'));
    update({
      initialName: 'stale snapshot.txt',
      providers: [provider('default', 'error'), provider('other', 'ok')],
    });
    expect(renderer.root.findByType('input').props.value).toBe('edited.md');
    expect(renderer.root.findByType('select').props.value).toBe('other');

    update({ providers: [provider('default', 'ok'), provider('other', 'ok')] });
    expect(renderer.root.findByType('select').props.value).toBe('other');
  });

  it('preserves a manual provider choice even when a different provider becomes healthy', () => {
    render();
    act(() => renderer.root.findByType('select').props.onChange('other'));
    update({ providers: [provider('default', 'ok'), provider('other', 'error')] });
    expect(renderer.root.findByType('select').props.value).toBe('other');
    expect(confirmButton().props.disabled).toBe(true);
    pressEnter();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('retains retry drafts and displays the creation error while health updates arrive', () => {
    props.initialName = 'retry.txt';
    props.initialStorageProvider = 'other';
    props.error = { key: 'files.create.failed' };
    props.providers = [provider('default', 'ok'), provider('other', 'error')];
    render();
    expect(renderer.root.findByProps({ role: 'alert' }).children).toEqual(['创建失败，请重试']);
    expect(renderer.root.findByType('select').props.value).toBe('other');
    expect(confirmButton().props.disabled).toBe(true);
    act(() => renderer.root.findByType('input').props.onChange('retry-edited.txt'));
    update({
      initialName: 'old.txt',
      initialStorageProvider: 'default',
      providers: [provider('default', 'ok'), provider('other', 'ok')],
    });
    pressEnter();
    expect(onResolve).toHaveBeenCalledWith({ type: 'confirm', name: 'retry-edited.txt', storageProvider: 'other' });
  });

  it.each([
    { label: 'loading', providerLoading: true, providers: [] },
    { label: 'offline', providerLoading: false, providers: [provider('Work', 'error')] },
    { label: 'missing list', providerLoading: false, providers: [] },
    { label: 'alias case changed', providerLoading: false, providers: [provider('work', 'ok')] },
  ])('only checks the original draft when the bucket is unavailable ($label)', ({ providerLoading, providers }) => {
    props = { ...props, initialStorageProvider: 'Work', canCheckResult: true, providerLoading, providers };
    render();
    expect(renderer.root.findByType('select').props.value).toBe('Work');
    expect(confirmButton().props.disabled).toBe(false);
    expect(confirmButton().props.title).toBeUndefined();
    act(() => renderer.root.findByType('input').props.onChange('other.txt'));
    expect(confirmButton().props.disabled).toBe(true);
    pressEnter();
    expect(onResolve).not.toHaveBeenCalled();
    act(() => renderer.root.findByType('input').props.onChange('notes.txt'));
    act(() => confirmButton().props.onClick());
    expect(onResolve).toHaveBeenCalledWith({ type: 'confirm', name: 'notes.txt', storageProvider: 'Work', checkOnly: true });
  });

  it('keeps a changed bucket behind the regular health check', () => {
    props = { ...props, initialStorageProvider: 'Work', canCheckResult: true, providers: [provider('work', 'unknown')] };
    render();
    act(() => renderer.root.findByType('select').props.onChange('work'));
    pressEnter();
    expect(onResolve).not.toHaveBeenCalled();
    update({ providers: [provider('work', 'ok')] });
    pressEnter();
    expect(onResolve).toHaveBeenCalledWith({ type: 'confirm', name: 'notes.txt', storageProvider: 'work' });
  });

  it.each([
    ['request.error.nameConflict', '同名', 'An item with this name already exists in this folder.'],
    ['files.create.resultUnknown', '尚未确认文件是否已创建', 'Couldn’t confirm creation.'],
    ['files.create.changed', '文件已创建，但无法确认当前状态', 'The file was created, but its current state couldn’t be verified.'],
  ] as const)('updates the %s alert in place while preserving the file name and bucket', (key, chinese, english) => {
    props.error = { key, requestId: 'create-test' };
    props.initialStorageProvider = 'other';
    props.providers[1].healthStatus = 'ok';
    const app = (locale: 'en-US' | 'zh-CN') => <I18nProvider locale={locale}>
      <CreateFileOverlayAdapter props={props} onResolve={onResolve} onCancel={onCancel} />
    </I18nProvider>;
    act(() => { renderer = TestRenderer.create(app('zh-CN')); });
    expect(renderer.root.findByProps({ role: 'alert' }).children.join(' ')).toContain(chinese);
    act(() => renderer.root.findByType('input').props.onChange('中文文件.md'));
    act(() => renderer.update(app('en-US')));
    expect(renderer.root.findByProps({ role: 'dialog' }).props['aria-label']).toBe('New file');
    expect(renderer.root.findByProps({ role: 'alert' }).children.join(' ')).toContain(english);
    expect(renderer.root.findByProps({ role: 'alert' }).children.join(' ')).toContain('create-test');
    expect(renderer.root.findByType('input').props.value).toBe('中文文件.md');
    expect(renderer.root.findByType('select').props.value).toBe('other');
    pressEnter();
    expect(onResolve).toHaveBeenCalledWith({ type: 'confirm', name: '中文文件.md', storageProvider: 'other' });
  });

  it.each([
    { label: 'empty name', initialName: '  ' },
    { label: 'provider loading', providerLoading: true },
    { label: 'unknown provider', providers: [provider('default', 'unknown')] },
    { label: 'failed provider', providers: [provider('default', 'error')] },
    { label: 'missing providers', providers: [] },
    { label: 'empty provider alias', providers: [provider('', 'ok')] },
    { label: 'removed retry provider', initialStorageProvider: 'removed' },
  ])('blocks both Enter and confirm with $label', (overrides) => {
    Object.assign(props, overrides);
    render();
    expect(confirmButton().props.disabled).toBe(true);
    pressEnter();
    act(() => confirmButton().props.onClick());
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('blocks both submission routes while the controlled form is loading', () => {
    act(() => {
      renderer = TestRenderer.create(
        <CreateNodeModal
          visible
          loading
          name="notes.txt"
          providers={props.providers}
          selectedProvider="default"
          onNameChange={vi.fn()}
          onConfirm={onResolve}
          onCancel={onCancel}
        />,
      );
    });
    expect(confirmButton().props.disabled).toBe(true);
    pressEnter();
    act(() => confirmButton().props.onClick());
    expect(onResolve).not.toHaveBeenCalled();
  });

  it('ignores IME confirmation and settles only once across repeated submit and cancel events', () => {
    render();
    pressEnter(true);
    expect(onResolve).not.toHaveBeenCalled();
    pressEnter();
    act(() => {
      confirmButton().props.onClick();
      renderer.root.findByProps({ 'aria-label': '关闭' }).props.onClick();
    });
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({ type: 'confirm', name: 'notes.txt', storageProvider: 'default' });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels on Escape once and removes the listener when the form unmounts', () => {
    render();
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
    act(() => { windowEvents.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(true);
    act(() => renderer.root.findByProps({ 'aria-label': '关闭' }).props.onClick());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onResolve).not.toHaveBeenCalled();

    onCancel.mockClear();
    act(() => renderer.unmount());
    const afterUnmount = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
    windowEvents.dispatchEvent(afterUnmount);
    expect(afterUnmount.defaultPrevented).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
