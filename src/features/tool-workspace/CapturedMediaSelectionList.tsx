import type { ReactNode } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { stripedListFillerStyles, stripedListPanelTableStyles } from '@/components/ui/striped-list-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';
import { useI18n } from '@/shared/i18n/react';
import { formatSize } from '@/utils/formatSize';
import { MediaActionBar } from './styles';

const Selection = styled.div`
  min-width: 0;
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  container-type: inline-size;
`;

const ResourceTable = styled.div`
  ${stripedListPanelTableStyles}
  ${fileNodeIconStyles}
  --striped-list-row-height: 28px;
  border-color: var(--app-border-strong);
  flex: 1;
  min-height: 56px;
  display: flex;
  flex-direction: column;
  table { flex: none; table-layout: fixed; }
  > table > thead > tr > th {
    height: 28px;
    min-height: 28px;
    position: sticky;
    top: 0;
    z-index: 1;
  }
  th, td {
    padding: 0 8px;
    text-align: start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  tbody tr { height: var(--striped-list-row-height); }
  td { font-size: 13px; color: var(--app-text-secondary); }
  .name { font-size: 13px; font-weight: 400; color: var(--app-text); }
  .name-label {
    display: flex;
    align-items: center;
    min-height: 26px;
    padding-inline-start: 6px;
    gap: 9px;
    cursor: pointer;
  }
  .name-label:has(input:disabled) { cursor: default; }
  .name-label input {
    appearance: none;
    display: grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    margin: 0;
    margin-inline-end: 3px;
    width: 13px;
    height: 13px;
    border: 1px solid var(--app-text-muted);
    border-radius: 50%;
    background: transparent;
    cursor: inherit;
  }
  .name-label input:focus-visible {
    outline: 2px solid var(--app-focus-border, var(--app-accent));
    outline-offset: 3px;
  }
  .name-label input:checked, .name-label input:indeterminate {
    border-color: var(--app-accent);
    background: var(--app-accent);
    color: var(--app-accent-foreground);
  }
  .name-label input:checked::before {
    content: '';
    box-sizing: border-box;
    width: 7px;
    height: 4px;
    border-left: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: translateY(-1px) rotate(-45deg);
  }
  .name-label input:indeterminate::before {
    content: '';
    width: 6px;
    border-bottom: 2px solid currentColor;
  }
  .name-label input:disabled {
    border-color: var(--app-text-disabled);
    opacity: 0.5;
  }
  .name-text { min-width: 0; }
  .filename { display: block; overflow: hidden; text-overflow: ellipsis; }
  .type, .format, .source { width: clamp(4rem, 10cqi, 8rem); }
  .size { width: 6rem; text-align: end; font-variant-numeric: tabular-nums; }
  .row-action {
    box-sizing: border-box;
    width: 44px;
    padding-inline: 6px 10px;
  }
  .compact-meta { display: none; }
  .row-remove {
    ${workspaceToolbarIconButtonStyles}
    display: flex;
    border-width: 2px;
    &:hover:not(:disabled) { background-clip: padding-box; }
  }

  @media (hover: hover) {
    .row-remove { opacity: 0; }
    tr:hover .row-remove, tr:focus-within .row-remove { opacity: 1; }
  }

  @container (max-width: 36rem) {
    --striped-list-row-height: 36px;
    .filename { line-height: 17px; }
    .type, .format, .source { display: none; }
    .size { width: 5rem; }
    .compact-meta {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 12px;
      line-height: 15px;
      color: var(--app-text-secondary);
    }
  }
`;

const EmptyStripes = styled.div`
  ${stripedListFillerStyles}
`;

export interface MediaProcessingTableRow {
  id: string;
  name: string;
  type: string;
  format?: string;
  source: string;
  size?: number | null;
  title?: string;
  mimeType?: string;
  mediaRole?: 'audio' | 'video';
  parentBuiltInType?: string | null;
}

interface Props {
  rows: readonly MediaProcessingTableRow[];
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onRemove: (id: string) => void;
  actions?: ReactNode;
}

export function CapturedMediaSelectionList({ rows, selectedIds, onToggle, onToggleAll, onRemove, actions }: Props) {
  const { t, locale } = useI18n();
  const all = rows.length > 0 && rows.every(row => selectedIds.has(row.id));
  const mixed = !all && rows.some(row => selectedIds.has(row.id));
  return <Selection>
    <ResourceTable>
      <table aria-label={t('media.capture.direct')}>
        <thead><tr>
          <th scope="col">
            <label className="name-label">
              <input type="checkbox" aria-label={t('media.capture.selectionList.toggleAll')}
                checked={all} disabled={rows.length === 0} onChange={onToggleAll}
                ref={input => { if (input) input.indeterminate = mixed; }} />
              {t('media.capture.selectionList.name', { count: rows.length })}
            </label>
          </th>
          <th scope="col" className="type">{t('media.capture.selectionList.type')}</th>
          <th scope="col" className="format">{t('media.capture.selectionList.format')}</th>
          <th scope="col" className="source">{t('media.capture.selectionList.source')}</th>
          <th scope="col" className="size">{t('media.capture.selectionList.size')}</th>
          <th scope="col" className="row-action" aria-label={t('media.capture.selectionList.actions')} />
        </tr></thead>
        <tbody>{rows.map(row => {
          const removeLabel = t('media.capture.selectionList.remove', { name: row.name });
          return <tr key={row.id}>
            <th scope="row" className="name">
              <label className="name-label">
                <input type="checkbox" aria-label={row.name}
                  checked={selectedIds.has(row.id)} onChange={() => onToggle(row.id)} />
                <span aria-hidden="true">
                  {getFileNodeIcon(row.format, row.name, {
                    mimeType: row.mimeType, parentBuiltInType: row.parentBuiltInType, previewKind: row.mediaRole,
                  })}
                </span>
                <span className="name-text">
                  <span className="filename" title={row.title || row.name}>{row.name}</span>
                  <span className="compact-meta">{[row.type, row.format, row.source].filter(Boolean).join(' · ')}</span>
                </span>
              </label>
            </th>
            <td className="type">{row.type}</td>
            <td className="format" title={row.mimeType || row.format}>{row.format || '—'}</td>
            <td className="source">{row.source}</td>
            <td className="size">{row.size == null ? t('capture.card.unknownSize') : formatSize(row.size, locale)}</td>
            <td className="row-action">
              <button type="button" className="row-remove" aria-label={removeLabel} title={removeLabel} onClick={() => onRemove(row.id)}>
                <OutlineIcon name="trash" variant="rounded" inheritColor />
              </button>
            </td>
          </tr>;
        })}</tbody>
      </table>
      <EmptyStripes aria-hidden="true" data-first-row={rows.length % 2 === 0 ? 'plain' : 'stripe'} />
    </ResourceTable>
    {actions && <MediaActionBar className="selection-actions">{actions}</MediaActionBar>}
  </Selection>;
}
