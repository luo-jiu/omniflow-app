import { useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import type { BrowserBookmarkSavedProps, BrowserBookmarkSavedResult } from '@/service/overlay/types';
import { useI18n } from '@/shared/i18n/react';
import { BookmarkLocationPicker } from './BookmarkFolderBrowser';

const Receipt = styled.section`
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 10px 8px 14px;
  max-width: calc(100vw - 16px);
  color: var(--app-text);
  background: var(--app-bg-popover);
  box-shadow: var(--app-shadow);
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-medium);
  font-size: 13px;
`;

export function BrowserBookmarkSavedPopover({ props, onResolve, onCancel, ownerDocument = document }: {
  props: BrowserBookmarkSavedProps;
  onResolve: (result: BrowserBookmarkSavedResult) => void;
  onCancel: () => void;
  ownerDocument?: Document;
}) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState(false);
  const action = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { action.current?.focus({ preventScroll: true }); }, []);
  if (choosing) {
    return <BookmarkLocationPicker bookmarks={props.folders} initialParentId={props.parentId} ownerDocument={ownerDocument}
      onCancel={onCancel} onConfirm={parentId => onResolve({ type: 'move', parentId })} />;
  }
  return <div style={{ position: 'fixed', inset: 0 }} onClick={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <Receipt data-browser-bookmark-saved="" role="dialog" aria-modal="true" aria-label={t('browser.bookmark.savedNotice')}
      style={{ top: `clamp(8px, calc(${props.anchor.bottomFraction * 100}vh + 6px), max(8px, calc(100vh - 56px)))`,
        right: `clamp(8px, ${(1 - props.anchor.rightFraction) * 100}vw, max(8px, calc(100vw - 220px)))` }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); onCancel(); }
        if (event.key === 'Tab') { event.preventDefault(); action.current?.focus(); }
      }}>
      <span>{t('browser.bookmark.savedNotice')}</span>
      <ThemeButton ref={action} type="button" onClick={() => setChoosing(true)}>{t('browser.bookmark.changeLocation')}</ThemeButton>
    </Receipt>
  </div>;
}
