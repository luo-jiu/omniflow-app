export const ADDRESS_POPUP_PREPARE = 'embedded-browser:address-popup:prepare';
export const ADDRESS_POPUP_PLACE = 'embedded-browser:address-popup:place';
export const ADDRESS_POPUP_CLOSE = 'embedded-browser:address-popup:close';
export const ADDRESS_POPUP_CLOSED = 'embedded-browser:address-popup:closed';

/** Coordinates in CSS pixels of the window containing the address input. */
export interface BrowserAddressPopupRect { x: number; y: number; width: number; height: number }
export interface BrowserAddressPopupBridge {
  prepare(tabId: string): string | null;
  place(ticket: string, rect: BrowserAddressPopupRect): void;
  close(ticket: string): void;
  onClosed(listener: (ticket: string) => void): () => void;
}
