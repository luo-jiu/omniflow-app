import { css } from 'styled-components';

export const FILE_NODE_ICON_SLOT_SIZE = 17;

export const fileNodeIconStyles = css`
  --tree-node-icon-size: ${FILE_NODE_ICON_SLOT_SIZE}px;

  .tree-file-type-icon {
    width: var(--tree-node-icon-size);
    height: var(--tree-node-icon-size);
    display: block;
    object-fit: contain;
    box-sizing: border-box;
    flex: 0 0 var(--tree-node-icon-size);
  }

  .tree-file-type-icon-audio-subtitles {
    overflow: visible;
    transform: scale(0.75);
    transform-origin: center;
  }

  /* Folder decorations share the same optical size as the base folder. */
  .tree-file-type-icon-default-folder,
  .tree-file-type-icon-comic-folder,
  .tree-file-type-icon-asmr-folder,
  .tree-file-type-icon-audio-folder,
  .tree-file-type-icon-video-folder,
  .tree-file-type-icon-gallery-folder {
    padding: 0.5px;
  }

  .tree-built-in-type-icon {
    width: 13px;
    height: 13px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 8px;
    font-weight: 600;
    line-height: 1;
  }

  .tree-built-in-type-icon-unknown {
    color: #8b1f1f;
    background: #ffd8d8;
    border: 1px solid #ffb7b7;
  }
`;
