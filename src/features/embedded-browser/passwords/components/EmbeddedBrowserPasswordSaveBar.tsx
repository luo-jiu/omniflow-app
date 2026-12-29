import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import OutlineIcon from '@/components/ui/outline-icon'
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles'
import styled from 'styled-components'
import {
  blacklistPasswordDomain,
  saveCapturedCredential,
} from '../services/embedded-browser-password.api'

type EmbeddedBrowserPasswordSaveBarProps = {
  credentialRequestId: string
  domain: string
  username: string
  update: boolean
  onDismiss: () => void
}

export default function EmbeddedBrowserPasswordSaveBar({
  credentialRequestId,
  domain,
  username,
  update,
  onDismiss,
}: EmbeddedBrowserPasswordSaveBarProps) {
  const { t, feedbackText } = useBrowserSettingsI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const [saving, setSaving] = React.useState(false)

  const handleSave = React.useCallback(async () => {
    setSaving(true)
    try {
      await saveCapturedCredential(credentialRequestId)
      Toast.success(feedbackText('browser-settings.passwords.saved'))
      onDismiss()
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [feedbackText, Toast, credentialRequestId, onDismiss])

  const handleBlacklist = React.useCallback(async () => {
    try {
      await blacklistPasswordDomain(domain)
      Toast.info(feedbackText('browser-settings.passwords.blockSite', { domain }))
      onDismiss()
    } catch {
      Toast.error(feedbackText('browser-settings.passwords.blockFailed'))
    }
  }, [feedbackText, Toast, domain, onDismiss])

  return (
    <SaveBarContainer data-shell-part="browser-credentials">
      <div className="save-bar-text">
        {t(update ? 'browser-settings.passwords.updatePrompt' : 'browser-settings.passwords.savePrompt', { domain, username })}
      </div>
      <div className="save-bar-actions">
        <button
          type="button"
          className="save-bar-btn save-bar-btn-primary"
          onClick={handleSave}
          disabled={saving}
        >
          {t(update ? 'browser-settings.passwords.update' : 'browser-settings.passwords.save')}
        </button>
        <button
          type="button"
          className="save-bar-btn save-bar-btn-secondary"
          onClick={handleBlacklist}
          disabled={saving}
        >
          {t('browser-settings.passwords.never')}
        </button>
        <button
          type="button"
          className="save-bar-btn-close"
          onClick={onDismiss}
          aria-label={t('browser-settings.shared.close')}
          title={t('browser-settings.shared.close')}
        >
          <OutlineIcon name="close" variant="rounded" inheritColor />
        </button>
      </div>
    </SaveBarContainer>
  )
}

const SaveBarContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 48px;
  padding: 0 16px;
  background: var(--app-bg-elevated);
  border-bottom: 1px solid var(--app-border);
  flex-shrink: 0;

  .save-bar-text {
    font-size: 16px;
    color: var(--app-text);
    line-height: 1.4;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .save-bar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .save-bar-btn {
    height: 32px;
    padding: 0 14px;
    border-radius: 6px;
    font-size: 16px;
    font-weight: 600;
    cursor: pointer;
    border: none;
    transition: background 0.15s, opacity 0.15s;

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .save-bar-btn-primary {
    background: var(--semi-color-primary);
    color: #fff;

    &:hover:not(:disabled) {
      opacity: 0.85;
    }
  }

  .save-bar-btn-secondary {
    background: transparent;
    color: var(--app-text-muted);
    border: 1px solid var(--app-border);

    &:hover:not(:disabled) {
      border-color: var(--semi-color-primary);
      color: var(--semi-color-primary);
    }
  }

  .save-bar-btn-close {
    ${workspaceToolbarIconButtonStyles}
  }
`
