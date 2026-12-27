import styled from 'styled-components';
import { buttonStyles, focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const ProfileWrapper = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;
  -webkit-app-region: no-drag;
  color: var(--app-text);
  ${workspaceScrollbarStyles}

  .profile-content {
    width: min(100% - 24px, 616px);
    margin: 0 auto;
    padding-block: 16px 24px;
    container-type: inline-size;
    font-size: 13px;
    line-height: 1.5;
  }

  .profile-identity {
    display: flex;
    align-items: center;
    gap: 16px;
    padding-bottom: 24px;
  }

  .avatar-trigger {
    position: relative;
    flex: none;
    padding: 3px;
    border: 0;
    border-radius: var(--app-radius-large);
    background: transparent;
    line-height: 0;
    cursor: pointer;
    ${focusVisibleStyles}
  }

  .avatar-edit {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--app-radius-large);
    border: 1px solid var(--app-border);
    background: var(--app-bg-elevated);
    color: var(--app-text-secondary);
  }

  .avatar-trigger:hover .avatar-edit {
    color: var(--app-accent);
    border-color: var(--app-focus-border);
  }

  .identity-copy {
    min-width: 0;
    overflow-wrap: anywhere;
    user-select: text;
    color: var(--app-text-secondary);
  }

  .identity-copy h2 {
    margin: 0 0 3px;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--app-text);
  }

  .profile-row, .nickname-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .profile-row {
    justify-content: space-between;
    border-top: 1px solid var(--app-border);
    padding: 20px 0;
    font-weight: 600;
  }

  .nickname-controls {
    flex: 0 1 410px;
    min-width: 0;
    justify-content: flex-end;
  }

  .profile-input {
    min-width: 0;
    flex: 1 1 148px;
    border-radius: var(--app-radius-medium);
  }

  .profile-input .semi-input {
    font-size: 13px;
    font-weight: 400;
  }

  .profile-action-btn.save {
    ${buttonStyles('primary')}
  }

  .profile-action-btn {
    min-height: 32px;
    padding-inline: 12px;
    border-radius: var(--app-radius-medium);
    font-size: 12px;
    font-weight: 600;
  }

  .sign-out { justify-content: flex-end; }
  .sign-out .profile-action-btn { color: var(--app-danger-text); }
  .sign-out .profile-action-btn:hover { background: var(--app-danger-bg); }

  @container (max-width: 530px) {
    .nickname-controls { flex-basis: 100%; }
  }

  @container (max-width: 280px) {
    .profile-identity { flex-direction: column; text-align: center; }
    .profile-row { padding: 14px 0; }
  }
`;

export const PasswordFields = styled.div`
  display: grid;
  gap: 6px;
  label {
    color: var(--app-text-secondary);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.5;
  }

  label:not(:first-child) { margin-top: 8px; }
`;
