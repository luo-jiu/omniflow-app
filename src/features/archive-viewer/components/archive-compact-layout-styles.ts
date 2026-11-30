import { css } from 'styled-components';
import { selectedItemStyles } from '@/components/ui/theme-foundation-styles';

export const archiveCompactLayoutStyles = css`
  &[data-view-mode='grid'] {
    .cards-grid {
      justify-items: center;
    }

    .archive-card {
      box-sizing: border-box;
      max-inline-size: calc(var(--archive-grid-card-max-width, 320px) * var(--archive-card-zoom, 1));
    }
  }

  &[data-view-mode='compact'] {
    --archive-compact-base-width: 168px;
    --archive-compact-card-width: calc(var(--archive-compact-base-width) * var(--archive-card-zoom, 1));
    --archive-compact-cover-ratio: 16 / 9;
    --archive-compact-meta-height: 46px;

    &[data-cover-orientation='portrait'] {
      --archive-compact-base-width: 132px;
      --archive-compact-cover-ratio: 2 / 3;
    }

    .cards-grid {
      grid-template-columns: repeat(auto-fill, min(100%, var(--archive-compact-card-width)));
      justify-content: start;
      gap: 8px;
    }

    @supports (grid-template-columns: repeat(max(1, round(down, calc(10px / 3px), 1)), 1px)) {
      .table-surface {
        container-type: inline-size;
      }

      .cards-grid {
        --archive-compact-min-gap: 4px;
        --archive-compact-max-gap: 12px;
        /* 先按最小间距决定能放几列，再把剩余宽度填进列间距。 */
        --archive-compact-columns: max(1, round(down, calc(
          (100cqi + var(--archive-compact-min-gap)) / (var(--archive-compact-card-width) + var(--archive-compact-min-gap))
        ), 1));
        grid-template-columns: repeat(var(--archive-compact-columns), min(100%, var(--archive-compact-card-width)));
        column-gap: clamp(
          var(--archive-compact-min-gap),
          calc((100cqi - var(--archive-compact-columns) * var(--archive-compact-card-width)) / max(1, var(--archive-compact-columns) - 1)),
          var(--archive-compact-max-gap)
        );
      }
    }

    .archive-card {
      box-sizing: border-box;
      border-radius: var(--app-radius-medium);
      box-shadow: none;
      content-visibility: visible;
      contain-intrinsic-size: none;
    }

    .archive-card.is-selected {
      ${selectedItemStyles}
    }

    .card-cover {
      position: relative;
      flex: none;
      width: 100%;
      aspect-ratio: var(--archive-compact-cover-ratio);
      overflow: hidden;
      border: 0;
      background: var(--app-bg-elevated);
      content-visibility: auto;
    }

    .card-meta {
      box-sizing: border-box;
      display: flex;
      flex: none;
      flex-direction: column;
      gap: 2px;
      height: var(--archive-compact-meta-height);
      min-width: 0;
      margin: 0;
      padding: 6px 8px;
      border: 0;
      background: none;
    }

    .card-meta:not(:has(.card-tag-slot)) {
      height: 28px;
    }

    .card-title {
      order: -1;
      display: block;
      flex: none;
      height: auto;
      min-height: 0;
      max-height: none;
      margin: 0;
      padding: 0;
      color: var(--app-text);
      font-size: 12px;
      font-weight: 600;
      line-height: 16px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .card-tag-slot {
      display: flex;
      flex-wrap: nowrap;
      gap: 4px;
      height: auto;
      min-width: 0;
      margin: 0;
      padding: 0;
      overflow: hidden;
      border: 0;
      background: none;
    }

    .card-tag-slot .card-tag-pill {
      display: block;
      box-sizing: border-box;
      min-width: 0;
      max-width: 100%;
      padding: 0 5px;
      line-height: 14px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .card-tag-slot .card-tag-pill:nth-child(n + 3) {
      display: none;
    }
  }
`;
