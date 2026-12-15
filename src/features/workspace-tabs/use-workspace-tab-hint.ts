import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { useI18n } from '@/shared/i18n/react';

export function useTabMemoryReading(tabId: string, read: ((id: string) => Promise<number | null>) | null) {
  const { locale } = useI18n();
  const [bytes, setBytes] = useState<number | null>();
  useEffect(() => {
    setBytes(undefined);
    if (!read) return;
    let current = true;
    void read(tabId).then(value => { if (current) setBytes(value); });
    return () => { current = false; };
  }, [read, tabId]);

  if (bytes === undefined || bytes === null) return bytes;
  const gib = bytes >= 1024 ** 3;
  const value = bytes / (gib ? 1024 ** 3 : 1024 ** 2);
  return value.toLocaleString(locale, { maximumFractionDigits: gib ? 2 : 1 }) + (gib ? ' GiB' : ' MiB');
}

const HOVER_DELAY = 400;

type Hover = { id: string; anchor: HTMLElement };

export function useWorkspaceTabHint(liveIds: ReadonlySet<string>, rail: RefObject<HTMLElement>) {
  const hasTabs = liveIds.size > 0;
  const target = useRef<Hover | null>(null);
  const waitForMove = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [hint, setHint] = useState<Hover | null>(null);

  const hide = useCallback(() => {
    if (!target.current) return;
    target.current = null;
    clearTimeout(timer.current);
    setHint(null);
  }, []);

  const show = (event: MouseEvent<HTMLElement>, id: string) => {
    if (event.buttons || (event.target as Element).closest('[data-tab-close]')) {
      hide();
      return;
    }
    if (target.current?.anchor === event.currentTarget) return;
    hide();
    const hover = { id, anchor: event.currentTarget };
    target.current = hover;
    timer.current = setTimeout(() => setHint(hover), HOVER_DELAY);
  };

  // Closing or reordering a tab can move another tab under a stationary pointer.
  const suspend = () => {
    waitForMove.current = true;
    hide();
  };
  const enter = (event: MouseEvent<HTMLElement>, id: string) => {
    if (!waitForMove.current) show(event, id);
  };
  const move = (event: MouseEvent<HTMLElement>, id: string) => {
    if (!event.movementX && !event.movementY) return;
    if (!event.buttons) waitForMove.current = false;
    show(event, id);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (target.current && !liveIds.has(target.current.id)) hide();
  }, [hide, liveIds]);
  useEffect(() => {
    if (!hasTabs) return;
    const host = rail.current?.ownerDocument?.defaultView;
    if (!host) return;
    const wheelOptions = { capture: true, passive: true };
    host.addEventListener('blur', hide);
    host.addEventListener('keydown', hide);
    host.addEventListener('resize', hide);
    host.addEventListener('wheel', hide, wheelOptions);
    return () => {
      host.removeEventListener('blur', hide);
      host.removeEventListener('keydown', hide);
      host.removeEventListener('resize', hide);
      host.removeEventListener('wheel', hide, wheelOptions);
    };
  }, [hasTabs, hide, rail]);
  return { hint, show, hide, suspend, enter, move };
}
