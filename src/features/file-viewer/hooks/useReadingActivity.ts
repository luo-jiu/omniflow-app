import { Toast } from '@douyinfe/semi-ui';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import {
  consumeActivityJump, loadActivitySummary, prepareReadingActivity, reportActivity, useActivityJump,
  type ActivityAnchor, type ActivitySummary, type ActivityTarget,
} from '@/features/personal-activity';
import { useI18n } from '@/shared/i18n/react';
import { ApiResponseError } from '@/service/request/api-error';
import { subscribeActivity } from '@/features/personal-activity/services/changes';
import { ReaderWakeContext } from '../session/reader-wake';

const DWELL_MS = 2000;
const COMIC_SETTLE_MS = 300;

interface ComicNavigation {
  destination?: { pageId?: number };
  scrollUntil?: number;
  check?: () => void;
}

function clearNavigation(navigation: ComicNavigation) {
  navigation.destination = undefined;
  navigation.scrollUntil = undefined;
}

interface ReadingOptions {
  accountScope: string | null;
  libraryId: number | null;
  workId: number | null;
  itemId: number | null;
  active: boolean;
  /** Set after the original document (not a placeholder) is available. */
  ready: boolean;
  /** Change when paging or replacing the scroll element. */
  pageKey: number | string;
  viewport: () => HTMLElement | null | undefined;
  read: () => ActivityAnchor | undefined;
  locate: (itemId: number, anchor: ActivityAnchor, fromMark: boolean) => 'pending' | 'located' | 'invalid';
  waitForInitialRestore?: () => Promise<unknown>;
  totalItems?: number;
  manualOnly?: boolean;
  /** Reset the book to its first page when a retained session no longer has a valid position. */
  restartComic?: () => void;
  /** Scrolling within the same painted page can be part of reading it. */
  keepDwellOnSamePage?: boolean;
  generation?: string | number;
}

/** A loaded URL or a pre-rendered canvas by itself is not evidence of reading. */
export function inReadingViewport(element: Element | null | undefined, viewport: Element | null | undefined) {
  if (!element || !viewport || !element.isConnected || !viewport.isConnected) return false;
  const view = viewport.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return Math.min(view.right, rect.right) > Math.max(view.left, rect.left)
    && Math.min(view.bottom, rect.bottom) > Math.max(view.top, rect.top);
}

