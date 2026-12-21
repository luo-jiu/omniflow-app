import styled from 'styled-components';
import { stripedListPageHeaderStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles, interactiveItemStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { fileListHeaderFade, scrollUnderFileListHeader, workspaceScrollFade } from '@/components/ui/workspace-scroll-fade';
import { MediaArtwork } from './file-label-folder-artwork.styles';
import { fileIconGridStyles, fileIconItemStyles, fileIconPreviewStyles } from './file-icon-grid.styles';

export const ResultsFrame = styled.section`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  block-size: 100%;
  container: file-label-results / inline-size;
  color: var(--app-text);

  &[hidden] { display: none; }
`;

export const ResultsPathBar = styled.header`
  ${fileListHeaderFade}
  display: flex;
  flex: none;
  align-items: center;
  height: 36px;
  padding: 0 12px 0 8px;
  box-sizing: border-box;
`;

export const ResultsBreadcrumb = styled.nav`
  flex: 1 1 0%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar { display: none; }

  ol {
    display: flex;
    align-items: center;
    width: max-content;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    max-inline-size: min(200px, 58cqw);
  }

  .file-label-path-separator {
    margin-inline-start: 2px;
    flex: none;
    color: var(--app-text-muted);
    font-size: 12px;
  }

  button {
    ${interactiveItemStyles}
    display: inline-flex;
    align-items: center;
    min-width: 0;
    height: 28px;
    padding: 0 5px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-secondary);
    font: inherit;
    font-size: 13px;
    cursor: pointer;

    &[data-forward='true'] { color: var(--app-text-muted); }
    &[aria-current='location'], &:hover, &:focus-visible { color: var(--app-text); }
    &[aria-current='location'] { font-weight: 600; cursor: default; }
  }

  .file-label-path-root {
    justify-content: center;
    width: 28px;
    flex: none;
    padding: 0;
  }

  button > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export const ResultsScroll = styled.div`
  position: relative;
  ${workspaceScrollbarStyles}
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0 8px 8px;
  ${ResultsPathBar} + &:has(> .file-label-results-grid) {
    ${scrollUnderFileListHeader(0)}
  }
  --file-label-list-columns: minmax(125px, 4fr) 30px minmax(95px, 2.1fr) minmax(58px, .8fr) minmax(100px, 1.4fr);
  @container file-label-results (width < 570px) {
    --file-label-list-columns: minmax(112px, 3fr) 30px minmax(80px, 2fr) minmax(72px, 1fr);
    .file-label-column-date { display: none; }
  }

  @container file-label-results (width < 390px) {
    --file-label-list-columns: minmax(0, 3fr) 30px minmax(65px, 2fr);
    .file-label-column-kind { display: none; }
  }
`;

export const ResultsList = styled.div`
  ${stripedListStyles}
  --striped-list-row-height: 32px;

  &.file-label-results-grid {
    ${fileIconGridStyles}
    padding: 10px 3px 3px;
  }
`;

export const ResultColumns = styled.div`
  ${stripedListPageHeaderStyles}
  display: grid;
  grid-template-columns: var(--file-label-list-columns);
  align-items: center;
  gap: 9px;
  position: sticky;
  z-index: 1;
  top: 0;
  padding: 0 9px;
  box-sizing: border-box;
  background: var(--app-bg);
  white-space: nowrap;

  /* The field divider stays clear of passing text. At rest the fade fits in the row's top inset. */
  &::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    top: calc(100% + 1px);
    height: 7px;
    background: ${workspaceScrollFade(7)};
    pointer-events: none;
  }
