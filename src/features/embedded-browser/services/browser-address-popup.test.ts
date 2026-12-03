import { afterEach, expect, it, vi } from 'vitest';
import { measureAddressPopup, openAddressPopup } from './browser-address-popup';

function measure(windowWidth: number, windowHeight: number, fieldWidth: number, kind: 'toolbar' | 'new-tab', bottom = 75) {
  const field = {
    dataset: { browserAddressField: kind },
    ownerDocument: { defaultView: { innerWidth: windowWidth, innerHeight: windowHeight } },
    getBoundingClientRect: () => ({ left: 83, bottom, width: fieldWidth }),
  } as unknown as HTMLInputElement;
  const area = { getBoundingClientRect: () => ({ left: 0, width: windowWidth, bottom: windowHeight - 20 }) } as Element;
  return measureAddressPopup(field, area, 8);
}

it('aligns a wide popup to its pill and keeps four clear pixels and space for its shadow', () => {
  const { list, frame } = measure(1280, 800, 759, 'toolbar');
  expect(list).toEqual({ x: 83, y: 79, width: 759, height: 256 });
  expect(frame).toEqual({ x: 75, y: 76, width: 775, height: 268 });
});

it('uses the detached toolbar width at 450px and keeps the native frame inside its parent', () => {
  const { list, frame } = measure(450, 480, 186, 'toolbar');
  expect(list).toMatchObject({ x: 7, width: 436 });
  expect(frame).toMatchObject({ x: 0, width: 450 });
});

it('aligns the new-tab list with its input and leaves room for scrolling near the bottom', () => {
  const { list } = measure(450, 400, 270, 'new-tab', 270);
  expect(list).toEqual({ x: 83, y: 274, width: 270, height: 99 });
});

afterEach(() => { vi.unstubAllGlobals(); });

it('only opens a prepared blank child and releases an unused ticket when the child cannot open', () => {
  const prepare = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce('popup-ticket');
  const close = vi.fn(), open = vi.fn(() => null);
  vi.stubGlobal('window', { open, electronEmbeddedBrowser: { addressPopup: { prepare, close } } });
  expect(openAddressPopup({} as HTMLInputElement, 'tab1', vi.fn())).toBeNull();
  expect(open).not.toHaveBeenCalled();
  expect(openAddressPopup({} as HTMLInputElement, 'tab1', vi.fn())).toBeNull();
  expect(open).toHaveBeenCalledWith('about:blank', 'popup-ticket');
  expect(close).toHaveBeenCalledWith('popup-ticket');
});
