import styled from 'styled-components'
import { stripedListFillerStyles, stripedListPanelTableStyles } from '@/components/ui/striped-list-styles'
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles'
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar'
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles'
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles'

export const FragmentSection = styled.section`
  min-width: 0;
  min-height: 0;
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 8px;
  container-type: inline-size;
  .fragment-heading, .fragment-feedback {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .fragment-heading > [role='group'] { margin-inline-start: auto; }
  .snapshot-label { color: var(--app-text-secondary); font-size: 12px; }
  .fragment-icon-button { ${workspaceToolbarIconButtonStyles} }
`

export const FragmentTablePanel = styled.div`
  ${stripedListPanelTableStyles}
  ${workspaceScrollbarStyles}
  ${fileNodeIconStyles}
  ${focusVisibleStyles}
  --striped-list-row-height: 28px;
  --fragment-min-height: calc(30px + 12 * var(--striped-list-row-height));
  box-sizing: border-box;
  min-height: var(--fragment-min-height);
  max-height: max(var(--fragment-min-height), 85dvh);
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
  border-color: var(--app-border-strong);
  scroll-padding-block-start: 28px;
  overflow-anchor: none;

  table { flex: none; table-layout: fixed; font-variant-numeric: tabular-nums; }
  > table > thead > tr > th {
    height: 28px;
    min-height: 28px;
    position: sticky;
    top: 0;
    z-index: 1;
  }
  th, td { box-sizing: border-box; padding: 0 8px; text-align: start; }
  tbody tr { height: var(--striped-list-row-height); }
  tbody :is(th, td) { font-size: 13px; font-weight: 400; color: var(--app-text-secondary); }
  .fragment-number { width: 4.5em; }
  .fragment-filename { display: flex; align-items: center; gap: 9px; min-width: 0; color: var(--app-text); }
  .fragment-filename > span:last-child { min-width: 0; }
  .fragment-filename-text { user-select: none; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fragment-compact-duration { display: none; }
  .fragment-duration { width: 6.5em; padding-inline-end: 12px; text-align: end; }
  .fragment-state { width: 9rem; padding-inline-start: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  [data-state='2'] { color: var(--app-success-text); }
  [data-state='3'] { color: var(--app-danger-text); }
  .fragment-action { width: 9em; text-align: end; padding-inline: 6px 10px; }
  .fragment-retry-one {
    display: flex;
    margin-inline-start: auto;
    border-width: 2px;
    &:hover:not(:disabled) { background-clip: padding-box; }
  }
  .fragment-retry-all {
    ${workspaceToolbarIconButtonStyles}
    gap: 4px;
    width: auto;
    height: 26px;
    padding-inline: 6px;
    font: inherit;
    color: var(--app-text);
  }
  @media (hover: hover) {
    .fragment-retry-one { opacity: 0; }
    tr:hover .fragment-retry-one, tr:focus-within .fragment-retry-one { opacity: 1; }
  }
  @container (max-width: 36rem) {
    .fragment-action { width: 44px; }
    .fragment-retry-all { width: 28px; padding: 0; }
    .fragment-retry-all .retry-label { display: none; }
  }
  @container (max-width: 27rem) {
    --striped-list-row-height: 36px;
    th, td { padding-inline: 5px; }
    .fragment-number { width: 3.5em; }
    .fragment-filename { gap: 5px; }
    .fragment-filename-text { line-height: 17px; }
    .fragment-duration { display: none; }
    .fragment-state { width: 7em; padding-inline-start: 5px; }
    .fragment-compact-duration { display: block; color: var(--app-text-secondary); font-size: 12px; line-height: 15px; }
  }
`

export const FragmentFiller = styled.div`
  ${stripedListFillerStyles}
`
