import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import OutlineIcon from '@/components/ui/outline-icon';
import { addressCaretAtX, presentBrowserAddress } from './browser-address-presentation';
import type { BrowserAddressSuggestion } from '@/shared/browser-history';
import { useI18n } from '@/shared/i18n/react';
import { browserHistory, onBrowserHistoryChanged } from '../history/browser-history.api';
import { useBrowserWindowFeedback } from '../browser-window-feedback';
import { useBrowserSettingsI18n } from '../useBrowserSettingsI18n';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { BrowserAddressSuggestions } from './BrowserAddressSuggestions';

interface Lookup { query: string; immediate: boolean }

function useBrowserAddressSuggestions(fill: (url: string) => void) {
  const feedback = useBrowserWindowFeedback();
  const { feedbackText } = useBrowserSettingsI18n();
  const removeFromHistory = useRef<((row: BrowserAddressSuggestion, nextUrl: string) => Promise<void>) | null>(null);
  const fillRef = useRef(fill);
  fillRef.current = fill;
  const pendingTab = useRef<Lookup | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [result, setResult] = useState<{ lookup: Lookup | null; rows: BrowserAddressSuggestion[]; count: number } | null>(null);
  const [selectedUrl, setSelectedUrl] = useState('');
  const id = useId();
  useLayoutEffect(() => {
    if (!lookup) return;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let refreshAfterRemoval = false;
    const removing = new Set<string>();
    const read = (delay: number) => {
      clearTimeout(timer);
      const request = ++revision;
      const fetch = async () => {
        try {
          const rows = await browserHistory().suggest(lookup.query);
          if (closed || revision !== request) return;
          if (pendingTab.current === lookup && rows.length) {
            pendingTab.current = null;
            setLookup(null);
            setResult(null);
            setSelectedUrl('');
            fillRef.current(rows[0].url);
          } else {
            pendingTab.current = null;
            setResult({ lookup, rows, count: rows.length });
          }
        } catch {
          if (!closed && revision === request) {
            pendingTab.current = null;
            setResult(null);
          }
        }
      };
      if (delay) timer = setTimeout(() => { void fetch(); }, delay);
      else void fetch();
    };
    removeFromHistory.current = async (row, nextUrl) => {
      if (closed || removing.has(row.removeToken)) return;
      removing.add(row.removeToken);
      pendingTab.current = null;
      const before = revision;
      try {
        const count = await browserHistory().removeSuggestion(row.removeToken);
        if (closed) return;
        setSelectedUrl(url => url === row.url ? nextUrl : url);
        if (before !== revision) return;
        if (count) {
          // The visits notification will fill the vacant slot from the same query.
          refreshAfterRemoval = true;
          setResult(previous => {
            if (previous?.lookup !== lookup) return previous;
            const rows = previous.rows.filter(candidate => candidate.removeToken !== row.removeToken);
            return { lookup, rows, count: rows.length };
          });
        } else read(0); // An already removed visit does not emit another notification.
      } catch {
        if (!closed) feedback.toast.error(feedbackText('browser.address.removeFailed'));
      } finally {
        removing.delete(row.removeToken);
      }
    };
    const endSession = () => {
      pendingTab.current = null;
      closed = true;
      clearTimeout(timer);
      setLookup(null);
      setResult(null);
      setSelectedUrl('');
    };
    const off = onBrowserHistoryChanged(reason => {
      if (reason === 'session') endSession();
      else if (!closed) {
        pendingTab.current = null;
        const immediate = refreshAfterRemoval || removing.size > 0;
        refreshAfterRemoval = false;
        if (!immediate) setResult(previous => previous && { lookup: null, rows: [], count: previous.count });
        read(immediate ? 0 : 60);
      }
    });
    const unregister = registerAuthSessionRuntime({ dispose: endSession });
    read(lookup.immediate ? 0 : 12);
    return () => { closed = true; removeFromHistory.current = null; clearTimeout(timer); off?.(); unregister(); };
  }, [lookup, feedback, feedbackText]);

  const close = useCallback(() => {
    pendingTab.current = null;
    setLookup(null);
    setResult(null);
    setSelectedUrl('');
  }, []);
  const rows = lookup && result?.lookup === lookup ? result.rows : [];
  const selected = rows.findIndex(row => row.url === selectedUrl);
  return {
    id, rows, selected, setSelectedUrl, searching: !!lookup,
    remove(row: BrowserAddressSuggestion) {
      const index = rows.indexOf(row);
      if (index < 0) return;
      void removeFromHistory.current?.(row, rows[index + 1]?.url ?? rows[index - 1]?.url ?? '');
    },
    reservedCount: lookup && result && result.lookup !== lookup ? result.count : 0,
    // A visible match proves that Tab has something to complete, but an older URL
    // prefix may outrank it. Only SQLite chooses which address to insert.
    waitForFirstMatch() {
      if (!lookup?.query || !result?.lookup || lookup === result.lookup || !lookup.query.startsWith(result.lookup.query)) return false;
      const needle = lookup.query.toLowerCase();
      if (!result.rows.some(row => row.title.toLowerCase().includes(needle) || row.url.toLowerCase().includes(needle))) return false;
      pendingTab.current = lookup;
      return true;
    },
    search(query: string, immediate = false) {
      pendingTab.current = null;
      setSelectedUrl('');
      setLookup({ query, immediate });
    },
    close,
  };
}

