import styled from 'styled-components';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { WorkspaceViewModeButton } from '@/components/ui/workspace-view-mode-controls';
import { fileResultsHeaderStyles, fileResultsScrollStyles } from '@/features/file-labels/components/file-results.styles';

export const ClearButton = styled(WorkspaceViewModeButton)`
  &&:not(:disabled) { color: var(--app-danger-text); }
  &&:hover:not(:disabled) { background: var(--app-danger-bg); }
`;

export const TrashPanel = styled.section`
  --actions-width: 69px;
  container: trash / inline-size;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
  user-select: none;

  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }
  .divider {
    flex: none;
    width: 1px;
    height: 14px;
    margin-inline: 2px;
    background: var(--app-border);
  }
  .trash-list { ${fileResultsScrollStyles} }
  .trash-surface {
    --striped-list-row-height: 28px;
  }
  .row {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 104px minmax(96px, 11%) minmax(138px, 17%) 166px var(--actions-width);
    align-items: center;
    column-gap: 16px;
    padding-inline: 8px;
    box-sizing: border-box;
    font-size: 12px;
    color: var(--app-text-secondary);
    white-space: nowrap;
  }
  .header-row {
    ${fileResultsHeaderStyles}
    > :first-child { padding-inline-start: 26px; color: var(--app-text); }
    .actions { justify-content: center; }
  }
  .item-row {
    height: var(--striped-list-row-height);
    scroll-margin-top: 32px;
  }
  .name, .storage {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .name-text > :first-child { flex: none; width: 22px; margin-inline-end: 4px; }
  .file-label-folder-artwork { translate: 0 -6.5%; }
  .name-text,
  .storage-more {
    ${focusVisibleStyles}
    border: none;
    background: transparent;
    padding: 0;
    font: inherit;
    color: inherit;
  }
  .name-text {
    display: flex;
    min-width: 0;
    align-items: center;
    min-height: 22px;
    border-radius: var(--app-radius-small);
    overflow: hidden;
    font-size: 13px;
    color: var(--app-text);
  }
  button.name-text:not(:disabled), .storage-more { cursor: pointer; }
  .basename, .bucket-name, .time, .type, .size {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .time, .size, .size-column { text-align: end; }
  .storage-more {
    flex: none;
    padding-inline: 4px;
    min-height: 20px;
    border-radius: var(--app-radius-small);
    background: color-mix(in srgb, var(--app-text) 7%, transparent);
  }
  .storage-more:hover { background: var(--app-control-selected-bg); }
  .unreachable { display: flex; color: var(--app-warning-text); }
  .icon-button {
    ${workspaceToolbarIconButtonStyles}
    color: var(--app-text-secondary);
    &:hover:not(:disabled) { color: var(--app-text-secondary); }
  }
  .danger:not(:disabled) { color: var(--app-danger-text); }
  .danger:hover:not(:disabled) {
    color: var(--app-danger-text);
    background: var(--app-danger-bg);
  }
  .empty-state {
    position: absolute;
    inset: 0;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 10px;
    color: var(--app-text-secondary);
  }
  .records-art { width: min(200px, 60%); max-height: 60%; align-self: end; color: var(--app-accent); }

  @container trash (width < 850px) {
    .row { grid-template-columns: minmax(0, 1fr) 86px minmax(96px, 20%) 164px var(--actions-width); column-gap: 10px; }
    .type { display: none; }
  }
  @container trash (width < 685px) {
    .row { grid-template-columns: minmax(0, 1fr) minmax(90px, 23%) 164px var(--actions-width); }
    .size, .size-column { display: none; }
  }
  @container trash (width < 560px) {
    .row { grid-template-columns: minmax(0, 1fr) 28% var(--actions-width); column-gap: 6px; }
    .time { display: none; }
  }
  @container trash (width < 410px) {
    .row { --actions-width: 57px; padding-inline: 2px; grid-template-columns: minmax(0, 1fr) 30% var(--actions-width); }
    .actions { gap: 0; }
    .actions .divider { margin: 0; }
  }
  @container trash (width < 300px) {
    .row { grid-template-columns: minmax(0, 1fr) var(--actions-width); }
    .storage { display: none; }
  }
`;

export const StorageDetails = styled.div`
  max-width: min(360px, 75vw);
  max-height: 40vh;
  overflow: auto;
  overflow-wrap: anywhere;
  padding: 8px 12px;
  color: var(--app-text);
  font-size: 12px;
  line-height: 1.5;
  > div + div { margin-top: 6px; }
  [data-unreachable] { color: var(--app-warning-text); }
`;
