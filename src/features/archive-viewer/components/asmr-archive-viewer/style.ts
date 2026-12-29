import { softCoverStyles } from '../archive-activity-styles';
import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { archiveCardSurfaceStyles, archiveViewerThemeStyles } from '../archive-card-theme';
import { archiveCompactLayoutStyles } from '../archive-compact-layout-styles';
import { archiveListLayoutStyles } from '../archive-list-layout-styles';

export const AsmrArchiveViewerWrapper = styled.div`
  --archive-card-min-width: 275px;
  --archive-card-gap: 12px;

  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  ${archiveViewerThemeStyles}

  .table-surface {
    flex: 1;
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    padding: 13px;
    ${workspaceScrollbarStyles}
  }

  &:has(> [data-placement='bottom']) > .table-surface { padding-block-end: 64px; }

  .state-wrap {
    min-height: 121px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    text-align: center;
  }

  .cards-grid {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--archive-card-min-width)), 1fr));
    justify-content: start;
    gap: var(--archive-card-gap);
    align-items: start;
  }

  .archive-card {
    width: 100%;
    min-width: 0;
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: var(--app-radius-small);
    border: 1px solid;
    ${archiveCardSurfaceStyles}
    overflow: hidden;
    cursor: pointer;
    contain: layout paint style;
    content-visibility: auto;
    contain-intrinsic-size: 0 calc(300px * var(--archive-card-zoom, 1));
  }

  .card-cover {
    width: 100%;
    flex: 0 0 auto;
    aspect-ratio: 4 / 3;
    min-height: 0;
    display: flex;
    overflow: hidden;
    border-radius: var(--app-radius-small);
    border-bottom: 1px solid rgba(0, 0, 0, 0.08);
    background: transparent;
  }

  .card-cover img {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
    user-select: none;
    pointer-events: none;
  }

  .cover-empty {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    background: var(--app-fill-subtle);
  }

  ${softCoverStyles}
  ${archiveListLayoutStyles}
  ${archiveCompactLayoutStyles}
`;
