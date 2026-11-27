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
`;