`;

export const ResultRow = styled.div`
  ${stripedListRowStyles}
  ${focusVisibleStyles}
  display: grid;
  grid-template-columns: var(--file-label-list-columns);
  align-items: center;
  gap: 9px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0 9px;
  border: 0;
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  text-align: start;
  cursor: default;

  &:hover:not(.is-selected) { background: var(--app-hover-bg); }
  &:focus-visible { scroll-margin-top: 36px; }

  .file-label-cell {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-label-secondary { color: var(--app-text-secondary); }

  .file-label-column-dots {
    display: flex;
    align-items: center;
  }

  .file-label-row-name {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    padding-inline-start: min(calc(var(--result-depth, 0) * 16px), 45%);
  }

  .file-label-disclosure {
    ${focusVisibleStyles}
    display: grid;
    flex: 0 0 22px;
    height: 22px;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-muted);
  }

  button.file-label-disclosure { cursor: pointer; }
  .file-label-disclosure svg { width: 12px; height: 12px; }
  .file-label-disclosure[data-expanded='true'] svg { transform: rotate(90deg); }

  .file-label-node {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
`;

export const ResultCard = styled.button`
  ${focusVisibleStyles}
  ${fileIconItemStyles}
  ${selectableItemStyles}

  /* Share the preview and caption rows even when names wrap. */
  display: grid;
  grid-row: span 2;
  grid-template-rows: subgrid;
  grid-template-columns: minmax(0, 1fr);
  align-self: stretch;
  align-items: start;
  justify-items: center;

  &[data-selected='true'] .file-label-card-title {
    color: var(--app-accent);
  }
`;

export const PreviewSlot = styled.span`
  ${fileIconPreviewStyles}
  grid-template-rows: minmax(0, 1fr);

  &:has(> .file-label-folder-artwork),
  ${ResultCard} > & {
    block-size: auto;
    aspect-ratio: 5 / 4;
    align-self: end;
  }

  /* Model renders share a common baseline in the transparent frame. */
  > ${MediaArtwork} { align-self: end; }

  .file-label-thumbnail {
    max-width: 100%;
    max-height: 100%;
    border-radius: var(--app-radius-small);
  }

  /* The models end at y=100.4 in a 150 × 107.14 frame. Align flat prints with them. */
  ${ResultCard} > & > :is([data-file-paper], [data-file-label-document-preview], .file-label-thumbnail) {
    align-self: end;
    margin-block-end: 4.5%;
  }

  ${ResultCard} > & > .file-label-thumbnail {
    box-sizing: border-box;
    max-width: 86%;
    max-height: 80%;
    min-width: 0;
    min-height: 0;
    border: clamp(1px, calc(var(--file-label-preview-size, 60px) * .015), 4px) solid #fafaf9;
    border-radius: 2px;
    background: #e6e6e5;
    box-shadow: 0 1px 2px rgb(0 0 0 / 18%), 0 3px 5px rgb(0 0 0 / 14%);
  }

  .file-label-preview-icon {
    --tree-node-icon-size: 100%;
    display: grid;
    place-items: center;
    inline-size: min(100%, var(--file-label-fallback-size, 34px));
    block-size: var(--file-label-fallback-size, 34px);
  }

  .tree-file-type-icon {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  && .app-outline-icon,
  &&& .app-outline-icon svg {
    width: 100%;
    height: 100%;
  }
`;

export const ResultIconSlot = styled.span`
  display: grid;
  place-items: center;
  --file-label-preview-size: 20px;
  width: 20px;
  height: 20px;
  flex: none;
  .file-label-thumbnail, canvas {
    max-width: 20px;
    max-height: 20px;
    object-fit: contain;
    /* 3px preserves corner detail in this 20px slot. */
    border-radius: 3px;
  }
  .file-label-video-poster { display: grid; place-items: center; }
  .tree-file-type-icon { width: 16px; height: 16px; object-fit: contain; }
`;

export const ResultsStatus = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 13px 8px;
  color: var(--app-text-secondary);
  text-align: center;
  font-size: 12px;
  grid-column: 1 / -1;

  &[data-inline='true'] {
    justify-content: flex-start;
    padding: 2px 8px;
    padding-inline-start: calc(35px + min(calc(var(--result-depth, 0) * 16px), 40%));
    min-height: 26px;
  }
`;

export const StatusButton = styled.button`
  ${interactiveItemStyles}
  min-height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--app-radius-small);
  background: transparent;
  color: var(--app-accent);
  font: inherit;
  cursor: pointer;
`;
