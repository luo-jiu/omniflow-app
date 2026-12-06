import BrowserSettingsBackButton from '../../BrowserSettingsBackButton'
import type { MessageKey } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'
import { useBrowserSettingsI18n } from '../../useBrowserSettingsI18n'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'
import { Button, Input, Spin, Switch, TextArea } from '@douyinfe/semi-ui'
import OutlineIcon from '@/components/ui/outline-icon'
import styled from 'styled-components'
import { CompactModal } from '@/components/ui/compact-modal'
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host'
import { BrowserSettingsForm } from '../../components/browser-settings-form.styles'

import type {
  EmbeddedBrowserCaptureRegexRule,
  EmbeddedBrowserCaptureRuleSet,
} from '../model/embedded-browser-capture-rules'
import { parseCaptureTypeRule } from '../model/embedded-browser-capture-rules'
import {
  createDefaultCaptureRegexRule,
  fetchEmbeddedBrowserResourceCaptureRules,
  normalizeMultilineRuleInput,
  resetEmbeddedBrowserResourceCaptureRules,
  updateEmbeddedBrowserResourceCaptureRules,
} from '../services/embedded-browser-capture-rule.api'

type EmbeddedBrowserCaptureRuleSettingsProps = {
  onBack: () => void
}

function formatRuleList(values: string[]) {
  return values.join('\n')
}

function cloneRuleSet(ruleSet: EmbeddedBrowserCaptureRuleSet): EmbeddedBrowserCaptureRuleSet {
  return {
    domainBlacklist: [...ruleSet.domainBlacklist],
    domainWhitelist: [...ruleSet.domainWhitelist],
    extensions: [...ruleSet.extensions],
    mimeTypes: [...ruleSet.mimeTypes],
    regexRules: ruleSet.regexRules.map((rule) => ({ ...rule })),
    version: ruleSet.version,
  }
}

function areRuleSetsEqual(
  left: EmbeddedBrowserCaptureRuleSet | null,
  right: EmbeddedBrowserCaptureRuleSet | null,
) {
  return JSON.stringify(left) === JSON.stringify(right)
}

type CaptureRuleError = {
  key: MessageKey
  name?: string
}

function validateRuleSet(ruleSet: EmbeddedBrowserCaptureRuleSet): CaptureRuleError | null {
  for (const values of [ruleSet.extensions, ruleSet.mimeTypes]) {
    const seen = new Set<string>()
    for (const line of values) {
      const rule = parseCaptureTypeRule(line)
      if (!rule) return { key: 'browser-settings.capture.invalidSizeRule', name: line }
      if (seen.has(rule.name)) return { key: 'browser-settings.capture.duplicateType', name: rule.name }
      seen.add(rule.name)
    }
  }
  for (const rule of ruleSet.regexRules) {
    if (!String(rule.label || '').trim()) {
      return { key: 'browser-settings.capture.missingName' }
    }
    if (!String(rule.pattern || '').trim()) {
      return { key: 'browser-settings.capture.missingPattern', name: rule.label }
    }
    try {
      new RegExp(rule.pattern, rule.flags || 'ig')
    } catch {
      return { key: 'browser-settings.capture.invalidPattern', name: rule.label }
    }
  }
  return null
}

function normalizeRuleSetDraft(ruleSet: EmbeddedBrowserCaptureRuleSet): EmbeddedBrowserCaptureRuleSet {
  return {
    domainBlacklist: normalizeMultilineRuleInput(formatRuleList(ruleSet.domainBlacklist)),
    domainWhitelist: normalizeMultilineRuleInput(formatRuleList(ruleSet.domainWhitelist)),
    extensions: normalizeMultilineRuleInput(formatRuleList(ruleSet.extensions)).map((item) =>
      item.replace(/^\./, '').toLowerCase(),
    ),
    mimeTypes: normalizeMultilineRuleInput(formatRuleList(ruleSet.mimeTypes)).map((item) =>
      item.toLowerCase(),
    ),
    regexRules: ruleSet.regexRules.map((rule) => ({
      ...rule,
      ext: String(rule.ext || '').trim().replace(/^\./, '').toLowerCase(),
      flags: String(rule.flags || '').trim() || 'ig',
      label: String(rule.label || '').trim(),
      pattern: String(rule.pattern || '').trim(),
    })),
    version: ruleSet.version,
  }
}

