import { css } from 'styled-components';
import { focusVisibleStyles } from './theme-foundation-styles';

export const WORKSPACE_TOOLBAR_BUTTON_SIZE = 28;
export const WORKSPACE_TOOLBAR_BUTTON_GAP = 3;

export const workspaceToolbarSurfaceStyles = css`
  --app-workspace-toolbar-bg: color-mix(in srgb, var(--app-bg) 92%, var(--app-text));
  body[theme-mode="dark"] & {
    --app-workspace-toolbar-bg: color-mix(in srgb, var(--app-bg) 84%, var(--app-text));
  }
`;

export const workspaceToolbarIconButtonStyles = css`
  box-sizing: border-box;
  width: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  height: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  padding: 0;
  border-radius: var(--app-radius-medium);
  border: 1px solid transparent;
  background: transparent;
  color: var(--app-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  user-select: none;
  -webkit-app-region: no-drag;

  &:hover:not(:disabled) {
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
    color: var(--app-text);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  ${focusVisibleStyles}
`;
