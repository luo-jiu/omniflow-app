import styled from 'styled-components';
import { stripedListFillerStyles, stripedListPanelTableStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';

export const PlaylistWorkspace = styled.div`
  flex: 1 0 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  container-type: inline-size;
  &[hidden] { display: none; }
  h3 { margin: 0; }
  .playlist-heading {
    flex: none;
    border-block-start: 1px solid var(--app-border);
    padding-block-start: 8px;
  }
  .hls-playlist-detail-outlet { display: none; }
  &[data-expanded='true'] .hls-playlist-detail-outlet {
    display: flex;
    flex: 1 0 auto;
    min-width: 0;
    min-height: 0;
  }
`;

export const PlaylistTablePanel = styled.div`
  ${stripedListPanelTableStyles}
  ${fileNodeIconStyles}
  ${focusVisibleStyles}
  --striped-list-row-height: 34px;
  --playlist-header-height: 28px;
  box-sizing: border-box;
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  min-width: 0;
  min-height: calc(2px + var(--playlist-header-height) + 6 * var(--striped-list-row-height));
  overflow: clip;
  border-color: var(--app-border-strong);
  [data-expanded='true'] > & { flex-grow: 0; }
  table { flex: none; table-layout: fixed; font-variant-numeric: tabular-nums; }
  th, td { box-sizing: border-box; padding: 0 10px; text-align: start; }
  > table > thead > tr > th {
    position: sticky;
    top: 0;
    z-index: 1;
    height: var(--playlist-header-height);
    min-height: var(--playlist-header-height);
  }
  tbody tr { height: var(--striped-list-row-height); cursor: pointer; }
  tbody tr:hover:not(.is-selected) > * { background-color: var(--app-hover-bg); }
  .playlist-progress-column { width: 30%; }
  .playlist-destination-column { width: clamp(5.8rem, 12cqi, 9rem); }
  .playlist-destination-cell { font-size: 13px; color: var(--app-text-secondary); }
  .playlist-action-column { width: 7.4rem; }
  table:has(.playlist-actions[data-live='true']) .playlist-action-column { width: clamp(9rem, 18cqi, 13rem); }
  :is(.playlist-action-column, .playlist-action-cell) { padding-inline: 8px 16px; }
  .playlist-name {
    ${focusVisibleStyles}
    display: flex;
    align-items: center;
    width: 100%;
    min-width: 0;
    gap: 8px;
    height: var(--striped-list-row-height);
    appearance: none;
    padding: 0;
    background: transparent;
    border: 0;
    text-align: start;
    font: inherit;
    font-size: 13px;
    font-weight: 400;
    color: var(--app-text);
    cursor: pointer;
  }
  .playlist-name-text, .playlist-status {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .playlist-chevron { flex: none; font-size: 10px; color: var(--app-text-muted); }
  [aria-expanded='true'] .playlist-chevron { transform: rotate(90deg); }
  .playlist-progress-line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    line-height: 16px;
    color: var(--app-text-secondary);
  }
  .playlist-count { flex: none; }
  .playlist-progress-cell { padding-inline-end: 20px; }
  .playlist-progress-cell[data-state='error'] .playlist-status { color: var(--app-danger-text); }
  .playlist-progress-cell[data-state='success'] .playlist-status { color: var(--app-success-text); }
  progress { display: block; width: 100%; height: 4px; accent-color: var(--app-accent); }
  progress[value] { appearance: none; }
  progress::-webkit-progress-bar { background: var(--app-border-strong); border-radius: 999px; }
  progress::-webkit-progress-value { background: var(--app-accent); border-radius: 999px; }
  .playlist-actions { display: flex; align-items: center; gap: 8px; }
  .playlist-actions .semi-button {
    min-width: 0;
    height: 24px;
    border-radius: var(--app-radius-medium);
    font-size: 12px;
  }
  .playlist-actions .semi-button-content { overflow: hidden; text-overflow: ellipsis; }
  .playlist-remove { ${workspaceToolbarIconButtonStyles} flex: none; width: 26px; height: 26px; }
  @container (max-width: 32rem) {
    th, td { padding-inline: 5px; }
    .playlist-progress-cell { padding-inline-end: 7px; }
    .playlist-progress-column { width: 30%; }
    .playlist-destination-column { width: 5rem; }
    .playlist-action-column { width: 6.6rem; }
    table:has(.playlist-actions[data-live='true']) .playlist-action-column { width: clamp(6.8rem, 26cqi, 8.4rem); }
    :is(.playlist-action-column, .playlist-action-cell) { padding-inline: 4px 10px; }
    .playlist-name { gap: 5px; }
  }
  @container (max-width: 22rem) {
    .playlist-progress-column { width: 23%; }
    .playlist-destination-column { width: 4.4rem; }
    .playlist-progress-line { gap: 2px; }
    .playlist-count { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
`;

export const PlaylistFiller = styled.div`${stripedListFillerStyles}`;
