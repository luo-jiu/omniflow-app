import { css } from 'styled-components';

const rowRadius = 14;

export const stripedListStyles = css`
  --striped-list-row-height: 44px;
  --striped-list-stripe: color-mix(in srgb, var(--app-text) 4%, var(--app-bg));
`;

export const stripedListRowStyles = css`
  height: var(--striped-list-row-height);
  border-radius: ${rowRadius}px;

  &:nth-child(even) {
    background-color: var(--striped-list-stripe);
  }

  &.is-selected {
    background-color: var(--app-control-selected-bg);
  }
`;

export const stripedListFillerStyles = css`
  position: relative;
  flex: 1 0 0px;
  container: striped-list-space / size;
  pointer-events: none;

  @container striped-list-space (height > 0px) {
    &::before {
      content: '';
      position: absolute;
      inset: 0 0 auto;
      height: calc(100% + var(--striped-list-end-padding, 0px));
      background-color: var(--striped-list-stripe);
      mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='100%25' height='50%25' rx='${rowRadius}'/%3E%3C/svg%3E");
      mask-size: 100% calc(2 * var(--striped-list-row-height));
      mask-repeat: repeat-y;
    }
  }

  &[data-first-row='plain']::before {
    mask-position: 0 calc(-1 * var(--striped-list-row-height));
  }
`;
