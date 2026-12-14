import { useI18n } from '@/shared/i18n/react';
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
    onWheelCapture={event => {
      const el = event.currentTarget;
      if (!event.shiftKey || el.scrollWidth <= el.clientWidth + 1) return;
      event.preventDefault();
      el.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    }}>
    {tabs.map(tab => {
      const title = getBrowserTabTitle(tab, t);
      return <button key={tab.id} type="button" data-workspace-tab-id={tab.id}
        className={`browser-tab-btn${tab.id === activeId ? ' active' : ''}`} aria-busy={tab.isLoading || undefined}
        title={title} aria-label={title} aria-current={tab.id === activeId ? 'page' : undefined}
        onClick={() => onSelect(tab.id)}
        onPointerDown={event => onStart(event.nativeEvent, tab.id)}>
        <BrowserTabVisual cacheOwnerKey={cacheOwnerKey} tab={tab} />
        <span className="browser-tab-title">{title}</span>
        {/* The compact close button occupies the icon slot. Drag starts on pointer
            movement and suppresses the click, so the whole tab stays draggable. */}
        <span role="button" tabIndex={0} aria-label={t('browser.tab.close', { name: title })} className="browser-tab-close"
          onClick={event => { event.stopPropagation(); onClose(tab.id); }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.stopPropagation();
              event.preventDefault();
              onClose(tab.id);
            }
          }}><OutlineIcon name="close" variant="rounded" inheritColor /></span>
      </button>;
    })}
    <button type="button" className="browser-tabs-add" onClick={onAdd} title={t('browser.tab.add')} aria-label={t('browser.tab.add')}><OutlineIcon name="plus" variant="rounded" inheritColor /></button>
  </div>;
}
