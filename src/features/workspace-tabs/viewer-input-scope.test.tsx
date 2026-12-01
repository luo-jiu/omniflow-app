import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceViewerInputProvider } from './viewer-input-scope';
import { useViewerZoomShortcuts, type ViewerZoomAction } from '@/hooks/useViewerZoomShortcuts';

function Pair({ host, id, leftFocused, left, right }: {
  host: Window; id: string; leftFocused: boolean;
  left: (action: ViewerZoomAction) => void; right: (action: ViewerZoomAction) => void;
}) {
  function Pane({ change }: { change: (action: ViewerZoomAction) => void }) {
    useViewerZoomShortcuts(true, change);
    return null;
  }
  return <>
    <WorkspaceViewerInputProvider window={host} windowId={id} focused={leftFocused}><Pane change={left} /></WorkspaceViewerInputProvider>
    <WorkspaceViewerInputProvider window={host} windowId={id} focused={!leftFocused}><Pane change={right} /></WorkspaceViewerInputProvider>
  </>;
}

afterEach(() => vi.unstubAllGlobals());

it('sends native zoom to only the focused pane in the issuing window', () => {
  type Listener = Parameters<Window['electronAPI']['onViewerZoomShortcut']>[0];
  const listeners = new Set<Listener>();
  const main = { electronAPI: { onViewerZoomShortcut(listener: Listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  } } } as unknown as Window;
  const child = new EventTarget() as unknown as Window;
  vi.stubGlobal('window', main);
  const ml = vi.fn(), mr = vi.fn(), cl = vi.fn(), cr = vi.fn();
  const view = (left: boolean) => <>
    <Pair host={main} id="main" leftFocused left={ml} right={mr} />
    <Pair host={child} id="child" leftFocused={left} left={cl} right={cr} />
  </>;
  let root!: ReactTestRenderer;
  act(() => { root = create(view(false)); });
  try {
    for (const listener of listeners) listener({ action: 'zoom-in', workspaceWindowId: 'child' });
    expect(cr).toHaveBeenCalledWith('zoom-in');
    expect(cl).not.toHaveBeenCalled();
    expect(ml).not.toHaveBeenCalled();
    expect(mr).not.toHaveBeenCalled();
    act(() => root.update(view(true)));
    for (const listener of listeners) listener({ action: 'reset', workspaceWindowId: 'child' });
    for (const listener of listeners) listener({ action: 'zoom-out' });
    expect(cr).toHaveBeenCalledTimes(1);
    expect(cl).toHaveBeenCalledWith('reset');
    expect(ml).toHaveBeenCalledWith('zoom-out');
    expect(mr).not.toHaveBeenCalled();
  } finally { act(() => root.unmount()); }
  expect(listeners.size).toBe(0);
});

it('binds DOM shortcuts to the pane hosting window and removes listeners after moving it', () => {
  const main = new EventTarget() as unknown as Window;
  const child = new EventTarget() as unknown as Window;
  vi.stubGlobal('window', main);
  const left = vi.fn(), right = vi.fn();
  const press = (host: Window) => host.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { ctrlKey: true, key: '+' }));
  let root!: ReactTestRenderer;
  act(() => { root = create(<Pair host={main} id="main" leftFocused left={left} right={right} />); });
  try {
    press(child);
    expect(left).not.toHaveBeenCalled();
    press(main);
    expect(left).toHaveBeenCalledTimes(1);
    act(() => root.update(<Pair host={child} id="child" leftFocused={false} left={left} right={right} />));
    press(main);
    expect(left).toHaveBeenCalledTimes(1);
    expect(right).not.toHaveBeenCalled();
    press(child);
    expect(right).toHaveBeenCalledWith('zoom-in');
  } finally { act(() => root.unmount()); }
});
