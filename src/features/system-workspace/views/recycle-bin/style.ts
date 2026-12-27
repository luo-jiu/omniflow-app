import styled from 'styled-components';
import { RecordsPanel } from '@/components/ui/records-page';
import { stripedListPageHeaderStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';

export const TrashPanel = styled(RecordsPanel)`
  ${stripedListStyles}
  --striped-list-surface: transparent;
  --striped-list-row-height: auto;
  --row-inset: 18px;
  font-size: 13px;
  line-height: 1.45;

  .trash-tools,
  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }
  .trash-tools {
    padding: 10px 10px 10px var(--row-inset);
    border-bottom: 1px solid var(--app-border);
  }
  .summary {
    margin-right: auto;
    font-weight: 600;
  }
  .trash-tools button { min-height: 32px; }
  .divider {
    flex: none;
    width: 1px;
    height: 15px;
    margin-inline: 4px;
    background: var(--app-border);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 8% minmax(162px, 20%) 84px 170px;
    align-items: center;
    column-gap: 12px;
    padding-inline: var(--row-inset);
    box-sizing: border-box;
  }
  .header-row {
    ${stripedListPageHeaderStyles}
    background: var(--striped-list-stripe);
  }
  .item-row {
    ${stripedListRowStyles}
    min-height: 64px;
    padding-block: 10px;
    color: var(--app-text-secondary);
  }
  .name {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .node-icon, .node-icon img {
    display: block;
    flex: none;
    width: 26px;
    height: 26px;
    object-fit: contain;
  }
  .name-details { min-width: 0; }
  .name-text,
  .storage-more {
    ${focusVisibleStyles}
    border: none;
    background: transparent;
    padding: 0;
    font: inherit;
  }
  .name-text {
    display: flex;
    align-items: center;
    max-width: 100%;
    min-height: 22px;
    font-size: 14px;
    font-weight: 550;
    color: var(--app-text);
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
  }
  button.name-text:not(:disabled), .storage-more { cursor: pointer; }
  button.name-text:hover:not(:disabled), .storage-more { color: var(--app-accent); }
  .name-text span,
  .storage-location-text,
  .time,
  .size {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 6px;
    margin-top: 2px;
    font-size: 12px;
  }
  .storage-location-text {
    flex: 1 1 48px;
    min-width: 0;
    max-width: 100%;
  }
  .name-meta[data-expanded="true"] { flex-direction: column; align-items: flex-start; }
  .name-meta[data-expanded="true"] .storage-location-text {
    flex: auto;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .icon-button, .preview-button {
    ${workspaceToolbarIconButtonStyles}
    width: 32px;
    height: 32px;
    color: var(--app-text-secondary);
  }
  .preview-button {
    width: auto;
    gap: 5px;
    padding-inline: 8px;
    font: inherit;
    font-weight: 500;
    color: var(--app-accent);
  }
  .preview-button:hover:not(:disabled) {
    color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 10%, transparent);
  }
  .danger:not(:disabled) { color: var(--app-danger-text); }
  .danger:hover:not(:disabled) {
    color: var(--app-danger-text);
    background: var(--app-danger-bg);
  }
  .empty-state {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 12px;
    min-height: 180px;
    padding: 16px;
    color: var(--app-text-secondary);
    font-size: 14px;
  }
  .empty-icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: var(--app-radius-surface-large);
    color: var(--app-accent);
    background: color-mix(in srgb, currentColor 9%, transparent);
  }

  @container records (max-width: 750px) {
    --row-inset: 12px;
    .row {
      grid-template-columns: minmax(0, 1fr) 48px 156px 76px 118px;
      column-gap: 8px;
    }
    .preview-button { width: 32px; padding: 0; }
    .preview-button .action-label { display: none; }
  }
  @container records (max-width: 610px) {
    .header-row { display: none; }
    .item-row {
      grid-template-columns: auto auto minmax(0, 1fr) 118px;
      grid-template-areas: "name name name actions" "type time size actions";
      row-gap: 4px;
      font-size: 12px;
    }
    .name { grid-area: name; }
    .actions { grid-area: actions; }
    .type { grid-area: type; margin-left: 36px; }
    .time { grid-area: time; }
    .size { grid-area: size; }
  }
  @container records (max-width: 470px) {
    .item-row {
      grid-template-columns: auto minmax(0, 1fr) 118px;
      grid-template-areas: "name name name" "type size actions" "time time actions";
      row-gap: 2px;
    }
    .time { margin-left: 36px; }
    .name { margin-bottom: 2px; }
  }
  @container records (max-width: 350px) {
    .trash-tools .action-label { display: none; }
    .item-row {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas: "name name" "type size" "time time" "actions actions";
    }
  }
`;
