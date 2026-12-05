import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { workspaceLibraryId } from '@/shared/workspace-library-route';
import { Input } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import type { BrowserHistoryBridge, BrowserHistoryCursor, BrowserHistoryRow } from '@/shared/browser-history';
import { getDateTimeFormatter } from '@/shared/i18n';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { BrowserSettingsLoadError } from '../components/BrowserSettingsLoadError';
import { useBrowserSettingsI18n } from '../useBrowserSettingsI18n';
import { useBrowserWindowFeedback } from '../browser-window-feedback';
import { browserHistory, onBrowserHistoryChanged } from './browser-history.api';
import { HistorySurface } from './browser-history-styles';
import ClearHistoryDialog from './ClearHistoryDialog';

interface HistoryProps {
  tabId: string;
  active: boolean;
  onOpenUrl: (url: string) => void;
  onNewTab: () => void;
}

type Page = Awaited<ReturnType<BrowserHistoryBridge['list']>>;

export default function BrowserHistoryPage({ libraryId, ...props }: HistoryProps & { libraryId: number }) {
  const [session, setSession] = useState(0);
  useLayoutEffect(() => {
    const reset = () => setSession(value => value + 1);
    const off = onBrowserHistoryChanged(reason => { if (reason === 'session') reset(); });
    // Local sign-out starts closing the workspace before the native notification returns.
    const unregister = registerAuthSessionRuntime({ dispose: reset });
    return () => { off?.(); unregister(); };
  }, []);
  // The opener hash can change before React commits the new workspace, including its detached portals.
  if (workspaceLibraryId(window.location.href) !== libraryId) return null;
  return <HistoryContents key={session} {...props} />;
}

function groupByDay(rows: BrowserHistoryRow[]) {
  const groups: { day: string; rows: BrowserHistoryRow[] }[] = [];
  for (const row of rows) {
    const day = new Date(row.visitedAt).toDateString();
    if (day !== groups[groups.length - 1]?.day) groups.push({ day, rows: [] });
    groups[groups.length - 1].rows.push(row);
  }
  return groups;
}

function readableAddress(url: string) {
  try { return decodeURI(url); } catch { return url; }
}

