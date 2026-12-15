import { css } from 'styled-components';

// Document glyphs can scroll directly behind a title without a background.
export const fileTabEditorSurface = css`
  --file-tabs-bg: var(--app-editor-bg, var(--app-bg));
  --file-tab-title-edge: 2px;
  --file-tab-title-shadow: drop-shadow(0 0 1px var(--app-bg)) drop-shadow(0 0 2px var(--app-bg));
`;

// The workspace and the interactive appearance sample share the same paint.
// Keep the alpha on the fill so it never fades the title or close control.
export const fileTabSurface = css<{ $active: boolean; $suspendHover?: boolean }>`
  --file-tab-tint: ${({ $active }) => $active ? '20%' : '7%'};
  --file-tab-fill: color-mix(in srgb, var(--file-tab-accent, var(--app-accent)) var(--file-tab-tint), var(--file-tabs-bg));
  --file-tab-opacity: ${({ $active }) => $active
    ? 'var(--app-file-tab-opacity, 85%)'
    : 'var(--app-inactive-file-tab-opacity, 85%)'};
  background-color: color-mix(in srgb, var(--file-tab-fill) var(--file-tab-opacity), transparent);
  backdrop-filter: ${({ $active }) => $active ? 'blur(4px)' : 'var(--app-inactive-file-tab-filter, blur(4px))'};
  color: ${({ $active }) => $active ? 'var(--app-text)' : 'var(--app-text-secondary)'};
  border-radius: var(--app-radius-medium);

  ${({ $active, $suspendHover }) => $active ? '' : `
    /* Only the background switch can take the fill below 50%. */
    @container style(--app-inactive-file-tab-opacity: 0%) {
      color: var(--app-text);
      text-shadow: 0 0 1px var(--app-bg), 0 0 3px var(--app-bg), 0 0 4px var(--app-bg);
      filter: var(--file-tab-title-shadow, none);
      -webkit-text-stroke: var(--file-tab-title-edge, 0px) var(--app-bg);
      paint-order: stroke fill;
    }
    ${$suspendHover ? '' : '&:hover,'}
    &:focus-visible {
      --file-tab-tint: 13%;
      color: var(--app-text);
    }
  `}
`;
