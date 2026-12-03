import OutlineIcon from '@/components/ui/outline-icon'
import BrowserSettingsBackButton from '../../BrowserSettingsBackButton'
import type { MessageKey } from '@/shared/i18n'
import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import { Button, Input, Spin, Switch, TextArea } from '@douyinfe/semi-ui'
import styled from 'styled-components'
import { BrowserSettingsForm } from '../../components/browser-settings-form.styles'

import { parseExternalToolCommand } from '../model/command-template'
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
  if (settings.aria2.enabled) {
    try {
      const url = new URL(settings.aria2.rpcUrl)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'browser-settings.external.invalidRpcUrl'
    } catch {
      return 'browser-settings.external.invalidRpcUrl'
    }
  }
  if (settings.command.enabled && !settings.command.template) {
    return 'browser-settings.external.missingCommand'
  }
  if (settings.command.enabled && !parseExternalToolCommand(settings.command.template)) {
    return 'browser-settings.external.invalidCommand'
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
  const [confirmReset, setConfirmReset] = React.useState(false)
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
      setConfirmReset(false)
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
      return false
    }
    const normalizedDraft = normalizeDraft(draftSettings)
    const validationError = validateSettings(normalizedDraft)
    if (validationError) {
      Toast.error(feedbackText(validationError))
      return false
    }
    setSaving(true)
    try {
      const nextSettings = await updateEmbeddedBrowserExternalToolSettings(normalizedDraft)
      const cloned = cloneSettings(nextSettings)
      setInitialSettings(cloned)
      setDraftSettings((current) => current === draftSettings ? cloneSettings(cloned) : current)
      Toast.success(feedbackText('browser-settings.external.saved'))
      return true
    } catch {
      Toast.error(feedbackText('browser-settings.external.saveFailed'))
      return false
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
      setDraftSettings((current) => current === draftSettings ? cloneSettings(cloned) : current)
      setConfirmReset(false)
      Toast.success(feedbackText('browser-settings.external.resetSuccess'))
    } catch {
      Toast.error(feedbackText('browser-settings.shared.resetFailed'))
    } finally {
      setResetting(false)
    }
  }, [feedbackText, Toast, draftSettings])

  return (
    <ExternalToolSettingsContainer>
      <div className="settings-toolbar">
        <div className="settings-title-group">
          <BrowserSettingsBackButton className="external-tool-back-btn" dirty={dirty} busy={saving || resetting} onSave={handleSave} onBack={onBack} />
          <h1>{t('browser-settings.external.title')}</h1>
        </div>
        <div className="settings-actions">
          {confirmReset && (
            <Button size="default" onClick={() => setConfirmReset(false)} disabled={resetting}>{t('common.cancel')}</Button>
          )}
          <Button
            size="default"
            type={confirmReset ? 'danger' : 'tertiary'}
            onClick={() => confirmReset ? void handleReset() : setConfirmReset(true)}
            disabled={loading || saving || resetting}
            loading={resetting}
          >
            {confirmReset ? t('browser-settings.external.confirmReset') : t('browser-settings.shared.reset')}
          </Button>
          <Button
            size="default"
            theme="solid"
            onClick={() => void handleSave()}
            loading={saving}
            disabled={loading || saving || resetting || confirmReset || !dirty}
          >
            {t('browser-settings.external.save')}
          </Button>
        </div>
        {confirmReset && <div className="settings-reset-warning" role="status">{t('browser-settings.external.resetWarning')}</div>}
      </div>
      <div className="settings-intro">
        {!loading && initialSettings && <span className="settings-count">{t('browser-settings.external.count', { count: Object.values(initialSettings).filter((item) => item.enabled).length })}</span>}
        {t('browser-settings.external.summary')}
      </div>
      {loading ? (
        <div className="settings-load-state" role="status" aria-label={t('browser-settings.shared.loading')}>
          <Spin size="small" indicator={<OutlineIcon name="loading" inheritColor />} />
        </div>
      ) : !draftSettings ? (
        <div className="settings-load-state">
          <span role="status">{t('browser-settings.external.loadFailed')}</span>
          <Button onClick={() => void loadSettings()}>{t('common.retry')}</Button>
        </div>
      ) : (
        <div className="settings-sections" {...(saving || resetting ? { inert: '' } : {})}>
          <section className="settings-section">
            <div className="settings-section-heading">
              <div>
                <h2>aria2 RPC</h2>
                <div className="settings-help">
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
            <div className="external-tool-fields settings-body">
              <div className="external-tool-field">
                <div className="settings-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="default"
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
                <div className="settings-label">{t('browser-settings.external.rpcUrl')}</div>
                <Input
                  size="default"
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
                <div className="settings-label">{t('browser-settings.external.rpcSecret')}</div>
                <Input
                  size="default"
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
                <div className="settings-label">{t('browser-settings.external.downloadDir')}</div>
                <Input
                  size="default"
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

          <section className="settings-section">
            <div className="settings-section-heading">
              <div>
                <h2>{t('browser-settings.external.commandTitle')}</h2>
                <div className="settings-help">
                  {t('browser-settings.external.commandDescription', { headers: '{headerArgs}' })}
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
            <div className="external-tool-fields settings-body">
              <div className="external-tool-field">
                <div className="settings-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="default"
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
                <div className="settings-label">{t('browser-settings.external.workingDir')}</div>
                <Input
                  size="default"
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
              <div className="settings-label">{t('browser-settings.external.commandTemplate')}</div>
              <TextArea
                autosize={{ minRows: 2, maxRows: 6 }}
                aria-label={t('browser-settings.external.commandTemplate')}
                value={draftSettings.command.template}
                onChange={(value) => {
                  updateDraft((current) => ({
                    ...current,
                    command: { ...current.command, template: value },
                  }))
                }}
              />
              <div className="settings-help">
                {t('browser-settings.external.commandVariables', { variables: '{url}, {encodedUrl}, {fileName}, {downloadDir}, {referer}, {cookie}, {userAgent}, {headerArgs}, {headersJson}' })}
              </div>
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-heading">
              <div>
                <h2>{t('browser-settings.external.protocolTitle')}</h2>
                <div className="settings-help">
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
            <div className="external-tool-fields settings-body">
              <div className="external-tool-field">
                <div className="settings-label">{t('browser-settings.external.displayName')}</div>
                <Input
                  size="default"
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
              <div className="external-tool-field external-tool-encoding">
                <div className="settings-label">{t('browser-settings.external.encode')}</div>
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
                <div className="settings-help">
                  {t('browser-settings.external.encodeDescription')}
                </div>
              </div>
            </div>
            <div className="external-tool-field">
              <div className="settings-label">{t('browser-settings.external.protocolTemplate')}</div>
              <TextArea
                autosize={{ minRows: 2, maxRows: 6 }}
                aria-label={t('browser-settings.external.protocolTemplate')}
                value={draftSettings.protocol.urlTemplate}
                onChange={(value) => {
                  updateDraft((current) => ({
                    ...current,
                    protocol: { ...current.protocol, urlTemplate: value },
                  }))
                }}
              />
              <div className="settings-help">
                {t('browser-settings.external.protocolVariables', { example: 'm3u8dl:{url}' })}
              </div>
            </div>
          </section>
        </div>
      )}
    </ExternalToolSettingsContainer>
  )
}

const ExternalToolSettingsContainer = styled(BrowserSettingsForm)`
  .external-tool-fields { display: grid; gap: 9px; }
  .external-tool-field {
    display: grid;
    grid-template-columns: minmax(115px, 22%) minmax(0, 1fr);
    gap: 3px 14px;
    align-items: start;
    min-width: 0;
  }
  .external-tool-field > .settings-label { padding-top: 6px; }
  .external-tool-field .settings-help { grid-column: 2; }
  .external-tool-field .semi-switch { align-self: center; }
  .settings-section > .external-tool-field { margin-top: 9px; }
  .external-tool-field textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  @container browser-settings-form (max-width: 500px) {
    .external-tool-field { grid-template-columns: minmax(0, 1fr); gap: 4px; }
    .external-tool-field > .settings-label { padding-top: 0; }
    .external-tool-field .settings-help { grid-column: 1; }
    .external-tool-fields { gap: 10px; }
    .external-tool-encoding { grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
    .external-tool-encoding .settings-help { grid-column: 1 / -1; }
  }
`
