import styled from 'styled-components';
import { workspaceToolbarIconButtonStyles } from './workspace-toolbar-styles';

export const WorkspaceViewModeGroup = styled.div`
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding-inline: 2px;
  border-radius: var(--app-radius-large);
  background: color-mix(in srgb, var(--app-text) 5%, transparent);
  -webkit-app-region: no-drag;

  > button + button::before {
    content: '';
    position: absolute;
    inset-block: 6px;
    inset-inline-start: -2px;
    inline-size: 1px;
    background: var(--app-border-strong);
    pointer-events: none;
  }

  &[data-orientation='vertical'] {
    flex-direction: column;
    padding: 2px 0;

    > button + button::before {
      inset-block: -2px auto;
      inset-inline: 6px;
      inline-size: auto;
      block-size: 1px;
    }
  }
`;

export const WorkspaceViewModeButton = styled.button.attrs({ type: 'button' })`
  ${workspaceToolbarIconButtonStyles}
  position: relative;
  flex: none;
  border-radius: var(--app-radius-large);

  &[aria-pressed='true'], &[aria-pressed='true']:hover:not(:disabled) {
    color: var(--app-accent);
  }
`;
