import { useI18n } from '@/shared/i18n/react';
import { useLayoutEffect, useRef } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { buttonStyles, surfaceStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';

const SearchDialog = styled.dialog`
  box-sizing: border-box;
  inset: clamp(16px, 27vh, 300px) 0 auto;
  width: min(480px, calc(100vw - 28px));
  margin: 0 auto;
  padding: 0;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-large, 12px);
  box-shadow: var(--app-shadow);
  ${surfaceStyles('elevated')}
  ${textToneStyles('primary')}

  &::backdrop {
    background: rgba(0, 0, 0, 0.32);
  }

  &:has(input:focus-visible) {
    border-color: var(--app-focus-border);
  }
`;

const SearchBar = styled.div`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 8px 6px 14px;
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  min-height: 30px;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 14px;
  ${textToneStyles('primary')}

  &::placeholder {
    ${textToneStyles('muted')}
    opacity: 1;
  }

  &::-webkit-search-cancel-button {
    -webkit-appearance: none;
  }
`;

const CloseSearchButton = styled.button`
  ${buttonStyles('quiet')}
  display: grid;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-medium);
  cursor: pointer;
`;

export default function DirectorySearchDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropPressedRef = useRef(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    inputRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  return (
    <SearchDialog
      ref={dialogRef}
      aria-label={t('files.search.library')}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      onPointerDown={event => {
        backdropPressedRef.current = event.target === event.currentTarget;
      }}
      onClick={event => {
        if (backdropPressedRef.current && event.target === event.currentTarget) onClose();
      }}
    >
      <SearchBar>
        <OutlineIcon name="search" variant="rounded" />
        <SearchInput
          ref={inputRef}
          type="search"
          aria-label={t('files.search.library')}
          placeholder={t('files.search.library')}
          autoComplete="off"
          spellCheck={false}
        />
        <CloseSearchButton type="button" aria-label={t('files.search.close')} onClick={onClose}>
          <OutlineIcon name="close" variant="rounded" inheritColor />
        </CloseSearchButton>
      </SearchBar>
    </SearchDialog>
  );
}
