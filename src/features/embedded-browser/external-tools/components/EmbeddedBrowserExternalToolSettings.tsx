import type { MessageKey } from '@/shared/i18n'
import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import { Button, Input, Spin, Switch, TextArea } from '@douyinfe/semi-ui'
import { IconArrowLeft } from '@douyinfe/semi-icons'
import styled from 'styled-components'

import type { EmbeddedBrowserExternalToolSettings } from '../model/embedded-browser-external-tools'
import {
  fetchEmbeddedBrowserExternalToolSettings,
  resetEmbeddedBrowserExternalToolSettings,
  updateEmbeddedBrowserExternalToolSettings,
} from '../services/embedded-browser-external-tool.api'

type EmbeddedBrowserExternalToolSettingsProps = {
  onBack: () => void
}

function cloneSettings(settings: EmbeddedBrowserExternalToolSettings): EmbeddedBrowserExternalToolSettings {
  return {
    aria2: { ...settings.aria2 },
    command: { ...settings.command },
    protocol: { ...settings.protocol },
  }
}

function areSettingsEqual(
  left: EmbeddedBrowserExternalToolSettings | null,
  right: EmbeddedBrowserExternalToolSettings | null,
) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function normalizeDraft(settings: EmbeddedBrowserExternalToolSettings): EmbeddedBrowserExternalToolSettings {
  return {
    aria2: {
      ...settings.aria2,
      downloadDir: String(settings.aria2.downloadDir || '').trim(),
      label: String(settings.aria2.label || '').trim(),
      rpcUrl: String(settings.aria2.rpcUrl || '').trim(),
      secret: String(settings.aria2.secret || '').trim(),
    },
    command: {
      ...settings.command,
      label: String(settings.command.label || '').trim(),
      template: String(settings.command.template || '').trim(),
      workingDirectory: String(settings.command.workingDirectory || '').trim(),
    },
    protocol: {
      ...settings.protocol,
      label: String(settings.protocol.label || '').trim(),
      urlTemplate: String(settings.protocol.urlTemplate || '').trim(),
    },
  }
}

function validateSettings(settings: EmbeddedBrowserExternalToolSettings): MessageKey | null {
  if (settings.aria2.enabled && !settings.aria2.rpcUrl) {
    return 'browser-settings.external.missingRpcUrl'
  }
  if (settings.command.enabled && !settings.command.template) {
    return 'browser-settings.external.missingCommand'
  }
  if (settings.protocol.enabled && !settings.protocol.urlTemplate) {
    return 'browser-settings.external.missingProtocol'
  }
  return null
}