/** The same foreground window, rendered anchor and user must survive the whole dwell. */
function observeReading(element: HTMLElement, read: () => ActivityAnchor | undefined,
  onDwell: (anchor: ActivityAnchor, navigated?: boolean) => void, onNavigate: () => void, keepDwellOnSamePage: boolean | undefined,
  prepare: () => ReturnType<typeof prepareReadingActivity>, navigation: ComicNavigation, itemId: number) {
  const doc = element.ownerDocument;
  const host = doc.defaultView!;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingPage: number | undefined;
  let verification: 'ready' | 'pending' | 'retry' | 'blocked' = 'retry';
  let stopped = false;
  let retried = false;
  let retryAfter = 0;
  let dragStart: number | undefined;
  const visible = () => doc.visibilityState === 'visible' && doc.hasFocus()
    && element.isConnected && element.clientHeight > 0 && element.clientWidth > 0;
  function cancel() {
    clearTimeout(timer);
    clearTimeout(settleTimer);
    pendingPage = undefined;
  }
  function checkNavigation() {
    clearTimeout(settleTimer);
    if (navigation.destination?.pageId !== itemId || !visible()) return;
    const initial = read();
    if (initial?.kind !== 'comic') return;
    if (verification !== 'ready') {
      restart();
      return;
    }
    settleTimer = setTimeout(() => {
      if (navigation.destination?.pageId !== itemId || !visible()) return;
      const current = read();
      if (current?.kind !== 'comic' || current.page !== initial.page) return;
      navigation.destination = undefined;
      onDwell(current, true);
    }, COMIC_SETTLE_MS);
  }
  function restart() {
    cancel();
    if (!visible()) return;
    const initial = read();
    if (!initial) return;
    if (verification === 'retry') {
      // A stream of scroll events must not turn an outage into a request per frame.
      if (Date.now() < retryAfter) {
        if (!retried) timer = setTimeout(restart, retryAfter - Date.now());
        return;
      }
      if (retryAfter) retried = true;
      verification = 'pending';
      void prepare().then(result => {
        if (stopped) return;
        verification = result;
        if (result === 'ready') restart();
        else if (result === 'retry') {
          // Retry a transient failure once while still visible. Later attempts
          // require another foreground/online event or actual navigation.
          retryAfter = Date.now() + DWELL_MS;
          if (!retried) timer = setTimeout(restart, DWELL_MS);
        }
      });
      return;
    }
    if (verification !== 'ready') return;
    if (keepDwellOnSamePage) pendingPage = initial.page;
    checkNavigation();
    timer = setTimeout(() => {
      pendingPage = undefined;
      if (!visible()) return;
      const current = read();
      if (!current) return;
      const sameComicPage = keepDwellOnSamePage && initial.kind === 'comic' && current.kind === 'comic' && current.page === initial.page;
      if (!sameComicPage && JSON.stringify(current) !== JSON.stringify(initial)) {
        restart();
        return;
      }
      onDwell(current);
    }, DWELL_MS);
  }
  function scrollIntent() {
    if (keepDwellOnSamePage) {
      // Wait for an actual scroll. Momentum wheels at the end of the book
      // must neither invent a turn nor cancel a genuine destination.
      navigation.scrollUntil = Date.now() + COMIC_SETTLE_MS;
    } else onNavigate();
  }
  function keyboard(event: KeyboardEvent) {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) scrollIntent();
  }
  function pointerDown(event: PointerEvent) {
    if (event.button !== 0 || event.target !== element || element.scrollHeight <= element.clientHeight) return;
    // Chromium delivers pointerdown on the scroller, then only scroll events while dragging
    // its native thumb. Overlay scrollbars do not reserve space in clientWidth.
    const rect = element.getBoundingClientRect();
    const width = Math.max(12, element.offsetWidth - element.clientWidth);
    if (event.clientX >= rect.right - width || event.clientX < rect.left + element.clientLeft) {
      dragStart = element.scrollTop;
    }
  }
  function checkDrag() {
    if (dragStart !== undefined && dragStart !== element.scrollTop) {
      dragStart = element.scrollTop;
      scrollIntent();
    }
  }
  function scroll() {
    checkDrag();
    // A new item installs a new observer. Within one item, a gap in visibility
    // or a different page still breaks the uninterrupted foreground interval.
    if (pendingPage !== undefined && visible() && read()?.page === pendingPage) {
      checkNavigation();
      return;
    }
    restart();
  }
  function release() {
    checkDrag();
    dragStart = undefined;
  }
  function blur() {
    clearNavigation(navigation);
    dragStart = undefined;
    cancel();
  }
  function visibilityChange() {
    if (visible()) restart();
    else blur();
  }
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) navigation.scrollUntil = undefined;
    else if (!event.defaultPrevented && (!keepDwellOnSamePage || event.deltaY)) scrollIntent();
  }
  function touch(event: TouchEvent) {
    if (event.touches.length === 1) scrollIntent();
    else navigation.scrollUntil = undefined;
  }
  function online() {
    if (verification === 'retry') {
      retryAfter = 0;
      restart();
    }
  }
  host.addEventListener('blur', blur);
  host.addEventListener('online', online);
  host.addEventListener('focus', restart);
  host.addEventListener('pointerup', release, { capture: true });
  host.addEventListener('pointercancel', release, { capture: true });
  doc.addEventListener('visibilitychange', visibilityChange);
  element.addEventListener('pointerdown', pointerDown, { passive: true });
  element.addEventListener('scroll', scroll, { passive: true });
  element.addEventListener('wheel', wheel, { passive: true });
  element.addEventListener('touchmove', touch, { passive: true });
  element.addEventListener('keydown', keyboard);
  navigation.check = checkNavigation;
  restart();
  return () => {
    stopped = true;
    navigation.check = undefined;
    cancel();
    host.removeEventListener('online', online);
    host.removeEventListener('blur', blur);
    host.removeEventListener('focus', restart);
    host.removeEventListener('pointerup', release, { capture: true });
    host.removeEventListener('pointercancel', release, { capture: true });
    doc.removeEventListener('visibilitychange', visibilityChange);
    element.removeEventListener('pointerdown', pointerDown);
    element.removeEventListener('scroll', scroll);
    element.removeEventListener('wheel', wheel);
    element.removeEventListener('touchmove', touch);
    element.removeEventListener('keydown', keyboard);
  };
}

