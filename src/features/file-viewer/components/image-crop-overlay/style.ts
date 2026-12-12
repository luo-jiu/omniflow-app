import { css } from 'styled-components';

export const imageCropToolbarStyles = css`
  .image-crop-toolbar {
    position: absolute;
    top: 16px;
    left: 50%;
    z-index: 4;
    min-height: 38px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 5px 6px 5px 12px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 8px;
    background: rgba(17, 24, 39, 0.78);
    color: #fff;
    box-shadow: 0 14px 42px rgba(0, 0, 0, 0.28);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    transform: translateX(-50%);
  }

  .image-crop-title,
  .image-crop-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .image-crop-title {
    font-size: 12px;
    font-weight: 650;
    white-space: nowrap;
  }

  .image-crop-action.semi-button {
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: 6px;
  }
`;
