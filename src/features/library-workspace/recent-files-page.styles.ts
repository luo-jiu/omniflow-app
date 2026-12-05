import styled from 'styled-components';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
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
`;

export const RecentList = styled.ul`
  ${stripedListStyles}
  --striped-list-row-height: 50px;
  --recent-column-gap: 9px;
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr) max-content max-content 26px;
  column-gap: var(--recent-column-gap);
  margin: 0;
  padding: 0;
  list-style: none;
  @container recent-files (width < 330px) {
    grid-template-columns: 32px minmax(0, 1fr) max-content max-content 26px;
    --recent-column-gap: 4px;
  }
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
  .recent-labels { display: flex; justify-content: flex-end; }
  .recent-labels:not(:empty) { padding-inline-end: var(--recent-column-gap); }
  .recent-name, .recent-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .recent-name { font-size: 14px; line-height: 20px; }
  .recent-path, time { font-size: 12px; line-height: 16px; color: var(--app-text-secondary); }
  time { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .file-label-video-poster { display: grid; place-items: center; }
  .file-label-video-poster canvas { max-width: 38px; max-height: 38px; }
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
  @container recent-files (width < 330px) {
    .recent-open { --file-label-preview-size: 30px; }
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
