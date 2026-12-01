import { describe, expect, it, vi } from 'vitest';
import { moveWorkspaceSurface } from './move-workspace-surface';

function fixture(playing: boolean) {
  const element = {
    currentTime: 12, paused: !playing, ended: false, autoplay: false, playbackRate: 1.5,
    play: vi.fn(async () => { element.paused = false; }), pause: vi.fn(() => { element.paused = true; }),
  };
  const source = {
    ownerDocument: {}, isConnected: true, parentElement: null, localName: 'div',
    querySelectorAll: () => [element],
  };
  const parent = {
    ownerDocument: {}, isConnected: true, moveBefore: vi.fn(),
    appendChild: vi.fn(() => { source.ownerDocument = parent.ownerDocument; element.paused = true; element.currentTime = 0; element.playbackRate = 1; }),
  };
  const move = () => moveWorkspaceSurface(parent as unknown as HTMLElement, source as unknown as HTMLElement);
  return { element, parent, source, move };
}

describe('workspace media handoff', () => {
  it('uses the same-document state-preserving move for a connected surface', () => {
    const { element, parent, source, move } = fixture(true);
    parent.ownerDocument = source.ownerDocument;
    move();
    expect(parent.moveBefore).toHaveBeenCalledWith(source, null);
    expect(parent.appendChild).not.toHaveBeenCalled();
    expect(element.play).not.toHaveBeenCalled();
  });
  it.each([true, false])('preserves the position, speed and playing=%s across documents', playing => {
    const { element, move } = fixture(playing);
    move();
    expect(element).toMatchObject({ currentTime: 12, playbackRate: 1.5, paused: !playing });
    expect(element.play).toHaveBeenCalledTimes(playing ? 1 : 0);
  });
});
