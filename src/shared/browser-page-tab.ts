export const BROWSER_PAGE_TAB = 'embedded-browser:page-tab'

/** A page-created guest already exists in Chromium. The workspace only places its tab. */
export type BrowserPageTabEvent =
  | { type: 'open'; tabId: string; sourceTabId: string; url: string; background: boolean }
  | { type: 'close'; tabId: string }
