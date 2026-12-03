import type { BrowserAddressPopupRect } from '@/shared/browser-address-popup';

const themeProperties = [
  '--app-bg-popover', '--app-text', '--app-text-secondary', '--app-border-strong', '--app-radius-small',
  '--app-radius-medium', '--app-hover-bg', '--app-control-selected-bg', '--app-shadow',
  '--app-scrollbar-thumb', '--app-scrollbar-thumb-hover', '--app-scrollbar-track',
];

function projectTheme(field: HTMLInputElement, target: Document) {
  const source = field.ownerDocument;
  const owner = source.defaultView!;
  const update = () => {
    const appearance = owner.getComputedStyle(field);
    const root = target.documentElement;
    for (const name of themeProperties) root.style.setProperty(name, appearance.getPropertyValue(name));
    root.style.fontFamily = appearance.fontFamily;
    root.style.colorScheme = appearance.colorScheme;
    root.lang = source.documentElement.lang;
    root.dir = source.documentElement.dir;
  };
  update();
  const observer = new owner.MutationObserver(update);
  observer.observe(source.documentElement, { attributes: true });
  observer.observe(source.body, { attributes: true });
  return () => observer.disconnect();
}

/** A detached tab's React tree still belongs to the registered workspace opener. */
export function openAddressPopup(field: HTMLInputElement, tabId: string, dismiss: () => void) {
  const bridge = window.electronEmbeddedBrowser?.addressPopup;
  const ticket = bridge?.prepare(tabId);
  if (!bridge || !ticket) return null;
  let target: Document | undefined;
  try {
    const child = window.open('about:blank', ticket);
    if (child && !child.closed) target = child.document;
  } catch {
    // A tab move or session change can revoke the window during creation.
  }
  if (!target?.body) {
    bridge.close(ticket);
    return null;
  }
  target.documentElement.dataset.browserAddressPopup = '';
  target.documentElement.style.background = 'transparent';
  target.body.style.cssText = 'background: transparent; overflow: hidden; margin: 0; height: 100vh';
  const stopTheme = projectTheme(field, target);
  const outside = (event: PointerEvent) => {
    if (event.target === target.body || event.target === target.documentElement) dismiss();
  };
  target.addEventListener('pointerdown', outside);
  const unsubscribe = bridge.onClosed(closed => { if (closed === ticket) dismiss(); });
  return {
    target,
    place: (rect: BrowserAddressPopupRect) => bridge.place(ticket, rect),
    close() {
      unsubscribe();
      stopTheme();
      target.removeEventListener('pointerdown', outside);
      bridge.close(ticket);
    },
  };
}

export function measureAddressPopup(field: HTMLInputElement, container: Element, count: number) {
  const owner = field.ownerDocument.defaultView!;
  const anchor = field.getBoundingClientRect();
  const area = container.getBoundingClientRect();
  const centered = field.dataset.browserAddressField === 'new-tab';
  const narrow = !centered && anchor.width < 360;
  const x = narrow ? area.left + 7 : anchor.left;
  const y = anchor.bottom + 4;
  const width = narrow ? Math.max(0, area.width - 14) : anchor.width;
  const bottom = centered ? Math.min(area.bottom, owner.innerHeight) : owner.innerHeight;
  const height = Math.max(0, Math.min(count * 32 + 8, owner.innerHeight * 0.32, 292, bottom - y - 7));
  const list = { x, y, width, height };
  // Leave clear pixels for the popover shadow, without covering the field above it.
  const left = Math.max(0, x - 8), top = Math.max(0, y - 3);
  const frame = { x: left, y: top,
    width: Math.min(owner.innerWidth, x + width + 8) - left,
    height: Math.min(owner.innerHeight, y + height + 9) - top };
  return { list, frame };
}
