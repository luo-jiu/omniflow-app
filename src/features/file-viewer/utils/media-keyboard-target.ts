const VIEWER_INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  'summary',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="menuitem"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="switch"]',
  '[tabindex]',
].join(',');

// Adopted viewer nodes may still have their original document's prototypes.
export function keyboardTargetElement(target: EventTarget | null): HTMLElement | null {
  const element = target as HTMLElement | null;
  return element?.nodeType === 1 && typeof element.closest === 'function' ? element : null;
}

export function isTextEditingKeyboardTarget(target: EventTarget | null): boolean {
  const element = keyboardTargetElement(target);
  if (!element) return false;
  const tagName = element.tagName.toLowerCase();
  return (
    element.isContentEditable
    || tagName === 'input'
    || tagName === 'textarea'
    || tagName === 'select'
  );
}

export function isViewerInteractiveKeyboardTarget(
  target: EventTarget | null,
  viewerRoot: HTMLElement | null,
): boolean {
  const element = keyboardTargetElement(target);
  if (!element || !viewerRoot?.contains(element)) {
    return false;
  }
  const interactiveTarget = element.closest(VIEWER_INTERACTIVE_SELECTOR);
  return Boolean(
    interactiveTarget
    && viewerRoot.contains(interactiveTarget)
    && interactiveTarget.getAttribute('tabindex') !== '-1',
  );
}

export function releaseExternalKeyboardFocus(
  target: EventTarget | null,
  viewerRoot: HTMLElement | null,
) {
  const element = keyboardTargetElement(target);
  if (element && !viewerRoot?.contains(element)) element.blur?.();
}
