import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styled, { StyleSheetManager } from 'styled-components';
import { measureAddressPopup, openAddressPopup } from '../services/browser-address-popup';
import OutlineIcon from '@/components/ui/outline-icon';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import type { BrowserAddressSuggestion } from '@/shared/browser-history';
import { useI18n } from '@/shared/i18n/react';

const SuggestionList = styled.div`
  ${workspaceScrollbarStyles}
  box-sizing: border-box;
  position: fixed;
  z-index: 1050;
  container: address-history / inline-size;
  overflow: auto;
  overscroll-behavior: contain;
  min-width: 0;
  padding: 3px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-medium);
  box-shadow: var(--app-shadow);
  background: var(--app-bg-popover);
  color: var(--app-text);
  -webkit-app-region: no-drag;

  &[data-address-surface='accessibility'] {
    width: 1px;
    height: 1px;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip-path: inset(50%);
    pointer-events: none;
  }
  .address-suggestion-row { position: relative; }
  [role='option'] {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    height: 32px;
    box-sizing: border-box;
    padding: 4px 8px;
    padding-inline-end: 36px;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    text-align: start;
    cursor: pointer;
  }
  .address-suggestion-row:hover [aria-selected='false'] { background: var(--app-hover-bg); }
  [role='option'][aria-selected='true'] { background: var(--app-control-selected-bg); }
  .address-suggestion-remove {
    position: absolute;
    inset-inline-end: 4px;
    top: 4px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-secondary);
    visibility: hidden;
    cursor: pointer;
  }
  .address-suggestion-row:hover .address-suggestion-remove,
  [aria-selected='true'] + .address-suggestion-remove { visibility: visible; }
  .address-suggestion-remove:hover {
    background: color-mix(in srgb, var(--app-text) 12%, transparent);
    color: var(--app-text);
  }
  img { flex: none; object-fit: contain; }
  .address-suggestion-title, .address-suggestion-url {
    display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .address-suggestion-title { flex: 0 1 auto; max-width: 56%; }
  .address-suggestion-url { flex: 1; color: var(--app-text-secondary); font-size: 12px; }
  &[data-inline] {
    position: static;
    min-height: 0;
    padding: 0 var(--suggestion-inset);
    margin-bottom: var(--suggestion-inset);
    border: 0;
    /* The field and list share the search box's rounded outer edge. */
    border-radius: 0;
    box-shadow: none;
    background: transparent;

    [role='option'] {
      height: var(--suggestion-height);
      padding-inline: 9px 40px;
      gap: 12px;
      border-radius: var(--app-radius-medium);
      font-size: 14px;
    }
    img { border-radius: var(--app-radius-small); }
    .address-suggestion-url { font-size: 13px; }
    .address-suggestion-remove { top: 8px; inset-inline-end: 5px; }
  }

  @container address-history (max-width: 520px) {
    .address-suggestion-title { max-width: 48%; }
    .address-suggestion-scheme {
      position: absolute;
      width: 1px;
      height: 1px;
      clip-path: inset(50%);
      overflow: hidden;
    }
  }
`;

interface SuggestionsProps {
  input: React.RefObject<HTMLInputElement>;
  id: string;
  rows: BrowserAddressSuggestion[];
  selected: number;
  reservedCount: number;
  nativeTab?: string | null;
  inline?: boolean;
  onChoose: (url: string) => void;
  onRemove: (row: BrowserAddressSuggestion) => void;
  onDismiss: () => void;
}

function keepInputFocused(event: React.MouseEvent) {
  if (event.button === 0) event.preventDefault();
}

