import styled from 'styled-components';
import { SegmentedControl } from './segmented-control';
import { WORKSPACE_TOOLBAR_BUTTON_SIZE } from './workspace-toolbar-styles';

export const WorkspaceToolbarCount = styled.span`
  user-select: none;
  margin-inline-end: 8px;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

export const WorkspaceViewModeGroup = styled(SegmentedControl).attrs({ 'data-segmented-control': 'icon' })``;

export const WorkspaceViewModeButton = styled.button.attrs({ type: 'button' })`
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  height: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  padding: 0;
  user-select: none;
`;