function HistoryContents({ tabId, active, onOpenUrl, onNewTab }: HistoryProps) {
  const { t, locale, feedbackText } = useBrowserSettingsI18n();
  const feedback = useBrowserWindowFeedback();
  const [search, setSearch] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [cursors, setCursors] = useState<BrowserHistoryCursor[]>([]);
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);
  const [clearDialog, setClearDialog] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const [calendar, setCalendar] = useState(() => new Date());
  const surface = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const cursor = cursors[cursors.length - 1] ?? null;
  const query = search.trim();
  const time = getDateTimeFormatter(locale, { hour: '2-digit', minute: '2-digit' });
  const date = getDateTimeFormatter(locale, { dateStyle: 'long' });
  const yesterday = new Date(calendar);
  yesterday.setDate(yesterday.getDate() - 1);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const updateDate = () => {
      const now = new Date();
      setCalendar(now);
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(() => { refresh(n => n + 1); updateDate(); }, midnight.getTime() - now.getTime());
    };
    updateDate();
    return () => clearTimeout(timer);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    // Coalesce title/favicon updates and concurrent visits across workspaces.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onBrowserHistoryChanged(reason => {
      if (reason === 'visits' && !timer) timer = setTimeout(() => {
        timer = undefined;
        refresh(n => n + 1);
      }, 80);
    });
    return () => { off?.(); clearTimeout(timer); };
  }, [active]);

  useEffect(() => {
    if (!query) { setCommittedQuery(''); return; }
    const timer = setTimeout(() => setCommittedQuery(query), 150);
    return () => clearTimeout(timer);
  }, [query]);

  useLayoutEffect(() => {
    if (!active || query !== committedQuery) return;
    let current = true;
    async function load() {
      try {
        const result = await browserHistory().list({ query, cursor });
        if (!current) return;
        setFailed(false);
        if (cursor && !result.rows.length) { setCursors([]); setPage(null); return; }
        setPage(result);
      } catch {
        if (current) { setFailed(true); setPage(null); }
      }
    }
    // Keep the old page mounted while refreshing the same search and cursor.
    void load();
    return () => { current = false; };
  }, [active, query, committedQuery, cursor, revision]);

  useLayoutEffect(() => {
    if (!active) { setClearDialog(false); return; }
    surface.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [active]);
  useEffect(() => {
    const owner = surface.current?.ownerDocument;
    if (!active || !owner || clearDialog) return;
    const find = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          (!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'f') return;
      const target = event.target as Element | null;
      if (target?.closest?.('[role="dialog"]')) return;
      if (target && target !== owner.body && !surface.current?.contains(target)) return;
      const input = surface.current?.querySelector('input');
      input?.focus({ preventScroll: true });
      input?.select();
      event.preventDefault();
    };
    owner.addEventListener('keydown', find);
    return () => owner.removeEventListener('keydown', find);
  }, [active, clearDialog]);

  function resetPosition() {
    if (list.current) list.current.scrollTop = 0;
    setFailed(false);
    setPage(null);
  }
  function changeSearch(text: string) {
    setSearch(text);
    if (text.trim() === query) return;
    resetPosition();
    setCursors([]);
  }
  async function remove(id: number) {
    if (removing !== null) return;
    setRemoving(id);
    const button = list.current?.querySelector<HTMLButtonElement>(`[data-visit-id="${id}"]`);
    const row = button?.closest('.history-row');
    if (row?.contains(row.ownerDocument.activeElement) && page) {
      const index = page.rows.findIndex(visit => visit.id === id);
      const neighbor = page.rows[index + 1] ?? page.rows[index - 1];
      const target = neighbor
        ? list.current?.querySelector<HTMLButtonElement>(`[data-visit-id="${neighbor.id}"]`)
        : surface.current?.querySelector('input');
      target?.focus({ preventScroll: true });
    }
    try {
      await browserHistory().remove(id);
      if (mounted.current) refresh(n => n + 1);
    } catch {
      if (mounted.current) feedback.toast.error(feedbackText('browser.history.removeFailed'));
    } finally {
      if (mounted.current) setRemoving(null);
    }
  }
  async function copy(url: string) {
    try {
      await feedback.writeText(url);
      if (mounted.current) feedback.toast.success(feedbackText('browser.history.copied'));
    } catch {
      if (mounted.current) feedback.toast.error(feedbackText('browser.history.copyFailed'));
    }
  }
  return <HistorySurface ref={surface} data-history-tab={tabId}>
    <header className="site-header">
      <div className="site-heading"><h1>{t('browser.history.title')}</h1></div>
      <div className="site-search" role="search">
        <Input type="search" showClear maxLength={512} value={search} onChange={changeSearch}
          placeholder={t('browser.history.find')} aria-label={t('browser.history.find')}
          prefix={<OutlineIcon name="search" variant="rounded" inheritColor />}
          onKeyDown={event => {
            if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
              const first = list.current?.querySelector<HTMLButtonElement>('.history-open');
              if (first) { event.preventDefault(); first.focus(); }
            }
          }} />
      </div>
      <button type="button" className="site-clear" onClick={() => setClearDialog(true)}
        disabled={!query && !cursor && !page?.rows.length}>{t('browser.history.clear')}</button>
    </header>
    <div ref={list} className="history-list">
      {failed ? <div className="site-empty"><BrowserSettingsLoadError message={t('browser.history.loadFailed')}
        onRetry={() => { setFailed(false); refresh(n => n + 1); }} /></div>
        : !page ? <div className="site-empty" role="status">{t('browser-settings.shared.loading')}</div>
        : !page.rows.length ? <div className="site-empty">
          <div role="status">{t(query ? 'browser.history.noMatch' : 'browser.history.empty')}</div>
          <button type="button" className="site-link" onClick={() => query ? changeSearch('') : onNewTab()}>
            {t(query ? 'browser.history.clearSearch' : 'browser.tab.add')}
          </button>
        </div> : groupByDay(page.rows).map(({ day, rows }) => <section key={day}>
          <h2>{day === calendar.toDateString() ? t('browser.history.today')
            : day === yesterday.toDateString() ? t('browser.history.yesterday') : date.format(rows[0].visitedAt)}</h2>
          <div>{rows.map(row => {
            const title = row.title.trim() || readableAddress(row.url);
            const copyLabel = t('browser.history.copy', { name: title });
            const deleteLabel = t('browser.history.remove', { name: title });
            return <div key={row.id} className="history-row">
              <button type="button" className="history-open" data-visit-id={row.id} title={row.url} onClick={() => onOpenUrl(row.url)}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault();
                    if (!event.repeat) void remove(row.id);
                  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    const index = page.rows.indexOf(row) + (event.key === 'ArrowDown' ? 1 : -1);
                    const next = page.rows[index];
                    if (next) {
                      event.preventDefault();
                      list.current?.querySelector<HTMLButtonElement>(`[data-visit-id="${next.id}"]`)?.focus();
                    }
                  }
                }}>
                {row.iconUrl.startsWith('data:image/png;base64,')
                  ? <img width={16} height={16} alt="" src={row.iconUrl} />
                  : <OutlineIcon name="browser" inheritColor />}
                <span className="history-title">{title}</span>
                <span className="history-domain">{row.domain}</span>
                <time dateTime={new Date(row.visitedAt).toISOString()}>{time.format(row.visitedAt)}</time>
              </button>
              <div className="history-actions">
                <button type="button" className="site-link" title={copyLabel} aria-label={copyLabel} onClick={() => { void copy(row.url); }}>
                  <OutlineIcon name="copy" inheritColor /></button>
                <button type="button" className="site-delete" title={deleteLabel} aria-label={deleteLabel}
                  disabled={removing !== null} onClick={() => { void remove(row.id); }}><OutlineIcon name="trash" inheritColor /></button>
              </div>
            </div>;
          })}</div>
        </section>)}
    </div>
    {(cursor || page?.nextCursor) && <nav className="history-pager" aria-label={t('browser.history.title')}>
      <button type="button" className="site-link" disabled={!cursor} onClick={() => {
        resetPosition(); setCursors(value => value.slice(0, -1));
      }}>{t('browser.history.previous')}</button>
      <span aria-live="polite">{t('browser.history.page', { page: cursors.length + 1 })}</span>
      <button type="button" className="site-link" disabled={!page?.nextCursor} onClick={() => {
        if (!page?.nextCursor) return;
        resetPosition(); setCursors([...cursors, page.nextCursor]);
      }}>{t('browser.history.next')}</button>
    </nav>}
    {active && clearDialog && <ClearHistoryDialog owner={surface.current?.ownerDocument} onClose={() => setClearDialog(false)} />}
  </HistorySurface>;
}
