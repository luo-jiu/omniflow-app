import { css } from 'styled-components';
import { stripedListPageHeaderStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';

export const archiveListLayoutStyles = css`
  &[data-view-mode='list'] {
    container: archive-list / inline-size;
    --archive-list-cover-width: 96px;
    --archive-list-cover-ratio: 16 / 9;
    --archive-list-row-height: 72px;
    --archive-tail: clamp(92px, 20%, 168px);
    --archive-position: clamp(120px, 28%, 248px);
    --archive-grid-columns: min(var(--archive-list-cover-width), 25%) minmax(0, 1fr) var(--archive-position) var(--archive-tail);

    &[data-cover-orientation='portrait'] {
      --archive-list-cover-width: 48px;
      --archive-list-cover-ratio: 2 / 3;
      --archive-list-row-height: 88px;
    }

    .archive-list-head {
      ${stripedListPageHeaderStyles}
      position: sticky;
      top: -13px;
      z-index: 5;
      background: var(--workspace-heading, var(--app-bg));
      padding: 0 12px;
      min-height: 30px;
      > :first-child { grid-column: 2; }
      > :last-child { text-align: right; }
      .archive-position-head { text-align: center; }
    }
    .cards-grid {
      ${stripedListStyles}
      --striped-list-row-height: var(--archive-list-row-height);
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
    .archive-card, .archive-list-head {
      box-sizing: border-box;
      display: grid;
      grid-template-columns: var(--archive-grid-columns);
      align-items: center;
      column-gap: 12px;
    }
    .archive-card {
      padding: 8px 12px;
      border: 0;
      background-color: var(--workspace-canvas, var(--app-bg));
      box-shadow: none;
      contain-intrinsic-size: none;
      ${stripedListRowStyles}
      min-height: var(--archive-list-row-height);
      height: auto;
    }
    .card-cover {
      position: relative;
      width: 100%;
      min-width: 0;
      aspect-ratio: var(--archive-list-cover-ratio);
      overflow: hidden;
      border: 0;
      border-radius: var(--app-radius-small);
    }
    .card-meta {
      display: grid;
      grid-column: 2 / -1;
      grid-template-columns: subgrid;
      align-items: center;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
      background: none;
    }
    .card-title-line, .card-title-row {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: 6px;
    }
    .card-title { font-size: 13px; }
    .card-activity { justify-content: center; text-align: center; }
    .card-detail {
      grid-column: -2;
      flex-wrap: wrap;
      justify-content: end;
      text-align: end;
      row-gap: 0;
    }
    .card-detail > .card-activity-secondary, .card-activity .app-outline-icon { display: none; }
    .card-file-labels, .card-summary, .card-tag-slot { justify-self: end; min-width: 0; }

    @container archive-list (width <= 470px) {
      .archive-list-head { display: none; }
      .archive-card {
        grid-template-columns: min(var(--archive-list-cover-width), 23%) minmax(0, 1fr);
        column-gap: 8px;
      }
      .card-meta {
        grid-template-columns: minmax(0, 1fr);
        align-self: center;
        row-gap: 1px;
      }
      .card-activity {
        justify-content: start;
        text-align: start;
      }
      .card-activity:empty { display: none; }
      .card-detail { grid-column: auto; justify-content: start; text-align: start; }
      .card-detail:empty { display: none; }
    }
  }
`;
