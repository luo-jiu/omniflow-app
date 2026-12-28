import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { openBrowserToolbarMenu, openNativeMenu } from '@/service/overlay/native-menu.api';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { useWorkspaceIdle } from './useWorkspaceIdle';

const idleDelay = 5_000;
let view: TestRenderer.ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  const win = Object.assign(new EventTarget(), {
    performance: { now: Date.now }, setTimeout, clearTimeout, getComputedStyle: () => ({ visibility: 'visible' }),
  });
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    querySelector: vi.fn(),
    querySelectorAll: vi.fn().mockReturnValue([]),
    activeElement: { matches: vi.fn() },
  });
  const host = { ownerDocument: doc } as unknown as HTMLElement;
  const rendered = vi.fn();
  function Probe({ enabled }: { enabled: boolean }) {
    const idle = useWorkspaceIdle(host, enabled);
    rendered(idle);
    return <div data-idle={idle} />;
  }
  const render = (enabled: boolean, workspaceWindowId?: string) => (
    <LibraryWorkspaceControlsContext.Provider value={{ workspaceWindowId }}>
      <Probe enabled={enabled} />
    </LibraryWorkspaceControlsContext.Provider>
  );
  act(() => { view = TestRenderer.create(render(true)); });
  return {
    doc, rendered,
    idle: () => view.root.findByType('div').props['data-idle'],
    enable: (enabled: boolean) => act(() => view.update(render(enabled))),
    moveTo: (id: string) => act(() => view.update(render(true, id))),
    fire: (type: string, pointerId = 1) => act(() => {
      win.dispatchEvent(Object.assign(new Event(type), { pointerId }));
    }),
    wait: (ms = idleDelay) => act(() => { vi.advanceTimersByTime(ms); }),
  };
}

it('waits five seconds after the last activity and wakes without rendering on every move', () => {
  const { idle, rendered, wait, fire } = setup();
  wait(2000);
  for (let i = 0; i < 100; i++) fire('pointermove');
  wait(idleDelay - 1);
  expect(idle()).toBe(false);
  expect(rendered).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(1);
  wait(1);
  for (const event of ['wheel', 'keydown', 'pointermove', 'focusin']) {
    expect(idle()).toBe(true);
    fire(event);
    expect(idle()).toBe(false);
    wait();
  }
});

it('keeps controls visible during a seek, a second touch, native drag and lost mouse-up', () => {
  const { idle, wait, fire } = setup();
  wait();
  fire('pointerdown');
  fire('pointerdown', 2);
  fire('pointerup', 1);
  wait(6000);
  expect(idle()).toBe(false);
  fire('dragstart');
  fire('pointercancel', 2);
  wait(6000);
  expect(idle()).toBe(false);
  fire('dragend');
  wait();
  expect(idle()).toBe(true);
  fire('pointerdown');
  fire('blur');
  wait();
  expect(idle()).toBe(true);
  fire('focus');
  expect(idle()).toBe(false);
});

it('keeps keyboard and edit focus, open menus and dialogs visible, ignoring parked panels', () => {
  const { doc, idle, wait, fire } = setup();
  doc.activeElement.matches.mockImplementation((selector: string) => selector.includes(':focus-visible'));
  wait();
  expect(idle()).toBe(false);
  doc.activeElement.matches.mockImplementation((selector: string) => selector.includes('textarea'));
  wait();
  expect(idle()).toBe(false);
  doc.activeElement.matches.mockReturnValue(false);
  for (const match of [':popover-open', '[aria-expanded="true"]']) {
    doc.querySelector.mockImplementation((selector: string) => selector.includes(match));
    wait();
    expect(idle()).toBe(false);
  }
  doc.querySelector.mockReturnValue(null);
  doc.querySelectorAll.mockReturnValue([{ getClientRects: () => [1] }]);
  wait();
  expect(idle()).toBe(false);
  doc.querySelectorAll.mockReturnValue([{ getClientRects: () => [] }]);
  fire('focusout');
  wait();
  expect(idle()).toBe(true);
});

it.each(['main', 'child'])('pins native menus in %s until the final close, including bridge errors', async windowId => {
  const { idle, wait, fire, moveTo } = setup();
  if (windowId !== 'main') moveTo(windowId);
  const pending = [0, 1, 2].map(() => {
    let resolve!: (result: NativeDirectoryMenuResult) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<NativeDirectoryMenuResult>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
  });
  const open = vi.fn();
  for (const item of pending) open.mockReturnValueOnce(item.promise);
  vi.stubGlobal('window', { electronDirectoryMenu: { open } });
  const args = { x: 1, y: 2, iconTheme: 'outline' as const, items: [] };
  openNativeMenu({ ...args, workspaceWindowId: windowId === 'main' ? 'child' : 'main' });
  wait();
  expect(idle()).toBe(true);
  fire('pointerdown');
  act(() => {
    openNativeMenu(windowId === 'main' ? args : { ...args, workspaceWindowId: windowId });
    openNativeMenu({ ...args, workspaceWindowId: windowId });
  });
  expect(idle()).toBe(false);
  pending[1].resolve({ type: 'cancel' });
  await pending[1].promise;
  wait(7000);
  expect(idle()).toBe(false);
  pending[2].reject(new Error('closed'));
  await pending[2].promise.catch(() => {});
  wait(idleDelay - 1);
  expect(idle()).toBe(false);
  wait(1);
  expect(idle()).toBe(true);
  pending[0].resolve({ type: 'cancel' });
  await pending[0].promise;
});

it('follows an auxiliary window with an open menu and releases the old window on transfer', async () => {
  const { idle, wait, moveTo } = setup();
  let close!: (value: NativeDirectoryMenuResult) => void;
  const result = new Promise<NativeDirectoryMenuResult>(resolve => { close = resolve; });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { toolbarMenu: { open: () => result } } });
  openBrowserToolbarMenu({ x: 1, y: 2, workspaceWindowId: 'child' });
  wait();
  expect(idle()).toBe(true);
  moveTo('child');
  wait(6000);
  expect(idle()).toBe(false);
  moveTo('another-child');
  wait();
  expect(idle()).toBe(true);
  close({ type: 'cancel' });
  await result;
  expect(idle()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  moveTo('child');
  wait();
  expect(idle()).toBe(true);
});

it('disables immediately on pause, detaches window listeners and starts fresh on resume', () => {
  const { enable, idle, wait, fire } = setup();
  wait();
  expect(idle()).toBe(true);
  enable(false);
  fire('pointermove');
  expect(idle()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  enable(true);
  wait(idleDelay - 1);
  expect(idle()).toBe(false);
  wait(1);
  expect(idle()).toBe(true);
});