export default function EmbeddedBrowserCaptureRuleSettings({
  onBack,
}: EmbeddedBrowserCaptureRuleSettingsProps) {
  const { t, feedbackText } = useBrowserSettingsI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [resetting, setResetting] = React.useState(false)
  const [resetConfirmVisible, setResetConfirmVisible] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const resetHost = useWorkspaceModalHost(resetConfirmVisible, () => { if (!resetting) setResetConfirmVisible(false) }, !resetting, rootRef.current?.ownerDocument)
  const [initialRuleSet, setInitialRuleSet] = React.useState<EmbeddedBrowserCaptureRuleSet | null>(null)
  const [draftRuleSet, setDraftRuleSet] = React.useState<EmbeddedBrowserCaptureRuleSet | null>(null)

  const loadRuleSet = React.useCallback(async () => {
    setLoading(true)
    try {
      const ruleSet = await fetchEmbeddedBrowserResourceCaptureRules()
      const nextRuleSet = cloneRuleSet(ruleSet)
      setInitialRuleSet(nextRuleSet)
      setDraftRuleSet(cloneRuleSet(nextRuleSet))
    } catch {
      Toast.error(feedbackText('browser-settings.capture.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [feedbackText, Toast])

  React.useEffect(() => {
    void loadRuleSet()
  }, [loadRuleSet])

  const builtInRules = React.useMemo(
    () => draftRuleSet?.regexRules.filter((rule) => rule.builtIn) || [],
    [draftRuleSet],
  )

  const customRules = React.useMemo(
    () => draftRuleSet?.regexRules.filter((rule) => !rule.builtIn) || [],
    [draftRuleSet],
  )

  const dirty = React.useMemo(
    () => !areRuleSetsEqual(initialRuleSet, draftRuleSet),
    [draftRuleSet, initialRuleSet],
  )

  const updateDraft = React.useCallback((updater: (current: EmbeddedBrowserCaptureRuleSet) => EmbeddedBrowserCaptureRuleSet) => {
    setDraftRuleSet((current) => {
      if (!current) {
        return current
      }
      return updater(current)
    })
  }, [])

  const handleRuleChange = React.useCallback((
    ruleId: string,
    patch: Partial<EmbeddedBrowserCaptureRegexRule>,
  ) => {
    updateDraft((current) => ({
      ...current,
      regexRules: current.regexRules.map((rule) => (
        rule.id === ruleId
          ? {
            ...rule,
            ...patch,
          }
          : rule
      )),
    }))
  }, [updateDraft])

  const handleDeleteRule = React.useCallback((ruleId: string) => {
    updateDraft((current) => ({
      ...current,
      regexRules: current.regexRules.filter((rule) => rule.id !== ruleId),
    }))
  }, [updateDraft])

  const handleAddRule = React.useCallback(() => {
    updateDraft((current) => ({
      ...current,
      regexRules: [
        ...current.regexRules,
        createDefaultCaptureRegexRule(),
      ],
    }))
  }, [updateDraft])

  const handleSave = React.useCallback(async () => {
    if (!draftRuleSet) {
      return false
    }
    const normalizedDraft = normalizeRuleSetDraft(draftRuleSet)
    const validationError = validateRuleSet(normalizedDraft)
    if (validationError) {
      Toast.error(feedbackText(validationError.key, { name: validationError.name }))
      return false
    }
    setSaving(true)
    try {
      const nextRuleSet = await updateEmbeddedBrowserResourceCaptureRules(normalizedDraft)
      const cloned = cloneRuleSet(nextRuleSet)
      setInitialRuleSet(cloned)
      setDraftRuleSet(current => current === draftRuleSet ? cloneRuleSet(cloned) : current)
      Toast.success(feedbackText('browser-settings.capture.saved'))
      return true
    } catch {
      Toast.error(feedbackText('browser-settings.capture.saveFailed'))
      return false
    } finally {
      setSaving(false)
    }
  }, [feedbackText, Toast, draftRuleSet])

  const handleReset = React.useCallback(async () => {
    setResetting(true)
    try {
      const nextRuleSet = await resetEmbeddedBrowserResourceCaptureRules()
      const cloned = cloneRuleSet(nextRuleSet)
      setInitialRuleSet(cloned)
      setDraftRuleSet(current => current === draftRuleSet ? cloneRuleSet(cloned) : current)
      setResetConfirmVisible(false)
      Toast.success(feedbackText('browser-settings.capture.resetSuccess'))
    } catch {
      Toast.error(feedbackText('browser-settings.shared.resetFailed'))
    } finally {
      setResetting(false)
    }
  }, [feedbackText, Toast, draftRuleSet])

  const extensionText = React.useMemo(
    () => formatRuleList(draftRuleSet?.extensions || []),
    [draftRuleSet],
  )

  const mimeTypeText = React.useMemo(
    () => formatRuleList(draftRuleSet?.mimeTypes || []),
    [draftRuleSet],
  )

  const domainBlacklistText = React.useMemo(
    () => formatRuleList(draftRuleSet?.domainBlacklist || []),
    [draftRuleSet],
  )

  const domainWhitelistText = React.useMemo(
    () => formatRuleList(draftRuleSet?.domainWhitelist || []),
    [draftRuleSet],
  )

  return (
    <CaptureRuleSettingsContainer ref={rootRef}>
      <div className="settings-toolbar">
        <div className="settings-title-group">
          <BrowserSettingsBackButton className="capture-back-btn" dirty={dirty} busy={saving || resetting} onSave={handleSave} onBack={onBack} />
          <h1>{t('browser-settings.capture.title')}</h1>
        </div>
        <div className="settings-actions">
          <Button
            size="default"
            type="tertiary"
            onClick={() => setResetConfirmVisible(true)}
            disabled={loading || resetting || saving}
          >
            {t('browser-settings.shared.reset')}
          </Button>
          <Button
            size="default"
            theme="solid"
            onClick={() => void handleSave()}
            loading={saving}
            disabled={loading || saving || resetting || !dirty}
          >
            {t('browser-settings.capture.save')}
          </Button>
        </div>
      </div>

      <div className="settings-intro">
        {!loading && draftRuleSet && <span className="settings-count">{t('browser-settings.capture.count', { count: draftRuleSet.regexRules.length })}</span>}
        {t('browser-settings.capture.summary')}
      </div>

      {loading ? (
        <div className="settings-load-state" role="status" aria-label={t('browser-settings.shared.loading')}>
          <Spin size="small" indicator={<OutlineIcon name="loading" inheritColor />} />
        </div>
      ) : !draftRuleSet ? (
        <div className="settings-load-state">
          <span role="status">{t('browser-settings.capture.loadFailed')}</span>
          <Button onClick={() => void loadRuleSet()}>{t('common.retry')}</Button>
        </div>
      ) : (
        <div className="settings-sections">
          <section className="settings-section">
            <h2>{t('browser-settings.capture.matchTitle')}</h2>
            <div className="settings-help">
              {t('browser-settings.capture.matchDescription')}
            </div>
            <div className="capture-grid settings-body">
              <label className="capture-field">
                <span className="settings-label">{t('browser-settings.capture.extensions')}</span>
                <TextArea
                  autosize={{ minRows: 3, maxRows: 5 }}
                  value={extensionText}
                  onChange={(value) => updateDraft((current) => ({
                    ...current,
                    extensions: String(value ?? '').split('\n'),
                  }))}
                  placeholder="mp4&#10;m3u8&#10;mpd"
                />
              </label>
              <label className="capture-field">
                <span className="settings-label">{t('browser-settings.capture.mime')}</span>
                <TextArea
                  autosize={{ minRows: 3, maxRows: 5 }}
                  value={mimeTypeText}
                  onChange={(value) => updateDraft((current) => ({
                    ...current,
                    mimeTypes: String(value ?? '').split('\n'),
                  }))}
                  placeholder="video/*&#10;audio/*&#10;application/dash+xml"
                />
              </label>
            </div>
          </section>

          <section className="settings-section">
            <h2>{t('browser-settings.capture.domainTitle')}</h2>
            <div className="settings-help">
              {t('browser-settings.capture.domainDescription')}
            </div>
            <div className="capture-grid settings-body">
              <label className="capture-field">
                <span className="settings-label">{t('browser-settings.capture.blocklist')}</span>
                <TextArea
                  autosize={{ minRows: 2, maxRows: 5 }}
                  value={domainBlacklistText}
                  onChange={(value) => updateDraft((current) => ({
                    ...current,
                    domainBlacklist: String(value ?? '').split('\n'),
                  }))}
                  placeholder="ads.example.com"
                />
              </label>
              <label className="capture-field">
                <span className="settings-label">{t('browser-settings.capture.allowlist')}</span>
                <TextArea
                  autosize={{ minRows: 2, maxRows: 5 }}
                  value={domainWhitelistText}
                  onChange={(value) => updateDraft((current) => ({
                    ...current,
                    domainWhitelist: String(value ?? '').split('\n'),
                  }))}
                  placeholder={t('browser-settings.capture.allowlistPlaceholder')}
                />
              </label>
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-heading">
              <div>
                <h2>{t('browser-settings.capture.builtInTitle')}</h2>
                <div className="settings-help">
                  {t('browser-settings.capture.builtInDescription')}
                </div>
              </div>
            </div>
            <div className="capture-rule-list settings-body">
              {builtInRules.map((rule) => (
                <BuiltInCaptureRule key={rule.id} rule={rule} onChange={handleRuleChange} />
              ))}
            </div>
          </section>

          <section className="settings-section">
            <div className="settings-section-heading">
              <div>
                <h2>{t('browser-settings.capture.customTitle')}</h2>
                <div className="settings-help">
                  {t('browser-settings.capture.customDescription')}
                </div>
              </div>
              <Button
                icon={<OutlineIcon name="plus" variant="rounded" inheritColor />}
                size="default"
                type="primary"
                onClick={handleAddRule}
              >
                {t('browser-settings.capture.add')}
              </Button>
            </div>
            {customRules.length === 0 ? (
              <div className="settings-help settings-body">
                {t('browser-settings.capture.empty')}
              </div>
            ) : (
              <div className="capture-rule-list settings-body">
                {customRules.map((rule) => (
                  <CaptureRuleEditor
                    key={rule.id}
                    rule={rule}
                    onChange={handleRuleChange}
                    onDelete={handleDeleteRule}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <CompactModal {...resetHost} centered maskClosable={false} closable={!resetting}
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        title={t('browser-settings.capture.resetTitle')}
        visible={resetConfirmVisible}
        cancelButtonProps={{ disabled: resetting }}
        onOk={() => void handleReset()}
        okText={t('browser-settings.shared.reset')}
        cancelText={t('common.cancel')}
        confirmLoading={resetting}
      >
        {t('browser-settings.capture.resetConfirm')}
      </CompactModal>
    </CaptureRuleSettingsContainer>
  )
}

type CaptureRuleEditorProps = {
  onChange: (ruleId: string, patch: Partial<EmbeddedBrowserCaptureRegexRule>) => void
  onDelete?: (ruleId: string) => void
  rule: EmbeddedBrowserCaptureRegexRule
}

const builtInRuleKeys = new Map<string, MessageKey>([
  ['iqiyi-json', 'browser-settings.capture.iqiyiJson'],
  ['bilibili-live-m4s', 'browser-settings.capture.bilibiliLive'],
  ['instagram-bytestart', 'browser-settings.capture.instagramBytestart'],
  ['facebook-bytestart', 'browser-settings.capture.facebookBytestart'],
])

function BuiltInCaptureRule({ onChange, rule }: CaptureRuleEditorProps) {
  const { t } = useI18n()
  const [showDetails, setShowDetails] = React.useState(false)
  const detailsId = React.useId()
  const nameKey = builtInRuleKeys.get(rule.id)
  const name = nameKey ? t(nameKey) : rule.label
  return (
    <div className="capture-builtin">
      <div className="capture-builtin-main">
        <input className="capture-builtin-name" aria-label={t('browser-settings.capture.name')} value={name} title={name} readOnly />
        <button
          className="capture-details-button"
          type="button"
          aria-label={t('browser-settings.capture.ruleDetails', { name })}
          aria-expanded={showDetails}
          aria-controls={detailsId}
          onClick={() => setShowDetails((open) => !open)}
        >
          {t('browser-settings.capture.details')} <OutlineIcon name="chevron-down" inheritColor />
        </button>
        <Switch
          aria-label={t('browser-settings.capture.enableNamed', { name })}
          checked={rule.enabled}
          onChange={(checked) => onChange(rule.id, { enabled: checked })}
        />
      </div>
      <dl id={detailsId} className="capture-builtin-details" hidden={!showDetails}>
        <dt>{t('browser-settings.capture.pattern')}</dt><dd><code>{rule.pattern}</code></dd>
        <dt>{t('browser-settings.capture.flags')}</dt><dd><code>{rule.flags || '—'}</code></dd>
        <dt>{t('browser-settings.capture.rewriteExtension')}</dt><dd><code>{rule.ext || '—'}</code></dd>
        <dt>{t('browser-settings.capture.onMatch')}</dt>
        <dd>{rule.blacklist ? t('browser-settings.capture.skipMatch') : t('browser-settings.capture.keepMatch')}</dd>
      </dl>
    </div>
  )
}

function CaptureRuleEditor({ onChange, onDelete, rule }: CaptureRuleEditorProps) {
  const { t } = useI18n()
  return (
    <div className="capture-custom">
      <div className="capture-custom-heading">
        <label className="capture-field">
          <span className="settings-label">{t('browser-settings.capture.name')}</span>
          <Input
            value={rule.label}
            onChange={(value) => onChange(rule.id, { label: String(value || '') })}
            placeholder={t('browser-settings.capture.namePlaceholder')}
          />
        </label>
        <div className="capture-options">
          <label>
            <Switch size="small" aria-label={t('browser-settings.capture.enabled')} checked={rule.enabled}
              onChange={(checked) => onChange(rule.id, { enabled: checked })} />
            {t('browser-settings.capture.enabled')}
          </label>
          <label>
            <Switch size="small" aria-label={t('browser-settings.capture.blockRule')} checked={Boolean(rule.blacklist)}
              onChange={(checked) => onChange(rule.id, { blacklist: checked })} />
            {t('browser-settings.capture.blockRule')}
          </label>
          {onDelete && (
            <button
              type="button"
              className="settings-icon-action capture-delete"
              onClick={() => onDelete(rule.id)}
              aria-label={t('browser-settings.capture.delete', { name: rule.label || t('browser-settings.capture.untitled') })}
              title={t('browser-settings.capture.delete', { name: rule.label || t('browser-settings.capture.untitled') })}
            ><OutlineIcon name="trash" variant="rounded" inheritColor /></button>
          )}
        </div>
      </div>
      <div className="capture-custom-match">
        <label className="capture-field capture-pattern">
          <span className="settings-label">{t('browser-settings.capture.pattern')}</span>
          <TextArea
            autosize={{ minRows: 2, maxRows: 6 }}
            value={rule.pattern}
            onChange={(value) => onChange(rule.id, { pattern: String(value || '') })}
            placeholder="https://example.com/.*"
          />
        </label>
        <label className="capture-field">
          <span className="settings-label">{t('browser-settings.capture.flags')}</span>
          <Input value={rule.flags} onChange={(value) => onChange(rule.id, { flags: String(value || '') })} placeholder="ig" />
        </label>
        <label className="capture-field">
          <span className="settings-label">{t('browser-settings.capture.rewriteExtension')}</span>
          <Input value={rule.ext || ''} onChange={(value) => onChange(rule.id, { ext: String(value || '') })}
            placeholder={t('browser-settings.capture.rewritePlaceholder')} />
        </label>
      </div>
    </div>
  )
}

const CaptureRuleSettingsContainer = styled(BrowserSettingsForm)`
  .capture-grid, .capture-custom-match {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  .capture-field { display: grid; align-content: start; gap: 4px; min-width: 0; }
  .capture-field textarea, .capture-builtin-details code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  .capture-builtin, .capture-custom {
    min-width: 0;
    border-radius: var(--app-radius-small);
    padding: 3px 10px;
  }
  .capture-builtin:nth-child(even), .capture-custom:nth-child(even) { background: var(--semi-color-fill-0); }
  .capture-builtin-main { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 10px; min-height: 35px; }
  .capture-builtin-name {
    width: 100%; min-width: 0; padding: 2px 0;
    border: 0; border-radius: var(--app-radius-small); background: transparent;
    font: inherit; font-size: 13px; color: var(--app-text); text-overflow: ellipsis;
  }
  .capture-details-button {
    display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 0 5px;
    border: 0; border-radius: var(--app-radius-small); background: transparent; color: var(--app-text-muted); cursor: pointer; font-size: 12px;
  }
  .capture-details-button:hover { color: var(--app-text); background: var(--semi-color-fill-0); }
  .capture-details-button[aria-expanded='true'] svg { transform: rotate(180deg); }
  .capture-builtin-details { display: grid; grid-template-columns: minmax(88px, 22%) minmax(0, 1fr); gap: 4px 12px; margin: 0; padding: 4px 0 9px; font-size: 12px; line-height: 1.5; }
  .capture-builtin-details[hidden] { display: none; }
  .capture-builtin-details dt { color: var(--app-text-muted); }
  .capture-builtin-details dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .capture-custom { display: grid; gap: 8px; padding-block: 10px; }
  .capture-custom-heading { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 8px 16px; }
  .capture-options { display: flex; flex-wrap: wrap; gap: 3px 12px; align-items: center; }
  .capture-options label { display: flex; align-items: center; gap: 5px; min-height: 28px; font-size: 12px; }
  .capture-delete:hover { color: var(--semi-color-danger); }
  .capture-custom-match { grid-template-columns: minmax(0, 1fr) minmax(75px, .2fr) minmax(100px, .32fr); gap: 10px; }
  @container browser-settings-form (max-width: 580px) {
    .capture-custom-heading { grid-template-columns: minmax(0, 1fr); }
    .capture-custom-match { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .capture-pattern { grid-column: 1 / -1; }
  }
  @container browser-settings-form (max-width: 420px) {
    .capture-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
    .capture-custom { padding-inline: 6px; }
  }
`