export default function EmbeddedBrowserExternalToolSettings({
  onBack,
}: EmbeddedBrowserExternalToolSettingsProps) {
  const { t, feedbackText } = useBrowserSettingsI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [resetting, setResetting] = React.useState(false)
  const [initialSettings, setInitialSettings] = React.useState<EmbeddedBrowserExternalToolSettings | null>(null)
  const [draftSettings, setDraftSettings] = React.useState<EmbeddedBrowserExternalToolSettings | null>(null)

  const loadSettings = React.useCallback(async () => {
    setLoading(true)
    try {
      const settings = await fetchEmbeddedBrowserExternalToolSettings()
      const cloned = cloneSettings(settings)
      setInitialSettings(cloned)
      setDraftSettings(cloneSettings(cloned))
    } catch {
      Toast.error(feedbackText('browser-settings.external.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [feedbackText, Toast])

  React.useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const updateDraft = React.useCallback(
    (updater: (current: EmbeddedBrowserExternalToolSettings) => EmbeddedBrowserExternalToolSettings) => {
      setDraftSettings((current) => {
        if (!current) {
          return current
        }
        return updater(current)
      })
    },
    [],
  )

  const dirty = React.useMemo(
    () => !areSettingsEqual(initialSettings, draftSettings),
    [draftSettings, initialSettings],
  )

  const handleSave = React.useCallback(async () => {
    if (!draftSettings) {
      return
    }
    const normalizedDraft = normalizeDraft(draftSettings)
    const validationError = validateSettings(normalizedDraft)
    if (validationError) {
      Toast.error(feedbackText(validationError))
      return
    }
    setSaving(true)
    try {
      const nextSettings = await updateEmbeddedBrowserExternalToolSettings(normalizedDraft)
      const cloned = cloneSettings(nextSettings)
      setInitialSettings(cloned)
      setDraftSettings(cloneSettings(cloned))
      Toast.success(feedbackText('browser-settings.external.saved'))
    } catch {
      Toast.error(feedbackText('browser-settings.external.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [feedbackText, Toast, draftSettings])

  const handleReset = React.useCallback(async () => {
    setResetting(true)
    try {
      const nextSettings = await resetEmbeddedBrowserExternalToolSettings()
      const cloned = cloneSettings(nextSettings)
      setInitialSettings(cloned)
      setDraftSettings(cloneSettings(cloned))
      Toast.success(feedbackText('browser-settings.external.resetSuccess'))
    } catch {
      Toast.error(feedbackText('browser-settings.shared.resetFailed'))
    } finally {
      setResetting(false)
    }
  }, [feedbackText, Toast])

  return (
    <ExternalToolSettingsContainer>
      <div className="external-tool-header">
        <div className="external-tool-header-left">
          <button
            type="button"
            className="external-tool-back-btn"
            onClick={onBack}
            aria-label={t('browser-settings.shared.back')}
          >
            <IconArrowLeft size="large" />
          </button>
          <div className="external-tool-header-title">{t('browser-settings.external.title')}</div>
          {!loading && draftSettings ? (
            <span className="external-tool-header-count">
              {t('browser-settings.external.count', { count: [draftSettings.aria2, draftSettings.command, draftSettings.protocol].filter((item) => item.enabled).length })}
            </span>
          ) : null}
        </div>
        <div className="external-tool-header-actions">
          <Button
            size="large"
            type="tertiary"
            onClick={() => void handleReset()}
            disabled={loading || resetting}
            loading={resetting}
          >
            {t('browser-settings.shared.reset')}
          </Button>
          <Button
            size="large"
            theme="solid"
            onClick={() => void handleSave()}
            loading={saving}
            disabled={loading || !dirty}
          >
            {t('browser-settings.external.save')}
          </Button>
        </div>
      </div>
      <div className="external-tool-description">
        {t('browser-settings.external.summary')}
      </div>
      {loading ? (
        <div className="external-tool-loading" role="status" aria-label={t('browser-settings.shared.loading')}>
          <Spin />
        </div>
      ) : !draftSettings ? (
        <div className="external-tool-loading">
          <span role="status">{t('browser-settings.external.loadFailed')}</span>
          <Button onClick={() => void loadSettings()}>{t('common.retry')}</Button>
        </div>
      ) : (
        <div className="external-tool-sections">
          <section className="external-tool-section">
            <div className="external-tool-section-head">
              <div>
                <div className="external-tool-section-title">aria2 RPC</div>
                <div className="external-tool-section-subtitle">
                  {t('browser-settings.external.ariaDescription')}
                </div>
              </div>
              <Switch
                aria-label={t('browser-settings.external.enableTool', { tool: 'aria2 RPC' })}
                checked={draftSettings.aria2.enabled}
                onChange={(checked) => {
                  updateDraft((current) => ({
                    ...current,
                    aria2: {
                      ...current.aria2,
                      enabled: checked,
                    },
                  }))
                }}
              />
            </div>
            <div className="external-tool-grid">
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.displayName')}
                  value={draftSettings.aria2.label}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      aria2: { ...current.aria2, label: value },
                    }))
                  }}
                />
              </div>
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.rpcUrl')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.rpcUrl')}
                  value={draftSettings.aria2.rpcUrl}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      aria2: { ...current.aria2, rpcUrl: value },
                    }))
                  }}
                  placeholder="http://localhost:6800/jsonrpc"
                />
              </div>
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.rpcSecret')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.rpcSecret')}
                  value={draftSettings.aria2.secret}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      aria2: { ...current.aria2, secret: value },
                    }))
                  }}
                  placeholder={t('browser-settings.external.optional')}
                />
              </div>
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.downloadDir')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.downloadDir')}
                  value={draftSettings.aria2.downloadDir}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      aria2: { ...current.aria2, downloadDir: value },
                    }))
                  }}
                  placeholder={t('browser-settings.external.downloadPlaceholder')}
                />
              </div>
            </div>
          </section>

          <section className="external-tool-section">
            <div className="external-tool-section-head">
              <div>
                <div className="external-tool-section-title">{t('browser-settings.external.commandTitle')}</div>
                <div className="external-tool-section-subtitle">
                  {t('browser-settings.external.commandDescription')}
                </div>
              </div>
              <Switch
                aria-label={t('browser-settings.external.enableTool', { tool: t('browser-settings.external.commandTitle') })}
                checked={draftSettings.command.enabled}
                onChange={(checked) => {
                  updateDraft((current) => ({
                    ...current,
                    command: {
                      ...current.command,
                      enabled: checked,
                    },
                  }))
                }}
              />
            </div>
            <div className="external-tool-grid">
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.displayName')}
                  value={draftSettings.command.label}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      command: { ...current.command, label: value },
                    }))
                  }}
                />
              </div>
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.workingDir')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.workingDir')}
                  value={draftSettings.command.workingDirectory}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      command: { ...current.command, workingDirectory: value },
                    }))
                  }}
                  placeholder={t('browser-settings.external.workingPlaceholder')}
                />
              </div>
            </div>
            <div className="external-tool-field">
              <div className="external-tool-label">{t('browser-settings.external.commandTemplate')}</div>
              <TextArea
                autosize={{ minRows: 4 }}
                aria-label={t('browser-settings.external.commandTemplate')}
                value={draftSettings.command.template}
                onChange={(value) => {
                  updateDraft((current) => ({
                    ...current,
                    command: { ...current.command, template: value },
                  }))
                }}
              />
              <div className="external-tool-hint">
                {t('browser-settings.external.commandVariables', { variables: '{url}, {encodedUrl}, {fileName}, {downloadDir}, {referer}, {cookie}, {userAgent}, {headerArgs}, {headersJson}' })}
              </div>
            </div>
          </section>

          <section className="external-tool-section">
            <div className="external-tool-section-head">
              <div>
                <div className="external-tool-section-title">{t('browser-settings.external.protocolTitle')}</div>
                <div className="external-tool-section-subtitle">
                  {t('browser-settings.external.protocolDescription')}
                </div>
              </div>
              <Switch
                aria-label={t('browser-settings.external.enableTool', { tool: t('browser-settings.external.protocolTitle') })}
                checked={draftSettings.protocol.enabled}
                onChange={(checked) => {
                  updateDraft((current) => ({
                    ...current,
                    protocol: {
                      ...current.protocol,
                      enabled: checked,
                    },
                  }))
                }}
              />
            </div>
            <div className="external-tool-grid">
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="large"
                  aria-label={t('browser-settings.external.displayName')}
                  value={draftSettings.protocol.label}
                  onChange={(value) => {
                    updateDraft((current) => ({
                      ...current,
                      protocol: { ...current.protocol, label: value },
                    }))
                  }}
                />
              </div>
              <div className="external-tool-field">
                <div className="external-tool-label">{t('browser-settings.external.encode')}</div>
                <Switch
                  aria-label={t('browser-settings.external.encode')}
                  checked={draftSettings.protocol.encodePayload}
                  onChange={(checked) => {
                    updateDraft((current) => ({
                      ...current,
                      protocol: {
                        ...current.protocol,
                        encodePayload: checked,
                      },
                    }))
                  }}
                />
                <div className="external-tool-hint">
                  {t('browser-settings.external.encodeDescription')}
                </div>
              </div>
            </div>
            <div className="external-tool-field">
              <div className="external-tool-label">{t('browser-settings.external.protocolTemplate')}</div>
              <TextArea
                autosize={{ minRows: 3 }}
                aria-label={t('browser-settings.external.protocolTemplate')}
                value={draftSettings.protocol.urlTemplate}
                onChange={(value) => {
                  updateDraft((current) => ({
                    ...current,
                    protocol: { ...current.protocol, urlTemplate: value },
                  }))
                }}
              />
              <div className="external-tool-hint">
                {t('browser-settings.external.protocolVariables', { example: 'm3u8dl:{url}' })}
              </div>
            </div>
          </section>
        </div>
      )}
    </ExternalToolSettingsContainer>
  )
}

const ExternalToolSettingsContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 32px 36px 40px;

  .external-tool-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .external-tool-header-left {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }

  .external-tool-back-btn {
    width: 40px;
    height: 40px;
    border-radius: 8px;
    border: 1px solid var(--semi-color-border);
    background: var(--semi-color-bg-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: var(--semi-color-text-0);
  }

  .external-tool-header-title {
    font-size: 24px;
    font-weight: 700;
    color: var(--semi-color-text-0);
  }

  .external-tool-header-count {
    font-size: 16px;
    line-height: 1.6;
    color: var(--semi-color-text-2);
  }

  .external-tool-header-actions {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }

  .external-tool-description {
    font-size: 16px;
    line-height: 1.6;
    color: var(--semi-color-text-1);
  }

  .external-tool-loading {
    min-height: 240px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .external-tool-sections {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .external-tool-section {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px;
    border-radius: 8px;
    border: 1px solid var(--semi-color-border);
    background: var(--semi-color-bg-1);
  }

  .external-tool-section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }

  .external-tool-section-title {
    font-size: 20px;
    font-weight: 700;
    color: var(--semi-color-text-0);
  }

  .external-tool-section-subtitle {
    margin-top: 6px;
    font-size: 16px;
    line-height: 1.6;
    color: var(--semi-color-text-2);
  }

  .external-tool-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 16px;
  }

  .external-tool-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .external-tool-label {
    font-size: 16px;
    font-weight: 600;
    color: var(--semi-color-text-1);
  }

  .external-tool-hint {
    font-size: 16px;
    line-height: 1.6;
    color: var(--semi-color-text-2);
  }
`
