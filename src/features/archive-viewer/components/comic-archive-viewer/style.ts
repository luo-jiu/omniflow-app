import { comicCoverStyles } from '../archive-activity-styles';
import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { archiveCardSurfaceStyles, archiveViewerThemeStyles } from '../archive-card-theme';
import { archiveCompactLayoutStyles } from '../archive-compact-layout-styles';
import { archiveListLayoutStyles } from '../archive-list-layout-styles';

export const ComicArchiveViewerWrapper = styled.div`
  --archive-card-min-width: 224px;
  --archive-card-gap: 12px;
  --archive-grid-card-max-width: 256px;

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
    padding: 13px 13px 15px;
    ${workspaceScrollbarStyles}
  }

  &:has(> [data-placement='right']) > .table-surface { padding-inline-end: 64px; }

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
    contain-intrinsic-size: 0 calc(303px * var(--archive-card-zoom, 1));
  }

  .card-bg-image,
  .card-bg-empty {
    position: absolute;
    inset: 0;
    z-index: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    user-select: none;
  }

  .card-bg-image {
    /* The full-card image and caption fade share the card's outer clip. */
    display: block;
    object-fit: cover;
    object-position: top center;
  }

  .card-bg-empty {
    display: grid;
    place-items: center;
    background: var(--app-bg-elevated);
  }

  ${comicCoverStyles}
  ${archiveListLayoutStyles}
  ${archiveCompactLayoutStyles}

  .card-tag-pill.collection {
    color: var(--app-accent);
    font-weight: 600;
  }

  &[data-view-mode='grid'] .card-tag-pill.collection {
    color: #dcffed;
  }
`;
