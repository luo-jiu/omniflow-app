export const APP_OVERLAY_ROOT_ID = 'app-overlay-root';

export function getDocumentPopupContainer(ownerDocument: Document): HTMLElement {
  return ownerDocument.getElementById(APP_OVERLAY_ROOT_ID)
    ?? ownerDocument.getElementById('root')
    ?? ownerDocument.body;
}

export function getAppPopupContainer(): HTMLElement {
  return getDocumentPopupContainer(document);
}
