import { afterEach, expect, it, vi } from 'vitest';
import type { TransferHit } from '@/shared/workspace-file-transfer';
import { beginWorkspaceTabGesture, type WorkspaceTabGestureHost } from './workspace-tab-gesture';

afterEach(() => vi.unstubAllGlobals());

function runPress({ browser = false, singleAuxiliary = false, grabX = 40, grabY = 15, width = 80, inset = 92 } = {}) {
  const rect = { left: 0, top: 20, width: 300, height: 30 };
  const rail = {
    dataset: { workspaceTabRail: browser ? 'browser' : '' }, children: [], scrollLeft: 0, getBoundingClientRect: () => rect,
    querySelector: () => null, querySelectorAll: () => [{ dataset: { workspaceTabId: 'page' } }],
  };
  const tab = {
    dataset: { workspaceTabId: 'page' }, nextElementSibling: null,
    getBoundingClientRect: () => ({ ...rect, width }), closest: () => rail,
  };
  const capture = Object.assign(new EventTarget(), {
    setPointerCapture: vi.fn(), hasPointerCapture: () => false,
  });
  const control = vi.fn();
  const win = Object.assign(new EventTarget(), {
    screenX: 0, screenY: 0, outerWidth: 400, outerHeight: 300,
    electronWorkspaceTabWindows: { control },
    document: { documentElement: capture, querySelector: () => rail },
    requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(), setTimeout,
  });
  vi.stubGlobal('window', win);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  const main = { id: singleAuxiliary ? 'source' : 'main', window: win as unknown as Window };
  const moveTab = vi.fn();
  const style = { overflowX: '' };
  const measure = vi.fn(() => ({ left: inset, top: style.overflowX === 'hidden' ? 4 : 10, width: 36, height: 28 }));
  const childRail = { style, querySelector: () => moveTab.mock.lastCall?.[1] === 'carrier' ? { getBoundingClientRect: measure } : null };
  const child = { document: { querySelector: () => childRail } } as unknown as Window;
  const open = vi.fn(() => ({ id: 'carrier', window: child }));
  let hit: TransferHit = 'peer';
  const host: WorkspaceTabGestureHost = {
    windows: () => [main], begin: vi.fn(), finish: vi.fn(), moveTab,
    open, peer: browser ? undefined : {
      preview: async () => hit, drop: async () => hit === 'peer' ? 'accepted' : hit, clear: vi.fn(),
    },
  };
  const input = (x: number, y: number) => ({
    pointerId: 1, buttons: 1, button: 0, pointerType: 'mouse', screenX: x, screenY: y, clientX: x, clientY: y,
  });
  const event = { ...input(grabX, rect.top + grabY), target: { closest: () => tab } } as unknown as PointerEvent;
  const cancel = beginWorkspaceTabGesture(event, 'page', main.id, host);
  const dispatch = (type: string, x: number, y: number) =>
    win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), input(x, y)));
  return { moveTab, open, control, measure, style, cancel, dispatch, setHit(value: TransferHit) { hit = value; } };
}

it.each([
  { inset: 92, width: 174, grabX: 87, grabY: 14 },
  { inset: 16, width: 36, grabX: 13, grabY: 7 },
])('keeps the original tab grab point over a new browser window with $inset px of leading chrome', options => {
  const { dispatch, control, measure, style } = runPress({ browser: true, ...options });
  const dx = options.inset + options.grabX;
  const dy = 4 + options.grabY;
  dispatch('pointermove', 300, 132);
  expect(control).toHaveBeenNthCalledWith(1, 'carrier', 'move', { x: 300 - dx, y: 132 - dy });
  expect(control).toHaveBeenNthCalledWith(2, 'carrier', 'show-passive', undefined);
  expect(style.overflowX).toBe('');
  dispatch('pointermove', -250, 110);
  expect(control).toHaveBeenLastCalledWith('carrier', 'move', { x: -250 - dx, y: 110 - dy });
  dispatch('pointerup', -250, 110);
  expect(control).toHaveBeenLastCalledWith('carrier', 'drop', { x: -250, y: 110 });
  expect(measure).toHaveBeenCalledTimes(1);
});

it('remeasures the browser target after docking and tearing off again without releasing', () => {
  const { dispatch, control, measure, open, cancel } = runPress({ browser: true });
  dispatch('pointermove', 210, 150);
  dispatch('pointermove', 56, 36);
  measure.mockReturnValue({ left: 14, top: 5, width: 174, height: 28 });
  dispatch('pointermove', 210, 150);
  expect(open).toHaveBeenCalledTimes(1);
  expect(control).toHaveBeenCalledWith('carrier', 'move', { x: 210 - 14 - 40, y: 150 - 5 - 15 });
  cancel();
});

it('moves an existing single-tab window by the pointer delta and restores it on cancellation', () => {
  const { dispatch, control, open, cancel } = runPress({ browser: true, singleAuxiliary: true });
  dispatch('pointermove', 240, 130);
  expect(open).not.toHaveBeenCalled();
  expect(control).toHaveBeenCalledWith('source', 'move', { x: 200, y: 95 });
  cancel();
  expect(control).toHaveBeenCalledWith('source', 'move', { x: 0, y: 0 });
});

it.each([false, true])('docks at the latest local point after leaving a peer, even if released before IPC (immediate=%s)', async immediate => {
  const drag = runPress();
  drag.dispatch('pointermove', 600, 140);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(drag.moveTab).toHaveBeenLastCalledWith('page', 'carrier', null);
  drag.setHit('local');
  drag.dispatch('pointermove', 40, 35);
  if (immediate) drag.dispatch('pointerup', 40, 35);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(drag.moveTab).toHaveBeenLastCalledWith('page', 'main', null);
  drag.cancel();
});

it('does not merge into a local rail occluded by another workspace window', async () => {
  const drag = runPress();
  drag.setHit('outside');
  drag.dispatch('pointermove', 600, 140);
  // The file rail still starts 2px inside the window, below the native controls.
  expect(drag.control).toHaveBeenCalledWith('carrier', 'move', { x: 558, y: 105 });
  expect(drag.measure).not.toHaveBeenCalled();
  drag.dispatch('pointermove', 40, 35);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(drag.moveTab).toHaveBeenLastCalledWith('page', 'carrier', null);
  drag.cancel();
});
