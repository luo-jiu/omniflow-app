import styled from 'styled-components';
import { SegmentedControl } from './segmented-control';
import { selectedItemStyles } from './theme-foundation-styles';
import { workspaceToolbarIconButtonStyles } from './workspace-toolbar-styles';

export const WorkspaceViewModeGroup = styled(SegmentedControl).attrs({ 'data-segmented-control': 'icon' })``;

export const WorkspaceViewModeButton = styled.button.attrs({ type: 'button' })`
  ${workspaceToolbarIconButtonStyles}
  position: relative;
  flex: none;
  border: 0;
  border-radius: var(--segment-radius);

  &[aria-pressed='true']:not(:disabled) {
    ${selectedItemStyles}

    &, &:hover {
      color: var(--app-accent);
    }
  }

  &:disabled {
    opacity: 1;
    color: var(--app-text-disabled);
  }
`;
