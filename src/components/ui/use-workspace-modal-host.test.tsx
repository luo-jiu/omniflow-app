import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import { useWorkspaceModalHost } from './use-workspace-modal-host';

it('mounts editors in their own window and dismisses the active layer on Escape', () => {
  const editorElement = { querySelector: vi.fn().mockReturnValue(null) };
  const overlay = {};
  const owner = Object.assign(new EventTarget(), {
    getElementById: (id: string) => id === 'app-overlay-root' ? overlay : null,
    querySelector: () => editorElement,
  });
  const host = { document: owner } as unknown as Window;
  const onCancel = vi.fn();
  let props!: ReturnType<typeof useWorkspaceModalHost>;
  function Editor({ visible, closeOnEsc }: { visible: boolean; closeOnEsc: boolean }) {
    props = useWorkspaceModalHost(visible, onCancel, closeOnEsc);
    return null;
  }
  const app = (visible: boolean, closeOnEsc: boolean) => (
    <ViewerInputContext.Provider value={{ window: host, windowId: 'aux', focused: true }}>
      <Editor visible={visible} closeOnEsc={closeOnEsc} />
    </ViewerInputContext.Provider>
  );
  const keyDown = (key: string, path: object[] = [editorElement, owner]) => owner.dispatchEvent(
    Object.assign(new Event('keydown', { cancelable: true }), { key, composedPath: () => path }),
  );
  let renderer!: ReturnType<typeof create>;
  act(() => { renderer = create(app(true, true)); });
  expect(props.getPopupContainer?.()).toBe(overlay);
  expect(props.closeOnEsc).toBe(false);
  editorElement.querySelector.mockReturnValueOnce({});
  keyDown('Escape');
  keyDown('Escape', [overlay, owner]);
  keyDown('Enter');
  expect(onCancel).not.toHaveBeenCalled();
  expect(keyDown('Escape')).toBe(false);
  expect(onCancel).toHaveBeenCalledTimes(1);
  act(() => renderer.update(app(true, false)));
  keyDown('Escape');
  act(() => renderer.update(app(false, true)));
  keyDown('Escape');
  act(() => renderer.unmount());
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it('keeps normal main-window Escape and handles a collapsed select that would consume it', () => {
  const editorElement = { querySelector: () => null };
  const owner = Object.assign(new EventTarget(), {
    querySelector: () => editorElement,
    closest: vi.fn().mockReturnValue(null),
  });
  vi.stubGlobal('window', { document: owner });
  const onCancel = vi.fn();
  let props!: ReturnType<typeof useWorkspaceModalHost>;
  function Editor() {
    props = useWorkspaceModalHost(true, onCancel);
    return null;
  }
  let renderer!: ReturnType<typeof create>;
  try {
    act(() => { renderer = create(<Editor />); });
    expect(props.getPopupContainer).toBeUndefined();
    expect(props.closeOnEsc).toBe(true);
    const pressEscape = () => owner.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), {
      key: 'Escape', composedPath: () => [editorElement, owner],
    }));
    expect(pressEscape()).toBe(true);
    owner.closest.mockReturnValue({});
    expect(pressEscape()).toBe(false);
    expect(onCancel).toHaveBeenCalledTimes(1);
  } finally {
    act(() => renderer.unmount());
    vi.unstubAllGlobals();
  }
});

it('focuses a detached detail dialog without an autofocus button and returns focus to the opener', async () => {
  const body = {};
  const editor = { querySelector: () => null };
  const opener = { isConnected: true, focus: vi.fn() };
  const dialog = {
    isConnected: true,
    contains: (element: unknown) => element === dialog,
    focus: vi.fn(),
  };
  const owner = Object.assign(new EventTarget(), {
    activeElement: opener as object,
    body,
    querySelector: (selector: string) => selector.endsWith('[role="dialog"]') ? dialog : editor,
  });
  dialog.focus.mockImplementation(() => { owner.activeElement = dialog; });
  const onCancel = vi.fn();
  function Detail({ visible }: { visible: boolean }) {
    const { modalRender } = useWorkspaceModalHost(visible, onCancel, true, owner as unknown as Document);
    return visible && modalRender ? modalRender(<div role="dialog"><button>×</button></div>) : null;
  }
  let renderer!: ReturnType<typeof create>;
  act(() => { renderer = create(<Detail visible />); });
  expect(renderer.root.findByProps({ role: 'dialog' }).props.tabIndex).toBe(-1);
  expect(owner.activeElement).toBe(dialog);
  owner.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), {
    key: 'Escape', composedPath: () => [dialog, editor, owner],
  }));
  expect(onCancel).toHaveBeenCalledOnce();
  act(() => renderer.update(<Detail visible={false} />));
  dialog.isConnected = false;
  owner.activeElement = body;
  await Promise.resolve();
  expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true });
  act(() => renderer.unmount());
});
