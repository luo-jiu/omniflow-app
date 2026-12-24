import { css } from 'styled-components';
import { workspaceToolbarSurfaceStyles } from './workspace-toolbar-styles';

export const stripedListStyles = css`
  --striped-list-row-height: 44px;
  --striped-list-stripe: color-mix(in srgb, var(--app-text) 4%, var(--striped-list-surface, var(--app-bg)));
`;

export const stripedListPageHeaderStyles = css`
  min-height: 36px;
  border-bottom: 1px solid var(--app-border);
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 600;
`;

/** A field table embedded below other content. The panel clips the header to its top corners. */
export const stripedListPanelTableStyles = css`
  ${stripedListStyles}
  ${workspaceToolbarSurfaceStyles}
  /* The panel already paints the base. Only layer the row tint over it. */
  --striped-list-surface: transparent;
  overflow: auto;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-medium);
  background: var(--striped-list-panel, var(--app-panel));

  > table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
  }
  > table > thead > tr > th {
    ${stripedListPageHeaderStyles}
    height: 36px;
    box-sizing: border-box;
    line-height: 16px;
    background: var(--striped-list-heading, var(--app-workspace-toolbar-bg));
  }
  /* Native tables paint cell backgrounds individually. Round only the two outside ends. */
  > table > tbody > tr:nth-child(even) > * { background-color: var(--striped-list-stripe); }
  > table > tbody > tr.is-selected > * { background-color: var(--app-control-selected-bg); }
  > table > tbody > tr > :first-child {
    border-start-start-radius: var(--app-radius-medium);
    border-end-start-radius: var(--app-radius-medium);
  }
  > table > tbody > tr > :last-child {
    border-start-end-radius: var(--app-radius-medium);
    border-end-end-radius: var(--app-radius-medium);
  }
`;

export const stripedListRowStyles = css`
  height: var(--striped-list-row-height);
  border-radius: var(--app-radius-medium);

  &:nth-child(even) {
    background-color: var(--striped-list-stripe);
  }

  &.is-selected {
    background-color: var(--app-control-selected-bg);
  }
`;

export const listSelectionCheckboxStyles = css`
  appearance: none;
  display: grid;
  place-items: center;
  flex: none;
  box-sizing: border-box;
  margin: 0;
  width: 13px;
  height: 13px;
  border: 1px solid var(--app-text-muted);
  border-radius: 50%;
  background: transparent;
  cursor: inherit;
  &:focus-visible {
    outline: 2px solid var(--app-focus-border, var(--app-accent));
    outline-offset: 3px;
  }
  &:checked, &:indeterminate {
    border-color: var(--app-accent);
    background: var(--app-accent);
    color: var(--app-accent-foreground);
  }
  &:checked::before {
    content: '';
    box-sizing: border-box;
    width: 7px;
    height: 4px;
    border-left: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: translateY(-1px) rotate(-45deg);
  }
  &:indeterminate::before {
    content: '';
    width: 6px;
    border-bottom: 2px solid currentColor;
  }
  &:disabled {
    border-color: var(--app-text-disabled);
    opacity: 0.5;
  }
`;

export const stripedListFillerStyles = css`
  --striped-list-mask-offset: 0px;
  position: relative;
  flex: 1 0 0px;
  container: striped-list-space / size;
  pointer-events: none;

  @container striped-list-space (height > 0px) {
    &::before {
      --striped-list-mask-period: calc(2 * var(--striped-list-row-height));
      --striped-list-mask-radius: min(var(--app-radius-medium), calc(var(--striped-list-row-height) / 2), 50cqw);
      --striped-list-mask-lower-corner: calc(var(--striped-list-row-height) - var(--striped-list-mask-radius));
      --striped-list-mask-corner-stops: #000 max(0px, calc(var(--striped-list-mask-radius) - 0.5px)), transparent calc(var(--striped-list-mask-radius) + 0.5px);
      --striped-list-mask-corner-size: var(--striped-list-mask-radius) var(--striped-list-mask-period);
      content: '';
      position: absolute;
      inset: 0 0 auto;
      height: calc(100% + var(--striped-list-end-padding, 0px));
      background-color: var(--striped-list-stripe);
      /* Tile the two rectangular spans and the four round corners as one stripe. */
      mask-image:
        linear-gradient(#000 var(--striped-list-row-height), transparent 0),
        linear-gradient(transparent var(--striped-list-mask-radius), #000 0 var(--striped-list-mask-lower-corner), transparent 0),
        radial-gradient(circle at right var(--striped-list-mask-radius), var(--striped-list-mask-corner-stops)),
        radial-gradient(circle at left var(--striped-list-mask-radius), var(--striped-list-mask-corner-stops)),
        radial-gradient(circle at right var(--striped-list-mask-lower-corner), var(--striped-list-mask-corner-stops)),
        radial-gradient(circle at left var(--striped-list-mask-lower-corner), var(--striped-list-mask-corner-stops));
      mask-size:
        calc(100% - 2 * var(--striped-list-mask-radius)) var(--striped-list-mask-period),
        100% var(--striped-list-mask-period),
        var(--striped-list-mask-corner-size), var(--striped-list-mask-corner-size),
        var(--striped-list-mask-corner-size), var(--striped-list-mask-corner-size);
      mask-position:
        center var(--striped-list-mask-offset), left var(--striped-list-mask-offset),
        left var(--striped-list-mask-offset), right var(--striped-list-mask-offset),
        left var(--striped-list-mask-offset), right var(--striped-list-mask-offset);
      mask-repeat: repeat-y;
    }
  }

  &[data-first-row='plain'] {
    --striped-list-mask-offset: calc(-1 * var(--striped-list-row-height));
  }
`;
