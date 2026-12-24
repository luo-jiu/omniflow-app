import { css } from 'styled-components';

export const fileIconGridStyles = css`
  display: grid;
  grid-template-columns: repeat(auto-fill, min(100%, max(90px, calc(var(--file-label-preview-size, 60px) + 4px))));
  justify-content: var(--workspace-grid-alignment, start);
  align-items: start;
  gap: 6px 4px;
`;

export const fileIconItemStyles = css`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 5px 2px;
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  color: var(--app-text);
  font: inherit;
  font-size: 12px;
  text-align: start;
  cursor: pointer;

  .file-label-card-caption {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    max-width: 100%;
    line-height: 16px;
  }

  .file-label-card-caption [data-file-label-dots] {
    block-size: 1lh;
  }

  .file-label-card-title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    min-width: 0;
    overflow: hidden;
    word-break: break-all;
    white-space: normal;
  }

  .file-label-card-extension {
    white-space: nowrap;
  }
`;

export const fileIconPreviewStyles = css`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  inline-size: min(100%, var(--file-label-preview-size, 60px));
  block-size: var(--file-label-preview-size, 60px);
`;
