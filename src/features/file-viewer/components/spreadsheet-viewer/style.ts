import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const Workbook = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: var(--workspace-canvas, var(--app-bg));
  color: var(--app-text);
  font-size: 13px;
  --sheet-head: color-mix(in srgb, var(--app-text) 5%, var(--app-bg));
  --sheet-selected: color-mix(in srgb, var(--app-accent) 17%, var(--app-bg));
  .formula, .footer {
    display: flex;
    align-items: center;
    flex: none;
    gap: 10px;
    padding: 5px 12px;
    color: var(--app-text-muted);
    border-bottom: 1px solid var(--app-border);
  }
  .formula form input { width: 90px; text-align: center; font-size: 13px; height: 26px; }
  .formula i { font: italic 16px Georgia, serif; }
  .formula > input, .multiline-content textarea {
    background: transparent;
    color: var(--app-text);
    font: inherit;
    flex: 1;
    min-width: 0;
    border: 0;
    padding: 4px 8px;
    border-left: 1px solid var(--app-border);
    user-select: text;
    &:focus-visible { outline: 1px solid var(--app-focus-border); }
  }
  /* Expand over the grid while focused so selecting another cell never moves the rows. */
  .multiline-content {
    position: relative;
    flex: 1;
    height: 26px;
    min-width: 0;
    textarea {
      position: absolute;
      inset: 0 0 auto;
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      line-height: 18px;
      resize: none;
      overflow: hidden;
      &:focus {
        z-index: 1;
        height: min(100px, 30vh);
        overflow: auto;
        background: var(--app-bg);
        border: 1px solid var(--app-border);
        border-radius: var(--app-radius-small);
        ${workspaceScrollbarStyles}
      }
    }
  }
  .grid {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: none;
    overflow-anchor: none;
    background: var(--app-bg);
    isolation: isolate;
    outline: none;
    font-variant-numeric: tabular-nums;
    ${workspaceScrollbarStyles}
  }
  .sheet-canvas { line-height: 0; white-space: nowrap; }
  /* The compositor can scroll past the rendered cells before JS receives a scroll
     event. Keep the last complete window in view only until the new one commits. */
  .sheet-window {
    position: sticky;
    display: inline-block;
    vertical-align: top;
    contain: paint;
    line-height: normal;
  }
  .letters, .numbers { position: sticky; z-index: 1; }
  .numbers { left: 0; }
  .letters { top: 0; background: var(--sheet-head); z-index: 2; }
  .letters > div, .numbers > div, [role='gridcell'] {
    position: absolute;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--app-border);
    border-right: 1px solid var(--app-border);
    overflow: hidden;
  }
  .letters > div, .numbers > div {
    font-size: 12px;
    color: var(--app-text-muted);
    background: var(--sheet-head);
    justify-content: center;
    &[data-current='true'] { color: var(--app-text); background: var(--sheet-selected); font-weight: 600; }
  }
  .numbers > div { width: 100%; }
  .letters > div { height: 100%; top: 0; }
  .letters .corner { position: sticky; left: 0; z-index: 1; }
  [role='gridcell'] {
    /* Workbook fills override this base with their inline cell colors. */
    background: var(--app-bg);
    cursor: cell;
    padding: 0 7px;
    line-height: 1.35;
    span { width: 100%; overflow: hidden; text-overflow: ellipsis; overflow-wrap: anywhere; }
    &[aria-selected='true'] { outline: 2px solid var(--app-accent); outline-offset: -2px; }
  }
  .footer {
    flex-wrap: wrap;
    [data-csv-modes] { margin-inline-end: auto; }
    border-top: 1px solid var(--app-border);
    border-bottom: 0;
    padding-block: 3px;
    font-size: 12px;
    white-space: nowrap;
  }
  .tabs {
    display: flex;
    flex: 1;
    gap: 3px;
    min-width: 0;
    overflow-x: auto;
    ${workspaceScrollbarStyles}
    button {
      font-size: 13px;
      flex: none;
      padding: 3px 12px;
      border-radius: var(--app-radius-small);
      &[aria-pressed='true'] { background: var(--sheet-selected); font-weight: 600; }
    }
  }
  [role='alert'] { margin: auto; padding: 28px; color: var(--app-text-muted); }
`;
