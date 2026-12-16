import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { textToneStyles } from '@/components/ui/theme-foundation-styles';
import { CARD_FILE_LABEL_TEXT_INSET } from '@/features/file-labels/components/FileLabelDots';
import { archiveCardSurfaceStyles, archiveViewerThemeStyles } from '../archive-card-theme';
import { archiveCompactLayoutStyles } from '../archive-compact-layout-styles';
import { archiveListLayoutStyles } from '../archive-list-layout-styles';

export const VideoArchiveViewerWrapper = styled.div`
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
    border-radius: var(--app-radius-small);
    border: 1px solid;
    ${archiveCardSurfaceStyles}
    overflow: hidden;
    cursor: pointer;
    contain: layout paint style;
    content-visibility: auto;
    contain-intrinsic-size: 0 calc(212px * var(--archive-card-zoom, 1));
  }

  .card-cover {
    position: relative;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: var(--app-radius-small);
    background: var(--app-bg-elevated);
  }

  .card-cover > img,
  .card-cover > video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .card-cover > video {
    pointer-events: none;
  }

  .card-cover > .card-inline-video {
    object-fit: contain;
    background: #000;

    &[data-has-frame='false'] { visibility: hidden; }
  }

  .card-cover-fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    ${textToneStyles('secondary')}
  }

  .card-summary {
    position: absolute;
    inset: auto 7px 7px auto;
    padding: 2px 6px;
    border-radius: var(--app-radius-small);
    color: #fff;
    background: rgba(0, 0, 0, 0.78);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 14px;
    white-space: nowrap;
  }

  .card-play {
    position: absolute;
    top: 50%;
    left: 50%;
    translate: -50% -50%;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid rgba(255, 255, 255, 0.28);
    border-radius: 50%;
    color: #fff;
    background: rgba(0, 0, 0, 0.78);
    opacity: 0;
    pointer-events: none;
    cursor: pointer;
  }

  .archive-card:hover .card-play,
  .card-inline-controls:focus-within .card-play,
  .card-play:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .card-play:focus-visible {
    outline: 2px solid #fff;
    outline-offset: -3px;
  }

  .card-cover:has(.card-inline-seek) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content;
    align-content: end;
    align-items: center;
    column-gap: 8px;
    box-sizing: border-box;
    padding: 0 7px 4px 8px;

    &::after {
      content: '';
      position: absolute;
      inset: auto 0 0;
      height: 48px;
      background: linear-gradient(transparent, rgb(0 0 0 / 76%) 70%, rgb(0 0 0 / 82%));
      pointer-events: none;
    }

    .card-inline-controls {
      z-index: 1;
      --adjustment-fill: color-mix(in srgb, var(--app-accent) 50%, white);
      --adjustment-track: rgb(255 255 255 / 28%);
    }

    .card-summary {
      position: static;
      z-index: 1;
    }
  }

  .card-meta {
    min-width: 0;
    padding: 7px 11px;
  }

  .card-title {
    min-height: 18px;
    min-width: 0;
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    font-weight: 600;
    ${textToneStyles('primary')}
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &[data-view-mode='grid'] {
    .archive-card {
      contain-intrinsic-size: 0 auto calc(212px * var(--archive-card-zoom, 1) + 38px);
    }

    .card-meta {
      display: grid;
      grid-template-rows: 36px 15px;
      row-gap: 5px;
    }

    .card-title {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      max-height: 36px;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }

  .card-watch-status {
    min-width: 0;
    margin: 0;
    font-size: 11px;
    line-height: 15px;
    font-variant-numeric: tabular-nums;
    ${textToneStyles('muted')}
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    &[data-resumable='true'] {
      ${textToneStyles('secondary')}
    }
  }

  ${archiveListLayoutStyles}

  &[data-view-mode='list'] {
    .card-meta {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(7ch, max-content);
      align-items: center;
      gap: 8px;
    }

    .card-title-line {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 30px;
      align-items: center;
      column-gap: 6px;
      min-width: 0;
    }

    .card-summary {
      justify-self: end;
      position: static;
      padding: 0;
      background: none;
      ${textToneStyles('secondary')}
      font-size: 12px;
      font-weight: 400;
    }

    .archive-card[data-card-kind='collection'] .card-summary {
      color: var(--app-folder-archive-label);
      font-weight: 600;
    }
  }

  ${archiveCompactLayoutStyles}

  .archive-card:has(> [data-file-label-dots]) .card-meta {
    padding-inline-end: ${CARD_FILE_LABEL_TEXT_INSET}px;
  }

  &[data-view-mode='compact'] .card-cover {
    width: 100%;
    aspect-ratio: 16 / 9;
    background: transparent;

    > img {
      width: auto;
      height: auto;
      max-width: 100%;
      max-height: 100%;
      margin: auto;
      border-radius: var(--app-radius-small);
    }
    > video { object-fit: contain; }
    .card-cover-fallback :is(img, .app-outline-icon) {
      width: 48%;
      height: 80%;
      object-fit: contain;
    }
  }
`;
