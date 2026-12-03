import { expect, it, vi } from 'vitest';
import { bindWorkspaceSplitResize, SPLIT_GUTTER } from './workspace-split-resize';

function mountDivider() {
  let paint: (() => void) | undefined;
  const host = {
    requestAnimationFrame: vi.fn((callback: () => void) => { paint = callback; return 1; }),
    cancelAnimationFrame: () => { paint = undefined; },
  };
  const grid = {
    style: { gridTemplateColumns: '' },
    getBoundingClientRect: vi.fn(() => ({ width: 1000 + 3 * SPLIT_GUTTER })),
  };
  const divider = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: host }, setAttribute: vi.fn(),
    setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn(),
  });
  const commit = vi.fn();
  const dispose = bindWorkspaceSplitResize(grid as unknown as HTMLElement, divider as unknown as HTMLElement, 50, commit);
  const input = (type: string, x: number) => divider.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 1, button: 0, isPrimary: true, clientX: x,
  }));
  return { grid, host, commit, dispose, input, frame: () => paint?.() };
}

it('paints the latest small movement once per frame and commits the release position once', () => {
  const { grid, host, commit, input, frame } = mountDivider();
  input('pointerdown', 504);
  input('pointermove', 505);
  input('pointermove', 506);
  expect(host.requestAnimationFrame).toHaveBeenCalledTimes(1);
  frame();
  expect(grid.style.gridTemplateColumns).toContain('50.2fr');
  expect(commit).not.toHaveBeenCalled();
  input('pointermove', 507);
  input('pointerup', 508);
  input('lostpointercapture', 0);
  frame();
  expect(commit.mock.calls).toEqual([[50.4]]);
  expect(grid.style.gridTemplateColumns).toContain('50.4fr');
  expect(grid.getBoundingClientRect).toHaveBeenCalledTimes(1);
});

it.each(['pointercancel', 'lostpointercapture'])('settles at the last tracked position on %s', type => {
  const { input, commit } = mountDivider();
  input('pointerdown', 504);
  input('pointermove', 515);
  input(type, 0);
  input('pointerup', 725);
  expect(commit.mock.calls).toEqual([[51.1]]);
});

it('continues from the last settled width when grabbed again before a workspace render', () => {
  const { input, commit } = mountDivider();
  input('pointerdown', 500);
  input('pointerup', 550);
  input('pointerdown', 550);
  input('pointerup', 548);
  expect(commit.mock.calls).toEqual([[55], [54.8]]);
});

it('discards pending input when the split is removed', () => {
  const { grid, input, dispose, commit, frame } = mountDivider();
  const original = grid.style.gridTemplateColumns;
  input('pointerdown', 504);
  input('pointermove', 620);
  dispose();
  frame();
  input('pointerup', 620);
  expect(grid.style.gridTemplateColumns).toBe(original);
  expect(commit).not.toHaveBeenCalled();
});
