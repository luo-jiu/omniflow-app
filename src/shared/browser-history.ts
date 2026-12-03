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

export type BrowserAddressSuggestion = Pick<BrowserHistoryRow, 'url' | 'title' | 'iconUrl'>;

export type BrowserHistoryRange = 'hour' | 'today' | 'all';
export type BrowserHistoryChange = 'session' | 'visits';
export interface BrowserHistoryQuery { query?: string; cursor?: BrowserHistoryCursor | null }
export interface BrowserHistoryPage { rows: BrowserHistoryRow[]; nextCursor: BrowserHistoryCursor | null }
export interface BrowserHistoryBridge {
  suggest(query: string): Promise<BrowserAddressSuggestion[]>;
  list(query?: BrowserHistoryQuery): Promise<BrowserHistoryPage>;
  remove(id: number): Promise<number>;
  previewClear(range: BrowserHistoryRange): Promise<{ token: string; count: number }>;
  clear(token: string): Promise<number>;
  onChanged(listener: (reason: BrowserHistoryChange) => void): () => void;
  onOpen(listener: (tabId: string) => void): () => void;
}
