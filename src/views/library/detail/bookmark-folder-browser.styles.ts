import styled from 'styled-components';
import { PICKER_ROW_HEIGHT, PickerBody } from '@/features/file-explorer/components/library-node-picker-modal/style';
import { fileIconGridStyles } from '@/features/file-labels/components/file-icon-grid.styles';

export const BookmarkPickerBody = styled(PickerBody)`
  &[data-bookmark-manager] {
    --picker-tree-height: clamp(84px, calc(100dvh - 144px), ${PICKER_ROW_HEIGHT * 24 + 2}px);
  }
  .bookmark-tools { display: flex; gap: 6px; flex: none; }
  .bookmark-tools > button { display: grid; place-items: center; width: 26px; height: 26px; padding: 0; }
  .bookmark-favicon { display: inline-grid; width: 100%; height: 100%; place-items: center; object-fit: contain; }
  .picker-row:hover:not(.is-selected) { background: var(--app-hover-bg); }
  .picker-location { flex-wrap: wrap; }
  .picker-name { color: var(--app-text); }
  .picker-row { grid-template-columns: 22px 16px minmax(0, 1fr) auto; }
  .bookmark-host { max-width: 20ch; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; color: var(--app-text-muted); }
  .picker-path > .picker-crumb:first-child { flex: none; }
  .bookmark-trail {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .bookmark-trail .picker-crumb { flex-shrink: 1; min-width: min(3.5em, 55%); }
  .bookmark-trail .picker-crumb-current { max-width: 100%; }
  .picker-crumb { border-radius: var(--app-radius-medium); }
  [data-drop='inside'] { box-shadow: inset 0 0 0 2px var(--app-accent); }
  .picker-row[data-drop='before'] { box-shadow: inset 0 2px var(--app-accent); }
  .picker-row[data-drop='after'] { box-shadow: inset 0 -2px var(--app-accent); }
`;

export const BookmarkGrid = styled.div`
  ${fileIconGridStyles}
  --file-label-preview-size: 92px;
  padding: 6px 3px;

  [data-drop='before'] { box-shadow: inset 2px 0 var(--app-accent); }
  [data-drop='after'] { box-shadow: inset -2px 0 var(--app-accent); }
  .bookmark-tile-icon { display: grid; place-items: center; width: 40px; height: 40px; }
  .bookmark-tile-icon > span { width: 100% !important; height: 100% !important; }
`;
