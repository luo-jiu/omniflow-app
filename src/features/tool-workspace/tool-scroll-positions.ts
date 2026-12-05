// Chromium resets nested scroll containers when their ancestor is detached.
// Keep the offsets on their actual elements so a different playlist or tool
// never inherits the previously visible list's position.
export function trackToolScrollPositions(container: HTMLElement) {
  const positions = new Map<HTMLElement, { top: number; left: number }>();
  const prune = () => {
    for (const element of positions.keys()) {
      if (!container.contains(element)) positions.delete(element);
    }
  };
  const record = (event: Event) => {
    const element = event.target as HTMLElement;
    if (!container.isConnected || typeof element.scrollTop !== 'number') return;
    const top = element.scrollTop;
    const left = element.scrollLeft;
    if (!top && !left) {
      if (element.getClientRects().length) positions.delete(element);
      return;
    }
    if (!positions.has(element)) prune();
    positions.set(element, { top, left });
  };
  container.addEventListener('scroll', record, true);
  return {
    restore() {
      prune();
      for (const [element, offset] of positions) {
        if (element.getClientRects().length) {
          element.scrollTop = offset.top;
          element.scrollLeft = offset.left;
        }
      }
    },
    dispose() { container.removeEventListener('scroll', record, true); },
  };
}
