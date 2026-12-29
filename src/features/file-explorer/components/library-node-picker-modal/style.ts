import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { fileNodeIconStyles } from '../../utils/file-node-icon-styles';

export const PICKER_ROW_HEIGHT = 24;

export const PickerModal = styled(CompactModal)`
  && .semi-modal-header {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    padding: 8px 44px 8px 18px !important;
  }

  .semi-modal-title {
    flex: 1;
    min-width: 0;
  }
  .picker-footer {
    align-items: center;
    flex-wrap: wrap;
  }
  .picker-footer-start {
    flex: 1 1 210px;
    min-width: 0;
    text-align: start;
  }
  .picker-footer-actions { display: flex; gap: 10px; margin-inline-start: auto; }
`;

export const PickerHeaderRow = styled.span`
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

export const PickerTitle = styled.span`
  display: block;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export const PickerLibraryLabel = styled.span`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: min(320px, 65vw);

  .picker-library-lock, .picker-library-check {
    display: inline-flex;
    flex: 0 0 16px;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
  }
  .picker-library-check {
    margin-inline-start: auto;
    color: var(--app-accent);
    visibility: hidden;
  }
  [aria-selected='true'] & .picker-library-check {
    visibility: visible;
  }
  > .picker-library-name {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export const PickerBody = styled.div<{ $hasPathNavigation: boolean }>`
  ${stripedListStyles}
  ${fileNodeIconStyles}
  --striped-list-row-height: ${PICKER_ROW_HEIGHT}px;
  --picker-indent: ${({ $hasPathNavigation }) => $hasPathNavigation ? 20 : 16}px;
  --picker-tree-height: clamp(84px, calc(100dvh - 172px), ${PICKER_ROW_HEIGHT * 12 + 2}px);

  min-width: 0;
  font-size: 12px;
  line-height: 1.4;

  .picker-tree {
    user-select: none;
    position: relative;
    ${workspaceScrollbarStyles}
    box-sizing: border-box;
    height: var(--picker-tree-height);
    overflow: auto;
    padding-top: 2px;
  }

  .picker-row {
    ${stripedListRowStyles}
    ${focusVisibleStyles}
    display: grid;
    grid-template-columns: 22px var(--tree-node-icon-size) minmax(0, 1fr);
    align-items: center;
    column-gap: 6px;
    box-sizing: border-box;
    width: 100%;
    padding: 0 8px;
    padding-inline-start: calc(4px + min(calc(var(--picker-depth, 0) * var(--picker-indent)), 45%));
    border: 0;
    background-color: transparent;
    color: var(--app-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .picker-disclosure {
    ${focusVisibleStyles}
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    background-color: transparent;
    color: var(--app-text-muted);
    cursor: pointer;
  }

  .picker-disclosure:empty {
    pointer-events: none;
  }

  .picker-disclosure .picker-disclosure-glyph {
    display: block;
    width: 12px;
    height: 12px;
    font-size: 12px;
    transform: rotate(0deg);
    transition: transform 160ms ease;
  }

  .picker-disclosure[data-expanded='true'] .picker-disclosure-glyph {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .picker-disclosure .picker-disclosure-glyph {
      transition: none;
    }
  }

  .picker-icon {
    display: grid;
    place-items: center;
    color: var(--app-text-secondary);
  }

  .picker-icon > svg {
    width: var(--tree-node-icon-size);
    height: var(--tree-node-icon-size);
  }

  .picker-row[aria-disabled='true'] .picker-name,
  .picker-row[aria-disabled='true'] .picker-icon {
    opacity: 0.55;
  }

  .picker-name,
  .picker-crumb {
    user-select: none;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-location {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    min-width: 0;
    margin-bottom: 4px;
    box-shadow: inset 0 -0.5px 0 var(--app-border);
  }

  .picker-add-folder {
    flex: none;
    width: 28px;
    height: 28px;
    padding: 0;
  }

  .picker-folder-form {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 32px;
    padding-left: 6px;
    margin-bottom: 4px;
  }

  .picker-folder-form ~ .picker-tree {
    height: calc(var(--picker-tree-height) - 36px);
  }

  .picker-folder-form input,
  .picker-path-entry input {
    min-width: 0;
    flex: 1;
  }

  .picker-folder-form button {
    flex: none;
    height: 28px;
    white-space: nowrap;
  }

  .picker-path-entry {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    gap: 6px;
  }

  .picker-path-entry button {
    flex: none;
  }

  && .picker-library.semi-select {
    width: auto;
    height: 28px;
    max-width: min(42%, 180px);
    min-width: 0;
    flex: none;
  }

  .picker-relative-path {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
  }

  .picker-path-root,
  .picker-path-display {
    ${focusVisibleStyles}
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .picker-path-root {
    flex: none;
    padding-inline: 3px;
  }

  .picker-path-display {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: text;
  }

  .picker-path-error {
    color: var(--app-danger-text);
    padding: 3px 0;
    overflow-wrap: anywhere;
  }

  .picker-path {
    ${textToneStyles('secondary')}
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .picker-reason {
    ${textToneStyles('secondary')}
    min-width: 0;
    max-width: 44%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .picker-path .picker-crumb-separator {
    flex: none;
    color: var(--app-text-muted);
    font-size: 10px;
  }

  button.picker-crumb {
    ${focusVisibleStyles}
    padding: 2px 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button.picker-crumb:hover {
    color: var(--app-text);
  }

  .picker-crumb-current {
    ${textToneStyles('primary')}
    flex-shrink: 0;
    min-width: 0;
    max-width: 44%;
    font-weight: 600;
  }

  .picker-crumb-current:only-child {
    max-width: 100%;
  }

  .picker-status {
    ${textToneStyles('secondary')}
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 8px;
    box-sizing: border-box;
    min-height: 100%;
    padding: 12px;
    text-align: center;
    overflow-wrap: anywhere;
  }

  > .picker-status {
    min-height: var(--picker-tree-height);
  }

  .picker-branch-state {
    display: grid;
    place-items: center;
  }

  .picker-branch-state[data-error='true'] {
    color: var(--app-danger-text);
  }
`;
