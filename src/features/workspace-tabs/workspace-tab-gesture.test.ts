import { afterEach, expect, it, vi } from 'vitest';
import type { TransferHit } from '@/shared/workspace-file-transfer';
import { beginWorkspaceTabGesture, type WorkspaceTabGestureHost } from './workspace-tab-gesture';

afterEach(() => vi.unstubAllGlobals());

function runPress() {
  const rect = { left: 0, top: 20, width: 300, height: 30 };
  const rail = {
    dataset: { workspaceTabRail: '' }, children: [], scrollLeft: 0, getBoundingClientRect: () => rect,
    querySelector: () => null, querySelectorAll: () => [],
  };
  const tab = {
    dataset: { workspaceTabId: 'page' }, nextElementSibling: null,
    getBoundingClientRect: () => ({ ...rect, width: 80 }), closest: () => rail,
  };
  const capture = Object.assign(new EventTarget(), {
    setPointerCapture: vi.fn(), hasPointerCapture: () => false,
  });
  const win = Object.assign(new EventTarget(), {
    screenX: 0, screenY: 0, outerWidth: 400, outerHeight: 300,
    document: { documentElement: capture, querySelector: () => rail },
    requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn(), setTimeout,
  });
  vi.stubGlobal('window', win);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  const main = { id: 'main', window: win as unknown as Window };
  const moveTab = vi.fn();
  let hit: TransferHit = 'peer';
  const host: WorkspaceTabGestureHost = {
    windows: () => [main], begin: vi.fn(), finish: vi.fn(), moveTab,
    open: () => ({ id: 'carrier', window: main.window }), peer: {
      preview: async () => hit, drop: async () => hit === 'peer' ? 'accepted' : hit, clear: vi.fn(),
    },
  };
  const input = (x: number, y: number) => ({
    pointerId: 1, buttons: 1, button: 0, pointerType: 'mouse', screenX: x, screenY: y, clientX: x,
  });
  const event = { ...input(40, 35), target: { closest: () => tab } } as unknown as PointerEvent;
  const cancel = beginWorkspaceTabGesture(event, 'page', 'main', host);
  const dispatch = (type: string, x: number, y: number) =>
    win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), input(x, y)));
  return { moveTab, cancel, dispatch, setHit(value: TransferHit) { hit = value; } };
}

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
  drag.dispatch('pointermove', 40, 35);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(drag.moveTab).toHaveBeenLastCalledWith('page', 'carrier', null);
  drag.cancel();
});
