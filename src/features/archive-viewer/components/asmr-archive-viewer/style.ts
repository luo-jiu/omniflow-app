import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { surfaceStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import { CARD_FILE_LABEL_TEXT_INSET } from '@/features/file-labels/components/FileLabelDots';
import { archiveCardSurfaceStyles, archiveViewerThemeStyles } from '../archive-card-theme';
import { archiveCompactLayoutStyles } from '../archive-compact-layout-styles';
import { archiveListLayoutStyles } from '../archive-list-layout-styles';

export const AsmrArchiveViewerWrapper = styled.div`
  --archive-card-min-width: 275px;
  --archive-card-gap: 15px;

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
    border-radius: 8px;
    border: 1px solid;
    ${archiveCardSurfaceStyles}
    box-shadow:
      0 11px 16px rgba(2, 20, 15, 0.28),
      0 2px 0 rgba(255, 255, 255, 0.55) inset;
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
    background:
      linear-gradient(120deg, #edf2f7 0%, #e2e8f0 48%, #edf2f7 100%);
  }

  .card-title {
    min-width: 0;
    min-height: 59px;
    max-height: 59px;
    padding: 8px 9px 7px;
    font-size: 11px;
    line-height: 1.35;
    font-weight: 700;
    ${textToneStyles('primary')}
    overflow: hidden;
  }

  .card-tag-slot {
    height: 43px;
    padding: 5px 7px;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    align-content: flex-start;
    gap: 4px;
    overflow: hidden;
    border-top: 1px dashed var(--app-border);
    ${surfaceStyles('raised')}
  }

  .card-tag-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    max-width: calc(100% - 2px);
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid transparent;
    font-size: 10px;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-tag-pill.fallback {
    ${textToneStyles('primary')}
    background-color: var(--app-fill-subtle);
    border-color: var(--app-border);
  }

  .card-tag-empty {
    ${textToneStyles('muted')}
    font-size: 10px;
    line-height: 1.3;
  }

  ${archiveListLayoutStyles}
  ${archiveCompactLayoutStyles}

  &:is([data-view-mode='list'], [data-view-mode='compact']) {
    .cover-empty {
      display: grid;
      place-items: center;
      background: var(--app-fill-subtle);
    }
  }

  &[data-view-mode='grid'] {
    .card-title > span {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
    }

    .card-tag-slot {
      padding-block: 4px 2px;
    }

    .card-tag-pill {
      display: block;
      padding-block: 1px;
    }

    .archive-card:has(> [data-file-label-dots]) .card-tag-slot {
      padding-inline-end: ${CARD_FILE_LABEL_TEXT_INSET}px;
    }
  }

  &[data-view-mode='compact'] .archive-card:has(> [data-file-label-dots]) {
    .card-tag-slot,
    .card-meta:not(:has(.card-tag-slot)) .card-title {
      margin-inline-end: ${CARD_FILE_LABEL_TEXT_INSET - 8}px;
    }
  }

  &[data-view-mode='list'] {
    .archive-card {
      grid-template-columns: min(var(--archive-list-cover-width), 38%) minmax(0, 1fr) 36px;
    }

    .card-file-labels {
      display: flex;
      align-items: center;
    }

    .card-title {
      display: block;
      align-self: stretch;
      max-width: 100%;
      min-height: 0;
      max-height: none;
      padding: 0;
      font-size: 13px;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .card-tag-slot {
      width: 100%;
      height: auto;
      max-height: 34px;
      padding: 0;
      gap: 2px 4px;
      border: 0;
      background: none;
    }

    .card-tag-slot:has(.card-tag-empty) {
      display: none;
    }

    .card-tag-pill {
      padding-block: 1px;
    }
  }
`;
