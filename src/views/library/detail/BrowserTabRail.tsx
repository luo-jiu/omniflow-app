import { useI18n } from '@/shared/i18n/react';
import BrowserTabHint from '@/features/embedded-browser/components/BrowserTabHint';
import { useWorkspaceTabHint } from '@/features/workspace-tabs/use-workspace-tab-hint';
import { getBrowserTabTitle } from './browser-tabs';
import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { BrowserTabVisual } from './bookmark-visuals';
import type { BrowserTab } from './workspace-state';

export interface BrowserRailProps {
  tabs: BrowserTab[];
  activeId: string | null;
  cacheOwnerKey: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onAdd: () => void;
  onStart: (event: PointerEvent, id: string) => void;
}

export default function BrowserTabRail({ tabs, activeId, cacheOwnerKey, onSelect, onClose, onAdd, onStart }: BrowserRailProps) {
  const { t } = useI18n();
  const rail = React.useRef<HTMLDivElement>(null);
  const pageIds = React.useMemo(() => new Set(tabs.filter(tab => /^https?:\/\//i.test(tab.url)).map(tab => tab.id)), [tabs]);
  const tabHint = useWorkspaceTabHint(pageIds, rail);
  const hintId = React.useId();
  const [scrollMode, setScrollMode] = React.useState(false);

  React.useEffect(() => {
    const win = rail.current?.ownerDocument.defaultView;
    if (!win) return;
    const shift = (event: KeyboardEvent) => setScrollMode(event.shiftKey);
    const blur = () => setScrollMode(false);
    win.addEventListener('keydown', shift);
    win.addEventListener('keyup', shift);
    win.addEventListener('blur', blur);
    return () => {
      win.removeEventListener('keydown', shift);
      win.removeEventListener('keyup', shift);
      win.removeEventListener('blur', blur);
    };
  }, []);

  React.useEffect(() => {
    const list = rail.current;
    const host = list?.ownerDocument.defaultView;
    if (!activeId || !list || !host) return;
    const active = list.querySelector<HTMLElement>(`[data-workspace-tab-id="${CSS.escape(activeId)}"]`);
    if (!active) return;
    // At icon width the viewport can shrink without resizing the selected tab.
    const observer = new host.ResizeObserver(() => {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    observer.observe(active);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeId]);

  return <div ref={rail} data-workspace-tab-rail="browser" className={`browser-tabs-list${scrollMode ? ' scroll-mode' : ''}`}
    style={{ '--browser-tab-count': Math.max(1, tabs.length) } as React.CSSProperties}
    onScroll={tabHint.hide}
    onPointerDownCapture={tabHint.suspend}
    onWheelCapture={event => {
      const el = event.currentTarget;
      if (!event.shiftKey || el.scrollWidth <= el.clientWidth + 1) return;
      event.preventDefault();
      el.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    }}>
    {tabs.map(tab => {
      const title = getBrowserTabTitle(tab, t);
      const hint = tab.isDiscarded ? t('browser.tab.discarded', { name: title }) : title;
      const isPage = pageIds.has(tab.id);
      const anchor = isPage && tabHint.hint?.id === tab.id ? tabHint.hint.anchor : null;
      return <button key={tab.id} type="button" data-workspace-tab-id={tab.id}
        className={`browser-tab-btn${tab.id === activeId ? ' active' : ''}`} aria-busy={tab.isLoading || undefined}
        data-discarded={tab.isDiscarded || undefined} title={isPage ? undefined : hint}
        aria-label={hint} aria-describedby={anchor ? hintId : undefined} aria-current={tab.id === activeId ? 'page' : undefined}
        onPointerEnter={event => { if (isPage && event.pointerType !== 'touch') tabHint.enter(event, tab.id); }}
        onPointerMove={event => { if (isPage && event.pointerType !== 'touch') tabHint.move(event, tab.id); }}
        onPointerLeave={tabHint.hide}
        onClick={event => {
          if (isPage && event.detail) tabHint.show(event, tab.id);
          onSelect(tab.id);
        }}
        onPointerDown={event => onStart(event.nativeEvent, tab.id)}>
        <BrowserTabVisual cacheOwnerKey={cacheOwnerKey} tab={tab} />
        <span className="browser-tab-title">{title}</span>
        {/* The compact close button occupies the icon slot. Drag starts on pointer
            movement and suppresses the click, so the whole tab stays draggable. */}
        <span role="button" data-tab-close tabIndex={0} aria-label={t('browser.tab.close', { name: title })} className="browser-tab-close"
          onClick={event => { event.stopPropagation(); onClose(tab.id); }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.stopPropagation();
              event.preventDefault();
              onClose(tab.id);
            }
          }}><OutlineIcon name="close" variant="rounded" inheritColor /></span>
        {anchor && <BrowserTabHint key={tab.url} id={hintId} tabId={tab.id} anchor={anchor} name={title}
          discarded={tab.isDiscarded} loading={tab.isLoading} />}
      </button>;
    })}
    <button type="button" className="browser-tabs-add" onClick={onAdd} title={t('browser.tab.add')} aria-label={t('browser.tab.add')}><OutlineIcon name="plus" variant="rounded" inheritColor /></button>
  </div>;
}
