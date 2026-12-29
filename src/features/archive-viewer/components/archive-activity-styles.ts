import { css } from 'styled-components';
import { CARD_FILE_LABEL_TEXT_INSET } from '@/features/file-labels/components/FileLabelDots';

const activityLineStyles = css`
  .card-activity, .card-detail {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    line-height: 18px;
    color: var(--app-text-secondary);
  }
  .card-detail { line-height: 17px; }
  .card-source, .card-activity-secondary {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .card-source { flex: 0 1 auto; }
  .card-position, .card-facts {
    min-width: 0;
    white-space: normal;
    text-wrap: balance;
    overflow-wrap: anywhere;
  }
  .card-activity:has(.card-source) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    .app-outline-icon { display: none; }
    .card-source { font-weight: 500; }
  }
  .card-detail > :not(.card-activity-secondary) { flex: none; max-width: 100%; }
  .card-detail > * + .card-activity-secondary::before { content: '· '; }
  .card-title {
    display: block;
    min-width: 0;
    margin: 0;
    font-size: 14px;
    line-height: 20px;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
`;

const gridCaptionStyles = css`
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 20px minmax(18px, auto) minmax(17px, auto);
  row-gap: 2px;
  padding: 5px 10px 8px;
  min-height: 72px;
  z-index: 2;
  pointer-events: none;
  .card-detail { flex-wrap: wrap; row-gap: 0; }
  .card-activity-secondary { flex: 1 1 0; }
  .card-detail:has(.card-tag-pill) .card-facts { margin-inline-start: 2px; }
  @container activity-card (width < 191px) {
    .card-detail > .card-activity-secondary { display: none; }
    .card-activity .app-outline-icon { display: none; }
  }
`;

const gradientCaptionStyles = css`
  position: absolute;
  inset: auto 0 0;
  color: #fff;
  .card-activity, .card-detail { color: rgb(255 255 255 / 90%); }
  &::before {
    content: '';
    position: absolute;
    inset: -61px 0 0;
    z-index: -1;
    background: linear-gradient(180deg, rgb(12 14 24 / 0%), rgb(12 14 24 / 7%) 13%,
      rgb(12 14 24 / 34%) 33%, rgb(12 14 24 / 70%) 56%, rgb(12 14 24 / 86%) 81%, rgb(12 14 24 / 94%));
  }
`;

const outerGridStyles = css`
  container: activity-card / inline-size;
  border-radius: 9px;
  box-shadow: none;
  &:has(> [data-file-label-dots]) .card-detail {
    padding-inline-end: ${CARD_FILE_LABEL_TEXT_INSET - 10}px;
  }
`;

export const imageActivityStyles = css`
  ${activityLineStyles}
  ${outerGridStyles}
  .card-meta {
    ${gridCaptionStyles}
    ${gradientCaptionStyles}
  }
`;

export const archiveActivityStyles = css`
  ${activityLineStyles}
  &[data-view-mode='grid'] {
    .archive-card { ${outerGridStyles} }
    .card-meta { ${gridCaptionStyles} }
  }
  &[data-view-mode='compact'] {
    .archive-card .file-label-card-caption { min-height: 32px; }
    .card-activity, .card-detail {
      width: 100%;
      justify-content: center;
      text-align: center;
    }
    .card-detail { flex-wrap: wrap; row-gap: 0; }
    .card-activity .app-outline-icon, .card-activity-secondary,
    .card-detail:not(:has(.card-facts, .card-tag-pill)), .card-activity:empty { display: none; }
  }
`;

export const softCoverStyles = css`
  ${archiveActivityStyles}
  &[data-view-mode='grid'] {
    .archive-card {
      background-color: var(--app-bg-elevated);
      &:has(> .card-cover > img[data-archive-tint]) {
        background-color: color-mix(in srgb, var(--app-bg-elevated) 84%, var(--archive-cover-color));
      }
    }
    .card-cover {
      background: transparent;
      border-radius: 0;
      border: 0;
    }
    .card-cover > :is(img, video:not(.card-inline-video), [data-collection-preview-count], .cover-empty) {
      mask-image: linear-gradient(0deg, transparent, rgb(0 0 0 / 4%) 8%, rgb(0 0 0 / 28%) 19%,
        rgb(0 0 0 / 77%) 33%, rgb(0 0 0 / 93%) 42%, #000 53%);
    }
    .card-meta {
      position: relative;
      margin-top: -21px;
    }
    .card-cover:has(.card-inline-video) {
      height: auto;
      clip-path: inset(0 0 21px);
    }
    .card-cover > .card-inline-video { height: calc(100% - 21px); }
    .card-cover:has(.card-inline-seek) {
      padding-bottom: 25px;
      &::after { bottom: 21px; }
    }
    .card-summary { bottom: 28px; }
  }
`;

export const comicCoverStyles = css`
  ${archiveActivityStyles}
  &[data-view-mode='grid'] {
    .card-meta { ${gradientCaptionStyles} }
    .card-cover { width: 100%; aspect-ratio: 4 / 5; }
    @container activity-card (width >= 210px) {
      .card-activity:has(.card-source) {
        display: flex;
        gap: 6px;
        .card-position { flex: none; max-width: 100%; }
      }
      /* Keep the date on the facts line for books and collections alike. */
      .card-detail {
        max-height: 17px;
        .card-activity-secondary { flex: none; }
      }
    }
  }
`;
