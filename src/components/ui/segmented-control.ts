import styled from 'styled-components';
import { focusVisibleStyles } from './theme-foundation-styles';

type SegmentGroupProps = { 'data-segmented-control'?: 'text' | 'icon' | 'icon-text' };

export const SegmentedControl = styled.div.attrs<SegmentGroupProps>(props => ({
  'data-segmented-control': props['data-segmented-control'] ?? 'text',
}))`
  --segment-radius: var(--app-radius-surface-large);
  --segment-surface: var(--app-workspace-base, var(--app-panel));
  display: inline-flex;
  box-sizing: border-box;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  padding: 3px;
  border-radius: var(--segment-radius);
  background: color-mix(in srgb, var(--app-text) 2%, var(--segment-surface));
  box-shadow: inset 0 0 0 1px var(--app-border);
  -webkit-app-region: no-drag;

  > button {
    position: relative;
    appearance: none;
    border: 0;
    border-radius: var(--segment-radius);
    color: var(--app-text);
    background: transparent;
    cursor: pointer;
    ${focusVisibleStyles}
  }
  > button:where(:not(:disabled, [aria-disabled='true'])):hover { background-color: var(--app-hover-bg); }
  > button:where(:not(:disabled, [aria-disabled='true'])):active { background-color: var(--app-active-bg); }
  > button:is([aria-pressed='true'], [aria-selected='true'], [aria-checked='true']) {
    background-color: color-mix(in srgb, var(--app-text) 20%, var(--segment-surface));
  }
  > button:is(:disabled, [aria-disabled='true']) { color: var(--app-text-disabled); cursor: not-allowed; }

  @media (forced-colors: active) {
    > button:is([aria-pressed='true'], [aria-selected='true'], [aria-checked='true']) {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
  }

  &[data-orientation='vertical'] { flex-direction: column; }

  &[data-segmented-control='icon'] {
    flex: none;
    padding: 4px;
  }
  &:is([data-segmented-control='icon'], [data-segmented-control='icon-text']) {
    --segment-divider-space: 4px;
    --segment-divider-inset: 7px;
    gap: calc(2 * var(--segment-divider-space) + 1px);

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
      > button + button::before {
        inset-block: auto calc(100% + var(--segment-divider-space));
        inset-inline: var(--segment-divider-inset);
        inline-size: auto;
        block-size: 1px;
        background: color-mix(in srgb, var(--app-text) 64%, transparent);
      }
    }
  }
`;

export const TextSegmentButton = styled.button.attrs({ type: 'button' })`
  min-inline-size: 0;
  min-block-size: 24px;
  padding: 0 12px;
  font: inherit;
  font-size: 12px;
  overflow-wrap: anywhere;
`;
