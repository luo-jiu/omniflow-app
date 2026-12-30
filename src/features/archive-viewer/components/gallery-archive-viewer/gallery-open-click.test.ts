import type { MouseEvent as ReactMouseEvent } from 'react';
import { expect, it, vi } from 'vitest';
import { guardGalleryOpen } from './gallery-open-click';

function openAlbum(detail = 1) {
  let slot = 9;
  const doc = Object.assign(new EventTarget(), {
    closest: () => ({ getAttribute: () => 'node:' + slot }),
  });
  guardGalleryOpen({ detail, button: 0, currentTarget: { ownerDocument: doc } } as unknown as ReactMouseEvent, 9);
  return (type: string, count: number, tab = 9) => {
    slot = tab;
    return doc.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { detail: count, button: 0 }));
  };
}

it('consumes only the second half of a double-click entering the album', () => {
  const send = openAlbum();
  expect(send('mousedown', 2)).toBe(false);
  expect(send('click', 2)).toBe(false);
  expect(send('dblclick', 2)).toBe(false);
  expect(send('click', 2)).toBe(true);
});

it('leaves keyboard activation, other panes and subsequent mouse gestures alone', () => {
  expect(openAlbum(0)('click', 2)).toBe(true);
  expect(openAlbum()('click', 2, 10)).toBe(true);
  const send = openAlbum();
  expect(send('mousedown', 1)).toBe(true);
  expect(send('click', 2)).toBe(true);
  vi.useFakeTimers();
  try {
    const later = openAlbum();
    vi.advanceTimersByTime(1100);
    expect(later('click', 2)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
