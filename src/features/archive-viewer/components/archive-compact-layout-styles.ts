import { css } from 'styled-components';
import { fileIconGridStyles, fileIconItemStyles, fileIconPreviewStyles } from '@/features/file-labels/components/file-icon-grid.styles';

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
    --file-label-preview-size: calc(128px * var(--archive-card-zoom, 1));

    .cards-grid {
      ${fileIconGridStyles}
    }

    .archive-card {
      ${fileIconItemStyles}
      box-sizing: border-box;
      box-shadow: none;
      content-visibility: visible;
      contain-intrinsic-size: none;
    }

    .archive-card.is-selected .file-label-card-title {
      color: var(--app-accent);
    }

    .archive-icon-preview {
      ${fileIconPreviewStyles}
    }
  }
`;
