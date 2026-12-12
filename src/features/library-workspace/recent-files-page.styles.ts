import styled from 'styled-components';
import { stripedListPageHeaderStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles, interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const RecentFrame = styled.section`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  color: var(--app-text);
  background: var(--app-bg);
  container: recent-files / inline-size;
  &[hidden] { display: none; }
`;

export const RecentScroll = styled.div`
  ${workspaceScrollbarStyles}
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  flex: 1;
  overflow: auto;
  padding: 12px 10px;
  --recent-columns: 46px minmax(0, 1fr) clamp(100px, 14%, 180px) clamp(110px, 18%, 220px) clamp(116px, 12%, 145px) 26px;
  --recent-column-gap: 9px;
  .recent-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding-inline: 8px;
    margin-bottom: 10px;
  }
  h2 { margin: 0; font-size: 15px; line-height: 22px; }
  .recent-heading > span { font-size: 12px; color: var(--app-text-secondary); white-space: nowrap; }
  .recent-empty { margin: auto; font-size: 13px; color: var(--app-text-secondary); }
  .recent-columns {
    ${stripedListPageHeaderStyles}
    display: grid;
    grid-template-columns: var(--recent-columns);
    column-gap: var(--recent-column-gap);
    flex-shrink: 0;
    align-items: center;
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--app-bg);
  }
  .recent-columns > :first-child { grid-column: 2; }
  .recent-columns > :last-child { text-align: end; padding-inline-end: 5px; }
  @container recent-files (width < 610px) {
    --recent-columns: 40px fit-content(30%) minmax(0, 1fr) max-content 26px;
    --recent-column-gap: 6px;
    .recent-columns { display: none; }
  }
  @container recent-files (width < 380px) {
    --recent-columns: 33px fit-content(40%) minmax(0, 1fr) 26px;
    --recent-column-gap: 4px;
  }
`;

export const RecentList = styled.ul`
  ${stripedListStyles}
  --striped-list-row-height: 50px;
  display: grid;
  grid-template-columns: var(--recent-columns);
  column-gap: var(--recent-column-gap);
  margin: 0;
  padding: 0;
  list-style: none;
`;

export const RecentRow = styled.li`
  ${stripedListRowStyles}
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  min-width: 0;
  padding: 0 6px;
  .recent-open {
    ${focusVisibleStyles}
    display: grid;
    grid-column: 1 / -2;
    grid-template-columns: subgrid;
    align-items: center;
    min-width: 0;
    height: 100%;
    padding: 0 5px;
    border: 0;
    border-radius: var(--app-radius-medium);
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: start;
    --file-label-preview-size: 38px;
    --file-label-fallback-size: 28px;
  }
  /* Fit the painted book, including its pages, to the document thumbnail height.
     The shared 118 × 86 artwork also contains transparent space beside the cover. */
  .recent-open [data-folder-tone='comic'] {
    --book-width: 64;
    --book-height: 83;
    width: min(
      calc(100% * 118 / var(--book-width)),
      calc(var(--file-label-preview-size) * 14 / 15 * 118 / var(--book-height))
    );
  }
  .recent-open [data-folder-tone='comic'][data-archive] {
    /* The two angled books behind the cover need a wider footprint. */
    --book-width: 82;
    --book-height: 80;
  }
  .recent-open .file-label-folder-artwork[data-folder-tone='comic'] .artwork-stage { scale: none; }
  .recent-lines { display: grid; min-width: 0; }
  .recent-labels { display: flex; min-width: 0; }
  .recent-name, .recent-path, .recent-kind { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .recent-name { font-size: 14px; line-height: 20px; }
  .recent-path, .recent-kind, .recent-labels, time { font-size: 12px; line-height: 16px; color: var(--app-text-secondary); }
  time { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .file-label-video-poster { display: grid; place-items: center; }
  .file-label-video-poster canvas {
    max-width: var(--file-label-preview-size);
    max-height: var(--file-label-preview-size);
    border-radius: 3px;
  }
  .video-case .file-label-video-poster { inset: 0; }
  .video-case canvas { width: 100%; height: 100%; object-fit: cover; border-radius: 0; }
  .recent-more {
    ${interactiveItemStyles}
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
    opacity: 0;
  }
  &:hover .recent-more, &:focus-within .recent-more, &.is-selected .recent-more { opacity: 1; }
  @container recent-files (width < 610px) {
    --striped-list-row-height: 66px;
    .recent-open { grid-template-rows: auto auto; align-content: center; row-gap: 1px; --file-label-preview-size: 30px; }
    .recent-open > :first-child { grid-column: 1; grid-row: 1 / 3; }
    .recent-lines { grid-column: 2 / 4; grid-row: 1; }
    .recent-kind { grid-column: 2; grid-row: 2; }
    .recent-labels { grid-column: 3 / 5; grid-row: 2; }
    time { grid-column: 4; grid-row: 1; }
  }
  @container recent-files (width < 380px) {
    --striped-list-row-height: 80px;
    .recent-open { grid-template-rows: auto auto auto; }
    .recent-open > :first-child { grid-row: 1 / 4; }
    .recent-labels { grid-column: 3; }
    time { grid-column: 2 / 4; grid-row: 3; text-align: start; }
  }
`;

export const RecentFeedback = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 16px;
  color: var(--app-text-secondary);
  font-size: 12px;
  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button {
    ${interactiveItemStyles}
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-accent);
    font: inherit;
    flex-shrink: 0;
    cursor: pointer;
    padding: 4px;
  }
`;
