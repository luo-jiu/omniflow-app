export interface BrowserHistoryCursor {
  visitedAt: number;
  id: number;
}

export interface BrowserHistoryRow extends BrowserHistoryCursor {
  url: string;
  domain: string;
  title: string;
  /** Locally decoded PNG pixels from the visited page. */
  iconUrl: string;
}

export interface BrowserAddressSuggestion extends Pick<BrowserHistoryRow, 'url' | 'title' | 'iconUrl'> {
  /** Identifies this selection in the workspace session that requested it. */
  removeToken: string;
}

export type BrowserHistoryRange = 'hour' | 'today' | 'all';
export type BrowserHistoryChange = 'session' | 'visits';
export interface BrowserHistoryQuery { query?: string; cursor?: BrowserHistoryCursor | null }
export interface BrowserHistoryPage { rows: BrowserHistoryRow[]; nextCursor: BrowserHistoryCursor | null }
export interface BrowserHistoryBridge {
  suggest(query: string): Promise<BrowserAddressSuggestion[]>;
  removeSuggestion(token: string): Promise<number>;
  list(query?: BrowserHistoryQuery): Promise<BrowserHistoryPage>;
  remove(id: number): Promise<number>;
  previewClear(range: BrowserHistoryRange): Promise<{ token: string; count: number }>;
  clear(token: string): Promise<number>;
  onChanged(listener: (reason: BrowserHistoryChange) => void): () => void;
  onOpen(listener: (tabId: string) => void): () => void;
}
