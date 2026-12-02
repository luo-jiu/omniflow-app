import React from 'react';
import { IconClose, IconPlus } from '@douyinfe/semi-icons';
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
    if (!activeId) return;
    rail.current?.querySelector<HTMLElement>(`[data-workspace-tab-id="${CSS.escape(activeId)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return <div ref={rail} data-workspace-tab-rail="browser" className={`browser-tabs-list${scrollMode ? ' scroll-mode' : ''}`}
    onWheelCapture={event => {
      const el = event.currentTarget;
      if (!event.shiftKey || el.scrollWidth <= el.clientWidth + 1) return;
      event.preventDefault();
      el.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    }}>
    {tabs.map(tab => <button key={tab.id} type="button" data-workspace-tab-id={tab.id}
      className={`browser-tab-btn${tab.id === activeId ? ' active' : ''}`} aria-busy={tab.isLoading || undefined}
      title={tab.title || tab.url || '新标签页'} onClick={() => onSelect(tab.id)}
      onPointerDown={event => onStart(event.nativeEvent, tab.id)}>
      <BrowserTabVisual cacheOwnerKey={cacheOwnerKey} tab={tab} />
      <span className="browser-tab-title">{tab.title || tab.url || '新标签页'}</span>
      <span role="button" tabIndex={0} aria-label={`关闭 ${tab.title || '新标签页'}`} className="browser-tab-close"
        onPointerDown={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); onClose(tab.id); }}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation();
            event.preventDefault();
            onClose(tab.id);
          }
        }}><IconClose /></span>
    </button>)}
    <button type="button" className="browser-tabs-add" onClick={onAdd} title="新建浏览器标签"><IconPlus /></button>
  </div>;
}
