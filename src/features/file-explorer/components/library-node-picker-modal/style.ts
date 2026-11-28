import styled from 'styled-components';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { fileNodeIconStyles } from '../../utils/file-node-icon-styles';

export const PICKER_ROW_HEIGHT = 24;

export const PickerBody = styled.div`
  ${stripedListStyles}
  ${fileNodeIconStyles}
  --striped-list-row-height: ${PICKER_ROW_HEIGHT}px;
  --picker-tree-height: clamp(84px, calc(100dvh - 172px), ${PICKER_ROW_HEIGHT * 12 + 2}px);

  min-width: 0;
  font-size: 12px;
  line-height: 1.4;

  .picker-tree {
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
    padding-inline-start: calc(4px + min(calc(var(--picker-depth, 0) * 16px), 45%));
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

  .picker-name,
  .picker-crumb {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-path {
    ${textToneStyles('secondary')}
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
    margin-bottom: 4px;
    box-shadow: inset 0 -0.5px 0 var(--app-border);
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
    max-width: 60%;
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
