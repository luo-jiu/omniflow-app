import { css } from 'styled-components';

export const workspaceComposerSurfaceStyles = css`
  border: 1px solid var(--app-border);
  border-radius: 20px;
  background: var(--app-workspace-composer, var(--app-bg-elevated));
  overflow: hidden;

  /* Keep the 1px inset used by the Agent height calculation. */
  @media (min-resolution: 2dppx) {
    border: 0.5px solid var(--app-border-strong);
    padding: 0.5px;
  }
`;

export const workspaceComposerInputStyles = css`
  padding: 10px 10px 8px;
  background: transparent;
  color: var(--app-text);
  font-size: 14px;
  line-height: 1.55;
  resize: none;

  &::placeholder {
    color: var(--app-text-muted);
  }
`;

export const workspaceComposerFooterStyles = css`
  height: 42px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px 8px 14px;
`;
