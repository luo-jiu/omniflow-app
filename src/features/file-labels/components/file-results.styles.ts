import styled, { css } from 'styled-components';
import { stripedListFillerStyles, stripedListPageHeaderStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { workspaceScrollFade } from '@/components/ui/workspace-scroll-fade';
import { DISCLOSURE_MS } from '../hooks/useFileResultTree';
import { fileIconGridStyles } from './file-icon-grid.styles';

export const FileResultsGrid = styled.ul`
  ${fileIconGridStyles}
  margin: 0;
  padding: 10px 3px 3px;
  list-style: none;
  flex: none;
  .result-caption {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    max-width: 100%;
  }
  .result-position {
    font-size: 12px;
    line-height: 17px;
    height: 17px;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--app-text-secondary);
    font-variant-numeric: tabular-nums;
  }
`;

export const fileResultsScrollStyles = css`
  ${workspaceScrollbarStyles}
  /* File selection belongs to the grid/list, including text rendered in thumbnails. */
  user-select: none;
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  flex: 1 1 auto;
  overflow: auto;
  padding: 0 10px 8px;
  &:has(> ${FileResultsGrid}) { padding-inline: 8px; }
  &:has(> .result-columns) { overflow-anchor: none; }
`;

const resultColumnStyles = css`
  --result-disclosure-width: 18px;
  --result-icon-width: 22px;
  --result-icon-gap: 2px;
  display: grid;
  --position-width: clamp(110px, 21%, 256px);
  grid-template-columns: minmax(0, 1fr) 82px 114px 50px var(--position-width) 124px;
  column-gap: 12px;
  .result-size, .result-date { text-align: end; }
  .result-date { padding-inline-end: 8px; }
  .result-position {
    color: var(--app-text-secondary);
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12px;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
  }
  @container file-results (width < 830px) {
    grid-template-columns: minmax(0, 1fr) 94px 46px var(--position-width) 124px;
    column-gap: 8px;
    .result-size { display: none; }
  }
  @container file-results (width < 676px) {
    grid-template-columns: minmax(0, 1fr) 46px var(--position-width) 124px;
    .result-kind { display: none; }
  }
  @container file-results (width <= 470px) {
    grid-template-columns: minmax(0, 1fr) 46px 120px;
    column-gap: 5px;
    .result-open {
      grid-template-rows: 20px 16px;
      align-content: center;
      > .result-entry { grid-area: 1 / 1; }
      > .result-labels { grid-area: 1 / 2 / -1; }
      > .result-date { grid-area: 1 / 3 / -1; }
      > .result-position {
        grid-area: 2 / 1;
        padding-inline-start: calc(var(--result-disclosure-width) + var(--result-indent) + var(--result-icon-width) + var(--result-icon-gap));
        text-align: left;
      }
    }
  }
  @container file-results (width < 364px) {
    grid-template-columns: minmax(0, 1fr) 46px;
    .result-date { display: none; }
  }
`;

export const fileResultsHeaderStyles = css`
  ${stripedListPageHeaderStyles}
  flex-shrink: 0;
  min-height: 30px;
  align-items: center;
  white-space: nowrap;
  position: sticky;
  z-index: 2;
  top: 0;
  background: var(--workspace-heading, var(--app-bg));
  & { background-attachment: fixed; }
  &::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    top: calc(100% + 1px);
    height: 5px;
    background: var(--workspace-heading, var(--app-bg));
    mask-image: ${workspaceScrollFade(5)};
    pointer-events: none;
  }
  &::after { background-attachment: fixed; }
`;

export const FileResultsColumns = styled.div`
  ${fileResultsHeaderStyles}
  ${resultColumnStyles}
  @container file-results (width <= 470px) { > .result-position { display: none; } }
  > :first-child {
    margin-inline-start: calc(var(--result-disclosure-width) + var(--result-icon-width) + var(--result-icon-gap));
    color: var(--app-text);
  }
`;

export const FileResultsTile = styled.li`
  display: grid;
  grid-row: span 2;
  grid-template-rows: subgrid;
  grid-template-columns: minmax(0, 1fr);
  align-self: stretch;
  min-width: 0;
`;

export const FileResultsSurface = styled.div`
  ${stripedListStyles}
  --striped-list-row-height: 22px;
  @container file-results (width <= 470px) { --striped-list-row-height: 40px; }
  position: relative;
  flex: 1 0 auto;
`;

// Anchor stripes to the whole list, independent of the number of mounted child rows.
export const FileResultsFiller = styled.div`
  ${stripedListFillerStyles}
  position: absolute;
  inset: 0;
`;

export const FileResultsList = styled.ul`
  ${resultColumnStyles}
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
  --disclosure-motion: ${DISCLOSURE_MS}ms ease-out;
`;

export const FileResultsBranch = styled.li`
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  grid-template-rows: 1fr;
  min-height: 0;

  > ul {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    /* Clip the branch as a whole, without squeezing open subfolders first. */
    grid-auto-rows: max-content;
    align-content: start;
    min-height: 0;
    overflow: clip;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    transition: grid-template-rows var(--disclosure-motion), opacity var(--disclosure-motion);
    &[data-branch-motion='closing'], &[data-waiting='true'] {
      grid-template-rows: 0fr;
      opacity: 0;
    }
    @starting-style {
      &[data-branch-motion='opening'] {
        grid-template-rows: 0fr;
        opacity: 0;
      }
    }
  }
`;

export const FileResultsRow = styled.li`
  height: var(--striped-list-row-height);
  border-radius: var(--app-radius-medium);
  &.is-selected { background-color: var(--app-control-selected-bg); }
  ${focusVisibleStyles}
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  min-width: 0;
  padding: 0;
  --result-indent: min(calc(var(--result-depth, 0) * 16px), 40%);
  scroll-margin-top: 32px;

  .result-open {
    ${focusVisibleStyles}
    display: grid;
    grid-column: 1 / -1;
    grid-row: 1;
    grid-template-columns: subgrid;
    align-items: center;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: start;
  }
  .result-entry {
    display: flex;
    align-items: center;
    min-width: 0;
    padding-inline-start: calc(var(--result-disclosure-width) + var(--result-indent));
    gap: var(--result-icon-gap);
  }
  .result-entry > :first-child { flex: none; inline-size: var(--result-icon-width); }
  .result-labels { min-width: 0; line-height: 0; }
  .result-name, .result-kind, .result-size, time {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    line-height: 16px;
    color: var(--app-text-secondary);
  }
  .result-name { font-size: 13px; line-height: 18px; color: inherit; }
  .result-size, time { font-variant-numeric: tabular-nums; }

  > .file-label-disclosure {
    ${focusVisibleStyles}
    grid-area: 1 / 1;
    justify-self: start;
    z-index: 1;
    display: grid;
    place-items: center;
    /* Extend the hit area into the gap without moving the chevron or folder. */
    width: calc(var(--result-disclosure-width) + 4px);
    height: var(--striped-list-row-height);
    margin-inline-start: calc(var(--result-indent) - 2px);
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-muted);
    cursor: pointer;
    svg {
      width: 12px;
      height: 12px;
      @media (prefers-reduced-motion: no-preference) { transition: transform var(--disclosure-motion); }
    }
    &[data-expanded='true'] svg { transform: rotate(90deg); }
  }
  /* Compensate for the transparent top margin of the blue folder. */
  .file-label-folder-artwork { translate: 0 -6.5%; }
`;
