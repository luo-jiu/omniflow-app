import { css } from 'styled-components';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';

export const archiveListLayoutStyles = css`
  &[data-view-mode='list'] {
    --archive-list-cover-width: 96px;
    --archive-list-cover-ratio: 16 / 9;
    --archive-list-row-height: 72px;

    &[data-cover-orientation='portrait'] {
      --archive-list-cover-width: 48px;
      --archive-list-cover-ratio: 2 / 3;
      --archive-list-row-height: 88px;
    }

    .cards-grid {
      ${stripedListStyles}
      --striped-list-row-height: var(--archive-list-row-height);
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }

    .archive-card {
      box-sizing: border-box;
      display: grid;
      grid-template-columns: min(var(--archive-list-cover-width), 38%) minmax(0, 1fr);
      align-items: center;
      gap: 12px;
      padding: 8px 12px;
      border: 0;
      background-color: var(--workspace-canvas, var(--app-bg));
      box-shadow: none;
      contain-intrinsic-size: none;
      ${stripedListRowStyles}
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
      min-width: 0;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      border: 0;
      background: none;
    }
  }
`;
