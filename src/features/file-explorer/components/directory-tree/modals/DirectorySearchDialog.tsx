import { useI18n } from '@/shared/i18n/react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { queryLibraryNames, type FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { readNodeFileLabelBadges, type FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { filePosition, fileWorkId } from '@/features/personal-activity/file-activity';
import { useActivitySummaries } from '@/features/personal-activity/hooks';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import OutlineIcon from '@/components/ui/outline-icon';
import { buttonStyles, surfaceStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';

const SearchDialog = styled.dialog`
  box-sizing: border-box;
  inset: clamp(16px, 27vh, 300px) 0 auto;
  width: min(600px, calc(100vw - 28px));
  max-height: 69vh;
  container: directory-search / inline-size;
  margin: 0 auto;
  padding: 0;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius-surface-large, 16px);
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

const SearchResults = styled.div`
  border-block-start: 1px solid var(--app-border);
  font-size: 12px;
  line-height: 17px;
  .search-columns, [role='option'] {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(110px, 32%);
    gap: 10px;
    align-items: center;
    padding: 6px 12px;
  }
  .search-columns, .path, .position, [role='status'] { ${textToneStyles('secondary')} }
  .position {
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  [role='status'] { padding: 16px; text-align: center; }
  [role='listbox'] {
    max-height: min(420px, 45vh);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  [role='option'] {
    cursor: pointer;
    &[aria-selected='true'] { background: var(--app-control-selected-bg); }
    &:hover { background: var(--app-hover-bg); }
  }
  .result-heading {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 13px;
    line-height: 19px;
  }
  .result-heading > span:first-child, .path, .position {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .pagination {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 4px 8px;
  }
  button {
    ${buttonStyles('quiet')}
    padding: 4px 8px;
    border: none;
    border-radius: var(--app-radius-medium);
    cursor: pointer;
    &:disabled { opacity: .5; cursor: default; }
  }
  @container directory-search (width <= 470px) {
    .search-columns { display: none; }
    [role='option'] { grid-template-columns: minmax(0, 1fr); gap: 0; }
    .position { text-align: start; height: 17px; }
  }
`;

interface Matches {
  entries: FileLabelResult[];
  nextCursor?: string;
  failed?: boolean;
  labels?: Map<number, FileLabelBadge[]>;
}

function useLibrarySearch(libraryId: number, keyword: string, cursor?: string) {
  const [result, setResult] = useState<{ key: string; page: Matches }>();
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([libraryId, keyword, cursor, retry]);
  useEffect(() => {
    if (!keyword) return;
    let disposed = false;
    const timer = setTimeout(async () => {
      try {
        const page = await queryLibraryNames(libraryId, keyword, cursor);
        if (disposed) return;
        setResult({ key, page });
        if (!page.entries.length) return;
        const badges = await readNodeFileLabelBadges(libraryId, page.entries.map(row => row.id)).catch(() => []);
        const labels = new Map(badges.map(row => [row.nodeId, row.tags]));
        if (!disposed) setResult({ key, page: { ...page, labels } });
      } catch {
        if (!disposed) setResult({ key, page: { entries: [], failed: true } });
      }
    }, cursor ? 0 : 200);
    return () => { disposed = true; clearTimeout(timer); };
  }, [cursor, key, keyword, libraryId]);
  return { page: result?.key === key ? result.page : undefined, retry: () => setRetry(x => x + 1) };
}

interface DirectorySearchProps {
  libraryId: number;
  onClose: () => void;
  onLocate: (nodeId: number) => void;
}

export default function DirectorySearchDialog({ libraryId, onClose, onLocate }: DirectorySearchProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropPressedRef = useRef(false);
  const [value, setValue] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const listId = useId();
  const keyword = value.trim();
  const { page, retry } = useLibrarySearch(libraryId, keyword, cursors.at(-1));
  const rows = page?.entries ?? [];
  const summaries = useActivitySummaries(libraryId, rows.map(fileWorkId));
  const activeId = rows[selected] ? listId + '-' + rows[selected].id : undefined;

  useLayoutEffect(() => {
    if (activeId) inputRef.current?.ownerDocument.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const changePage = (next: string[]) => {
    setCursors(next);
    setSelected(0);
    inputRef.current?.focus({ preventScroll: true });
  };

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
          role="combobox"
          value={value}
          aria-expanded={rows.length > 0}
          aria-controls={rows.length ? listId : undefined}
          aria-activedescendant={activeId}
          onChange={event => {
            setValue(event.currentTarget.value);
            setSelected(0);
            setCursors([]);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !rows.length) return;
            if (event.key === 'Enter') {
              if (!event.repeat) onLocate(rows[selected].id);
            } else if (event.key === 'ArrowDown') setSelected(i => Math.min(rows.length - 1, i + 1));
            else if (event.key === 'ArrowUp') setSelected(i => Math.max(0, i - 1));
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
          aria-label={t('files.search.library')}
          placeholder={t('files.search.library')}
          autoComplete="off"
          spellCheck={false}
        />
        <CloseSearchButton type="button" aria-label={t('files.search.close')} onClick={onClose}>
          <OutlineIcon name="close" variant="rounded" inheritColor />
        </CloseSearchButton>
      </SearchBar>
      {keyword && <SearchResults>
        {!page ? <div role="status">{t('tags.results.loading')}</div>
          : page.failed ? <div role="status">
            {t('files.search.failed')} <button type="button" onClick={retry}>{t('common.retry')}</button>
          </div>
            : !rows.length ? <div role="status">{t('files.search.noMatches')}</div>
              : <>
                <div className="search-columns" aria-hidden="true">
                  <span>{t('activity-cards.name')}</span>
                  <span className="position">{t('activity-cards.position')}</span>
                </div>
                <div id={listId} role="listbox" aria-label={t('files.search.library')}>
                  {rows.map((row, index) => {
                    const name = row.type === 'file' ? buildFileFullName(row.name, row.ext) : row.name;
                    const position = filePosition(summaries.get(fileWorkId(row)), t);
                    return <div key={row.id} role="option" id={listId + '-' + row.id} aria-selected={index === selected}
                      onMouseDown={event => event.preventDefault()} onClick={() => onLocate(row.id)}>
                      <div title={row.path || name}>
                        <div className="result-heading">
                          <span>{name}</span>
                          <FileLabelDots tags={page.labels?.get(row.id)} />
                        </div>
                        {row.path && <div className="path">{row.path}</div>}
                      </div>
                      <span className="position" title={position || undefined}>{position}</span>
                    </div>;
                  })}
                </div>
              </>}
        {(cursors.length > 0 || page?.nextCursor) && <div className="pagination">
          <button type="button" disabled={!cursors.length} onClick={() => changePage(cursors.slice(0, -1))}>
            {t('files.search.previous')}
          </button>
          <button type="button" disabled={!page?.nextCursor} onClick={() => {
            if (page?.nextCursor) changePage([...cursors, page.nextCursor]);
          }}>{t('files.search.next')}</button>
        </div>}
      </SearchResults>}
    </SearchDialog>
  );
}
