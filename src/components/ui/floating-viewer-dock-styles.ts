import { css } from 'styled-components';
import { interactiveItemStyles } from './theme-foundation-styles';

export const floatingViewerDockBackdropStyles = css`
  background: color-mix(in srgb, var(--app-bg-popover) 70%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
`;

/** 只共享气泡材质，播放器等复杂控件可保留自己的尺寸和布局。 */
export const floatingViewerDockSurfaceStyles = css`
  ${floatingViewerDockBackdropStyles}
  color: var(--app-text);
  border: 1px solid var(--app-border);
  box-shadow: var(--app-shadow);
`;

export const floatingAudioDockButtonStyles = css`
  color: var(--app-text-secondary);
  background: transparent;
  border-radius: var(--app-radius-medium);
  box-shadow: none;
  ${interactiveItemStyles}

  &:not(:disabled):not([aria-disabled='true']):hover {
    color: var(--app-text);
  }

  &.play-main:not(:disabled):not([aria-disabled='true']) {
    &, &:hover, &:active, &:focus-visible { color: var(--app-accent); }
  }
`;