export function BrowserAddressSuggestions({ input, id, rows, reservedCount, selected, onChoose, onRemove, onDismiss, nativeTab, inline }: SuggestionsProps) {
  const { t } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const [popup, setPopup] = useState<ReturnType<typeof openAddressPopup>>(null);
  const count = rows.length || reservedCount;

  useLayoutEffect(() => {
    if (!input.current || !nativeTab) return;
    const surface = openAddressPopup(input.current, nativeTab, () => dismiss.current());
    if (!surface) {
      dismiss.current();
      return;
    }
    setPopup(surface);
    return () => surface.close();
  }, [input, nativeTab]);

  useLayoutEffect(() => {
    if (inline) return;
    const field = input.current;
    const visibleList = list.current;
    const owner = field?.ownerDocument.defaultView;
    const container = field?.closest('[role="toolbar"]');
    if (!field || !visibleList || !owner || !container) return;
    const align = () => {
      const layout = measureAddressPopup(field, container, count);
      const { x, y, width, height } = layout.list;
      Object.assign(visibleList.style, {
        left: (x - (popup ? layout.frame.x : 0)) + 'px',
        top: (y - (popup ? layout.frame.y : 0)) + 'px',
        width: width + 'px', height: height + 'px',
      });
      popup?.place(layout.frame);
    };
    align();
    const observer = new owner.ResizeObserver(align);
    observer.observe(field);
    observer.observe(container);
    owner.addEventListener('resize', align);
    // A scroll event in the floating list itself never moves its anchor.
    const scroll = (event: Event) => { if (event.target !== visibleList) align(); };
    field.ownerDocument.addEventListener('scroll', scroll, true);
    return () => {
      observer.disconnect();
      owner.removeEventListener('resize', align);
      field.ownerDocument.removeEventListener('scroll', scroll, true);
    };
  }, [input, popup, count, inline]);
  useLayoutEffect(() => {
    const element = list.current;
    const row = element?.children.item(selected);
    if (!element || !row) return;
    const bounds = element.getBoundingClientRect(), target = row.getBoundingClientRect();
    if (target.top < bounds.top) element.scrollTop += target.top - bounds.top;
    if (target.bottom > bounds.bottom) element.scrollTop += target.bottom - bounds.bottom;
  }, [selected, popup]);

  const renderList = (surface: 'document' | 'accessibility' | 'native') => <SuggestionList
    id={id} className="browser-address-suggestions" role="listbox" data-address-surface={surface}
    data-inline={inline || undefined}
    style={inline ? { height: `calc(${count} * var(--suggestion-height))` } : undefined}
    aria-hidden={surface === 'native' || undefined} aria-busy={reservedCount > 0 || undefined}
    aria-label={t('browser.address.historySuggestions')} ref={surface === 'accessibility' ? undefined : list}>
    {rows.map((row, index) => {
      const scheme = row.url.match(/^https?:\/\//i)?.[0] ?? '';
      const removeLabel = t('browser.address.removeFromHistory', { url: row.url });
      return <div className="address-suggestion-row" role="presentation" key={row.url}
        onPointerDown={keepInputFocused} onMouseDown={keepInputFocused}>
        <button type="button" role="option" tabIndex={-1}
          id={id + '-' + index} aria-selected={selected === index} aria-keyshortcuts="Shift+Delete"
          title={row.title && row.title !== row.url ? [row.title, row.url].join('\n') : row.url}
          onClick={() => onChoose(row.url)}>
          {row.iconUrl.startsWith('data:image/png;base64,') ? <img src={row.iconUrl} alt="" width={16} height={16} />
            : <OutlineIcon name="history" inheritColor />}
          {row.title && row.title !== row.url && <span className="address-suggestion-title">{row.title}</span>}
          <span className="address-suggestion-url"><span className="address-suggestion-scheme">{scheme}</span>{row.url.slice(scheme.length)}</span>
        </button>
        {surface !== 'accessibility' && <button key={row.removeToken} className="address-suggestion-remove" type="button" tabIndex={-1}
          title={removeLabel} aria-label={removeLabel} onClick={event => {
            event.stopPropagation();
            onRemove(row);
          }}>
          <OutlineIcon name="close" variant="rounded" inheritColor />
        </button>}
      </div>;
    })}
  </SuggestionList>;

  if (nativeTab) return <>
    {renderList('accessibility')}
    {popup && createPortal(<StyleSheetManager target={popup.target.head}>{renderList('native')}</StyleSheetManager>, popup.target.body)}
  </>;
  if (inline) return renderList('document');
  const ownerBody = input.current?.ownerDocument.body;
  return ownerBody ? createPortal(renderList('document'), ownerBody) : renderList('document');
}
