import { expect, it, vi } from 'vitest';
import { trackToolScrollPositions } from './tool-scroll-positions';

it('restores nested offsets after Chromium detaches the pane and forgets removed elements or a deliberate return to zero', () => {
  const scroller = () => ({
    scrollTop: 0, scrollLeft: 0, visible: true,
    getClientRects() { return this.visible ? [{}] : []; },
  });
  const page = scroller();
  const fragments = scroller();
  const elements = new Set([page, fragments]);
  const root = {
    isConnected: true,
    contains: (node: ReturnType<typeof scroller>) => elements.has(node),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  };
  const tracker = trackToolScrollPositions(root as unknown as HTMLElement);
  const [event, notify, capture] = root.addEventListener.mock.calls[0];
  expect([event, capture]).toEqual(['scroll', true]);
  const scroll = (target: ReturnType<typeof scroller>, top: number, left = 0) => {
    target.scrollTop = top;
    target.scrollLeft = left;
    notify({ target });
  };

  scroll(page, 47);
  scroll(fragments, 218, 16);
  fragments.visible = false;
  scroll(fragments, 0);
  root.isConnected = false;
  scroll(page, 0);
  root.isConnected = true;
  fragments.visible = true;
  tracker.restore();
  expect([page.scrollTop, fragments.scrollTop, fragments.scrollLeft]).toEqual([47, 218, 16]);

  scroll(page, 0); // The user scrolled back to the top while the page was visible.
  elements.delete(fragments);
  const replacement = scroller();
  elements.add(replacement);
  fragments.scrollTop = 0;
  tracker.restore();
  expect([page.scrollTop, fragments.scrollTop, replacement.scrollTop]).toEqual([0, 0, 0]);
  tracker.dispose();
  expect(root.removeEventListener).toHaveBeenCalledWith('scroll', notify, true);
});
