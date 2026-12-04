import styled from 'styled-components';
import { interactiveItemStyles, selectedItemStyles } from './theme-foundation-styles';

export const SegmentedControl = styled.div.attrs<{ 'data-segmented-control'?: 'icon' | 'text' }>({
  'data-segmented-control': 'text',
})`
  --segment-divider-space: 4px;
  --segment-divider-inset: 6px;
  --segment-radius: var(--app-radius-medium);
  display: inline-flex;
  box-sizing: border-box;
  align-items: center;
  gap: calc(2 * var(--segment-divider-space) + 1px);
  padding: 2px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--segment-radius);
  background: color-mix(in srgb, var(--app-text) 5%, transparent);
  -webkit-app-region: no-drag;

  &[data-segmented-control='icon'] {
    --segment-radius: var(--app-radius-large);
    --segment-divider-inset: 7px;
    flex: none;
    padding-block: 0;
    border: 0;
  }

  &[data-segmented-control='text'] {
    max-inline-size: 100%;
  }

  > button + button::before {
    content: '';
    position: absolute;
    inset-block: var(--segment-divider-inset);
    inset-inline-end: calc(100% + var(--segment-divider-space));
    inline-size: 1px;
    background: color-mix(in srgb, var(--app-text) 52%, transparent);
    pointer-events: none;
  }

  &[data-orientation='vertical'] {
    flex-direction: column;
    padding: 2px 0;

    > button + button::before {
      inset-block: auto calc(100% + var(--segment-divider-space));
      inset-inline: var(--segment-divider-inset);
      inline-size: auto;
      block-size: 1px;
      background: color-mix(in srgb, var(--app-text) 64%, transparent);
    }
  }
`;

export const TextSegmentButton = styled.button.attrs({ type: 'button' })`
  appearance: none;
  position: relative;
  align-self: stretch;
  min-inline-size: 0;
  min-block-size: 24px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--segment-radius);
  background: transparent;
  color: var(--app-text-secondary);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  overflow-wrap: anywhere;

  ${interactiveItemStyles}

  &:hover:not(:disabled):not([aria-disabled='true']) {
    color: var(--app-text);
  }

  &[aria-pressed='true'], &[aria-selected='true'] {
    color: var(--app-accent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--app-accent) 34%, transparent);
    ${selectedItemStyles}

    &:hover:not(:disabled):not([aria-disabled='true']) {
      color: var(--app-accent);
    }
  }
`;