/** A mark is an explicit navigation request. A delayed resume must never supersede it or a human turn. */
export function useReadingActivity(options: ReadingOptions) {
  const { t } = useI18n();
  const { focused, window } = useWorkspaceViewerInput();
  const { accountScope, libraryId, workId, itemId, active, ready, pageKey, waitForInitialRestore, totalItems, keepDwellOnSamePage } = options;
  const comic = !!options.restartComic;
  const latest = useRef(options);
  latest.current = options;
  const scope = accountScope && libraryId && workId
    ? JSON.stringify([accountScope, libraryId, workId, options.generation]) : '';
  const [mountedScope] = useState(scope);
  const waking = useContext(ReaderWakeContext) && mountedScope === scope;
  const pending = useActivityJump(scope ? libraryId : undefined, scope ? workId : undefined);
  const jump = pending?.workId === workId ? pending : undefined;
  const [initial, setInitial] = useState<{ scope: string; summary?: ActivitySummary; restored: boolean }>();
  const [epoch, setEpoch] = useState(0);
  const [settled, setSettled] = useState('');
  const jumpedScope = useRef('');
  const block = useRef(false);
  const lastReported = useRef('');
  const [restoredScope, setRestoredScope] = useState('');
  const session = useRef('');
  const navigation = useRef<ComicNavigation>({});
  const target: ActivityTarget | undefined = scope && itemId && libraryId && workId ? { libraryId, workId, itemId } : undefined;
  const interact = useCallback(() => {
    block.current = false;
    setSettled(scope);
  }, [scope]);
  // Resolve by real page ID. The rail and animated jumps only know their
  // destination after layout. A clear, focus loss or newer gesture retires it.
  const navigateComic = useCallback((pageId?: number) => {
    interact();
    const destination = { pageId };
    navigation.current.destination = destination;
    if (pageId) navigation.current.check?.();
    return (actualPageId: number | null) => {
      if (!actualPageId || navigation.current.destination !== destination) return;
      destination.pageId = actualPageId;
      navigation.current.check?.();
    };
  }, [interact]);
  // Resolve the page measured on the animation frame after the input, even
  // if React has not installed that page's observer yet.
  const resolveComicScroll = useCallback((pageId: number, cancelRestore?: () => void) => {
    const until = navigation.current.scrollUntil;
    if (!until || Date.now() > until) return;
    cancelRestore?.();
    navigateComic(pageId);
  }, [navigateComic]);

  useEffect(() => {
    block.current = !!options.manualOnly;
    clearNavigation(navigation.current);
    setRestoredScope('');
    lastReported.current = '';
    setInitial(undefined);
    setSettled('');
    jumpedScope.current = '';
    session.current = scope ? crypto.randomUUID() : '';
    if (!scope || !libraryId) return;
    return subscribeActivity(libraryId, change => {
      if (change.type !== 'control' || (change.workId && change.workId !== workId)
        || change.action === 'complete' || change.action === 'uncomplete') return;
      // A clear or pause interrupts even an almost-finished dwell. Old callbacks keep the old id.
      session.current = crypto.randomUUID();
      clearNavigation(navigation.current);
      block.current = true;
      lastReported.current = '';
      setSettled(scope);
      setEpoch(value => value + 1);
    });
  }, [scope, options.manualOnly, libraryId, workId]);

  useEffect(() => {
    if (!scope || !active || !libraryId || !workId || settled === scope) return;
    let disposed = false;
    const restore = Promise.resolve(waitForInitialRestore?.());
    const load = () => (comic ? loadActivitySummary(libraryId, workId, undefined, true) : loadActivitySummary(libraryId, workId))
      .catch(() => undefined);
    const pendingSummary = waking ? undefined : load();
    void restore.then(async source => {
      if (disposed) return;
      setRestoredScope(scope);
      // Only a successfully restored, still-open tab owns its exact place.
      // A mark can still navigate it, and the next real interaction can record.
      if (waking && source === 'warm') {
        block.current = true;
        setSettled(scope);
        return;
      }
      const summary = await (pendingSummary ?? load());
      if (!disposed) setInitial({ scope, summary, restored: source === 'warm' || source === 'cold' });
    });
    return () => { disposed = true; };
  }, [active, scope, settled, libraryId, workId, waitForInitialRestore, comic, waking]);

  useEffect(() => {
    if (!scope || !active || !ready) return;
    if (jump) {
      if (settled !== scope && restoredScope !== scope) return;
      block.current = true;
      const result = jump.invalid ? 'invalid' : options.locate(jump.itemId, jump.anchor, true);
      if (result === 'pending') return;
      if (result === 'invalid') Toast.warning(t('viewer.action.markUnavailable'));
      else lastReported.current = '';
      // Consuming notifies useSyncExternalStore immediately, before React commits settled.
      jumpedScope.current = scope;
      setSettled(scope);
      consumeActivityJump(jump);
      return;
    }
    if (jumpedScope.current === scope || settled === scope || initial?.scope !== scope) return;
    const previous = initial.summary;
    if (previous?.anchor && previous.itemId) {
      const result = options.locate(previous.itemId, previous.anchor, false);
      if (result === 'pending') return;
      if (result === 'invalid') options.restartComic?.();
      // Arriving at a saved comic page must not bump recency, consume a
      // completed work or replace a more precise offset before interaction.
      if (result === 'invalid' || comic) block.current = true;
    } else if (comic && previous && (previous.completed || previous.clearVersion || initial.restored)) {
      options.restartComic?.();
      block.current = true;
    } else if (initial.restored && (previous?.clearVersion || previous?.generation || !previous)) {
      // Never republish a retained warm position immediately after a clear.
      block.current = true;
    }
    setSettled(scope);
  }, [scope, active, ready, jump, settled, restoredScope, initial, options, comic, t]);

  useEffect(() => {
    if (!scope || !active || !ready || !focused || !window || !itemId || !libraryId || !workId || jump) {
      clearNavigation(navigation.current);
      return;
    }
    const destination = navigation.current.destination;
    if (destination?.pageId && destination.pageId !== itemId) navigation.current.destination = undefined;
    const element = latest.current.viewport();
    if (!element?.ownerDocument?.defaultView) return;
    const id = session.current;
    const target = { libraryId, workId, itemId };
    const read = () => {
      if (waking && settled !== scope) return;
      if ((comic || keepDwellOnSamePage || waking) && block.current) return;
      return latest.current.read();
    };
    return observeReading(element, read, (anchor, navigated) => {
      if (settled !== scope || block.current || id !== session.current) return;
      const key = JSON.stringify([itemId, anchor]);
      if (lastReported.current === key) return;
      lastReported.current = key;
      const evidence = navigated ? { navigated: true, dwellMs: COMIC_SETTLE_MS } : { dwellMs: DWELL_MS };
      void reportActivity({ ...target, anchor, sessionId: id, totalItems, ...evidence }).catch(error => {
        // Old servers reject the new field. Only a genuine full dwell may fall back.
        if (navigated && (!(error instanceof ApiResponseError) || error.status !== 400)) return;
        if (id === session.current && lastReported.current === key) lastReported.current = '';
      });
    }, () => {
      // The comic reader resolves its own real scroll/flip destination.
      // Wheel momentum or panning a zoomed page alone does not count.
      if (!comic) interact();
    }, keepDwellOnSamePage, () => prepareReadingActivity(target, id), navigation.current, itemId);
  }, [scope, epoch, active, ready, focused, window, pageKey, itemId, libraryId, workId, jump, settled, interact, totalItems, keepDwellOnSamePage, comic, waking]);

  return { target, interact, navigateComic, resolveComicScroll };
}