interface AddressProps {
  kind: 'toolbar' | 'new-tab';
  tabId?: string | null;
  currentUrl: string;
  input: string;
  inputClassName: string;
  formClassName: string;
  placeholder: string;
  onInput: (value: string) => void;
  onSubmit: (value: string) => void;
  onEditingChange?: (editing: boolean) => void;
  siteInfo?: ReactNode;
  layout?: (form: ReactElement, suggestions: ReactElement | null) => ReactElement;
}

export default function BrowserAddressCombobox({ currentUrl, tabId, input, onInput, onSubmit, onEditingChange, kind,
  formClassName, inputClassName, placeholder, siteInfo, layout }: AddressProps) {
  const { t } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  const siteSlot = useRef<HTMLSpanElement>(null);
  const focused = useRef(false);
  const composing = useRef(false);
  const imeEnter = useRef(false);
  const urlAtFocus = useRef('');
  const [addressMode, setAddressMode] = useState<'idle' | 'selected' | 'editing'>('idle');
  const pointer = useRef<{ first: boolean; x: number; y: number } | null>(null);
  // A background redirect must not replace a native selection in the address being edited.
  const displayUrl = addressMode === 'selected' ? urlAtFocus.current : currentUrl;
  const compact = useMemo(() => kind === 'toolbar' && addressMode !== 'editing' && input === displayUrl
    ? presentBrowserAddress(input) : null, [kind, addressMode, input, displayUrl]);
  function fillAddress(value: string) {
    setAddressMode('editing');
    onInput(value);
  }
  const editingListener = useRef(onEditingChange);
  editingListener.current = onEditingChange;
  const suggestions = useBrowserAddressSuggestions(fillAddress);
  const { rows, selected, id, close } = suggestions;
  const nativeTab = kind === 'toolbar' && currentUrl ? tabId : null;
  // A bookmark or another surface can navigate a blank tab while this field is open.
  useLayoutEffect(() => { close(); }, [close, nativeTab]);

  function edit(editing: boolean) {
    if (focused.current === editing) return;
    focused.current = editing;
    editingListener.current?.(editing);
  }
  useLayoutEffect(() => {
    const win = field.current?.ownerDocument.defaultView;
    const blur = () => field.current?.blur();
    win?.addEventListener('blur', blur);
    return () => {
      win?.removeEventListener('blur', blur);
      if (focused.current) editingListener.current?.(false);
    };
  }, []);

  function searchDraft(value: string, recent: boolean) {
    suggestions.search(recent && value === currentUrl ? '' : value.trim(), recent);
  }
  function navigate(value: string) {
    suggestions.close();
    field.current?.blur();
    onSubmit(value);
  }
  function expand(element: HTMLInputElement, first: number, last: number, whole = false) {
    if (!compact) return;
    const direction = element.selectionDirection ?? 'none';
    const start = whole ? 0 : compact.rawIndex(first);
    const end = whole ? input.length : compact.rawIndex(last);
    flushSync(() => setAddressMode('editing'));
    element.setSelectionRange(start, end, direction);
  }
  function selectAddress(element: HTMLInputElement) {
    element.select();
    element.scrollLeft = 0;
  }
  function fullySelected(element: HTMLInputElement) {
    return element.selectionStart === 0 && element.selectionEnd === element.value.length;
  }
  function keydown(event: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      if (event.key === 'Enter' || event.nativeEvent.keyCode === 229) imeEnter.current = true;
      return;
    }
    imeEnter.current = false;
    if (compact && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      const element = event.currentTarget;
      expand(element, element.selectionStart ?? 0, element.selectionEnd ?? 0, fullySelected(element));
    }
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && suggestions.searching) {
      event.preventDefault();
      event.stopPropagation();
      suggestions.close();
      return;
    }
    if (event.shiftKey) {
      if (event.key === 'Delete' && selected >= 0) {
        event.preventDefault();
        if (!event.repeat) suggestions.remove(rows[selected]);
      }
      return;
    }
    if (!rows.length) {
      if (event.key === 'Tab' && suggestions.waitForFirstMatch()) event.preventDefault();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? (selected + 1) % rows.length
        : selected <= 0 ? rows.length - 1 : selected - 1;
      suggestions.setSelectedUrl(rows[next].url);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      fillAddress(rows[Math.max(0, selected)].url);
      suggestions.close();
    }
  }
  const visible = rows.length > 0 || suggestions.reservedCount > 0;
  const siteControl = kind === 'toolbar' && !!currentUrl && siteInfo;
  const showSiteControl = !!siteControl && input === currentUrl;
  useLayoutEffect(() => {
    const form = field.current?.form;
    const slot = siteSlot.current;
    if (!form) return;
    if (!showSiteControl) {
      form.style.removeProperty('--browser-address-inset');
      return;
    }
    if (!slot) return;
    // HTTP/certificate warnings include localized text. Keep room for the actual control.
    const measure = () => form.style.setProperty('--browser-address-inset', (slot.getBoundingClientRect().width + 9) + 'px');
    measure();
    const owner = slot.ownerDocument.defaultView!;
    const observer = new owner.ResizeObserver(measure);
    observer.observe(slot);
    return () => observer.disconnect();
  }, [showSiteControl]);
  const display = addressMode === 'idle' ? compact : null;
  const form = <form className={formClassName} data-has-site-info={showSiteControl || undefined}
    data-presenting-address={display ? true : undefined} onSubmit={event => {
    event.preventDefault();
    if (composing.current || imeEnter.current) return;
    // Explicit Go clicks submit the visible draft. Implicit Enter keeps focus on the combobox.
    const fromInput = !field.current || field.current.ownerDocument.activeElement === field.current;
    navigate(fromInput ? rows[selected]?.url ?? input : input);
  }}>
    {showSiteControl && <span className="browser-address-site-info" ref={siteSlot}>{siteControl}</span>}
    {kind === 'new-tab' && <OutlineIcon name="search" variant="rounded" inheritColor />}
    <input ref={field} dir="ltr" className={inputClassName} data-browser-address-field={kind}
      data-browser-address-tab={tabId ?? ''} value={compact ? compact.value : input} role="combobox" aria-autocomplete="list"
      aria-expanded={visible} aria-controls={visible ? id : undefined}
      aria-description={rows.length ? t('browser.address.acceptHint') : undefined}
      aria-activedescendant={selected >= 0 ? id + '-' + selected : undefined}
      onPointerDown={event => {
        pointer.current = event.button === 0 ? { first: !focused.current, x: event.clientX, y: event.clientY } : null;
      }}
      onPointerCancel={() => { pointer.current = null; }}
      onFocus={event => {
        urlAtFocus.current = currentUrl;
        edit(true);
        setAddressMode('selected');
        if (!pointer.current && input === currentUrl) selectAddress(event.currentTarget);
        searchDraft(input, true);
      }}
      onClick={event => {
        const down = pointer.current;
        pointer.current = null;
        const element = event.currentTarget;
        const dragged = down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 3;
        if (down?.first && !dragged && !event.shiftKey && input === currentUrl) selectAddress(element);
        else if (compact && down) {
          let start = element.selectionStart ?? 0, end = element.selectionEnd ?? start;
          if (!dragged && !event.shiftKey && start !== end) start = end = addressCaretAtX(element, event.clientX);
          expand(element, start, end);
        }
        if (!suggestions.searching && !composing.current) searchDraft(input, true);
      }}
      onCopy={event => {
        if (!compact || compact.value === input || !fullySelected(event.currentTarget)) return;
        event.clipboardData.setData('text/plain', input);
        event.preventDefault();
      }}
      onCut={event => {
        if (compact && fullySelected(event.currentTarget)) expand(event.currentTarget, 0, input.length, true);
      }}
      onBlur={() => {
        pointer.current = null;
        setAddressMode('idle');
        edit(false); composing.current = false; imeEnter.current = false; suggestions.close();
      }}
      onChange={event => {
        const value = event.target.value;
        setAddressMode('editing');
        onInput(value);
        if (!composing.current) searchDraft(value, false);
      }}
      onKeyDown={keydown}
      onCompositionStart={() => { composing.current = true; suggestions.close(); }}
      onCompositionEnd={event => {
        composing.current = false;
        if (focused.current) searchDraft(event.currentTarget.value, false);
      }}
      aria-label={kind === 'new-tab' ? placeholder : t('browser.navigation.url')} placeholder={placeholder}
      autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off" />
    {display && <span className="browser-address-display" data-browser-address-display="" dir="ltr" aria-hidden="true">
      {display.prefix && <span className="browser-address-prefix">{display.prefix}</span>}
      <span className="browser-address-host"><bdi dir="ltr">{display.host}</bdi></span>
      {display.tail && <span className="browser-address-tail">{display.tail}</span>}
    </span>}
    {kind === 'new-tab' && <button type="submit" className="embedded-browser-empty-submit"
      title={t('browser.panel.open')} aria-label={t('browser.panel.open')}>
      <OutlineIcon name="return-key" variant="rounded" inheritColor />
    </button>}
  </form>;
  const list = visible ? <BrowserAddressSuggestions key={nativeTab ?? 'document'} input={field} id={id} rows={rows} reservedCount={suggestions.reservedCount}
    selected={selected} onChoose={navigate} onRemove={suggestions.remove} onDismiss={suggestions.close}
    inline={kind === 'new-tab'} nativeTab={nativeTab} /> : null;
  return layout ? layout(form, list) : <>{form}{list}</>;
}
