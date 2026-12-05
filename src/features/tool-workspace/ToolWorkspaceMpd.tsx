import { useId } from 'react'
import { Button } from '@douyinfe/semi-ui'
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select'
import { DisclosureSummary } from '@/components/ui/disclosure-summary'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback'
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import { formatResourceTitle, formatResourceOrigin } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import { formatHlsDuration } from '@/features/embedded-browser/resources/model/hls-duration'
import { isHttpResource } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request'
import { useI18n } from '@/shared/i18n/react'
import type { MessageKey } from '@/shared/i18n'
import type { ToolWorkspaceMediaMpdRequest } from './types'
import type { MpdRepresentationOption, MpdTaskStatus } from './hooks/useMpdDownloadTask'
import { ManifestTaskProgress } from './ManifestTaskProgress'
import { MpdFragmentList } from './MpdFragmentList'
import { HlsWorkspace as ManifestWorkspace } from './ToolWorkspaceHls.styles'
import { MediaActionBar, WorkspaceLabel } from './styles'

type ToolWorkspaceMpdProps = {
  audioRepresentationOptions: MpdRepresentationOption[]
  disableSaveAction?: boolean
  mpdRequest: ToolWorkspaceMediaMpdRequest | null
  mpdTaskStatus: MpdTaskStatus
  saveActionLabel?: string
  savingMpd: boolean
  selectedAudioRepresentationId: string
  selectedVideoRepresentationId: string
  videoRepresentationOptions: MpdRepresentationOption[]
  externalToolOptions?: EmbeddedBrowserExternalToolOption[]
  onDispatchExternalTool?: (toolKey: EmbeddedBrowserExternalToolOption['key']) => Promise<void>
  onSaveMpd: () => void
  onSetSelectedAudioRepresentationId: (value: string) => void
  onSetSelectedVideoRepresentationId: (value: string) => void
}

const stages: Record<NonNullable<MpdTaskStatus['stage']>, MessageKey> = {
  preparing: 'capture.downloads.preparing',
  downloading: 'capture.downloads.downloading',
  merging: 'capture.downloads.finalizing',
  saving: 'media.hls.saving',
}

function MpdTaskProgress({ status }: { status: MpdTaskStatus }) {
  const { t } = useI18n()
  if (status.state === 'idle') return null
  const failed = status.state === 'error'
  const label = failed ? 'capture.downloads.failed' : status.state === 'success'
    ? 'capture.downloads.completed' : stages[status.stage ?? 'preparing']
  return <ManifestTaskProgress statusLabel={t(label)} failed={failed}
    completed={status.completedSegments} total={status.totalSegments}>
    {status.error && <p role="alert" className="hls-error">{status.error}</p>}
    <details>
      <DisclosureSummary>{t('media.hls.log')}</DisclosureSummary>
      <dl className="hls-properties">
        <dt>{t('media.hls.engine')}</dt><dd>{t('media.hls.segmentDownloader')}</dd>
        {status.lastOutputPath && <><dt>{t('media.hls.outputFile')}</dt><dd>{status.lastOutputPath}</dd></>}
      </dl>
    </details>
  </ManifestTaskProgress>
}

function TrackSelect({ label, options, value, disabled, onChange }: {
  label: string
  options: MpdRepresentationOption[]
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return <label className="hls-track-field">
    <span id={id}>{label}</span>
    <CompactSelect aria-labelledby={id} position="bottomRight" value={value} optionList={options}
      disabled={disabled} placeholder={label} onChange={next => onChange(String(next || ''))} />
  </label>
}

export default function ToolWorkspaceMpd({
  audioRepresentationOptions, disableSaveAction = false, mpdRequest, mpdTaskStatus, saveActionLabel, savingMpd,
  selectedAudioRepresentationId, selectedVideoRepresentationId, videoRepresentationOptions, externalToolOptions = [],
  onDispatchExternalTool, onSaveMpd, onSetSelectedAudioRepresentationId, onSetSelectedVideoRepresentationId,
}: ToolWorkspaceMpdProps) {
  const { t } = useI18n()
  const { toast } = useBrowserWindowFeedback()
  const headingId = useId()
  const plan = mpdRequest?.plan
  const source = mpdRequest?.resource
  const sourceName = source && formatResourceTitle(source)
  const origin = source && formatResourceOrigin(source)
  const duration = plan?.durationSeconds
  const unsupported = Boolean(plan?.unsupportedReasons?.length)
  const selected = Boolean(selectedAudioRepresentationId || selectedVideoRepresentationId)
  const canSave = selected && plan && !plan.hasDrm && !unsupported && !disableSaveAction && !savingMpd
  return <ManifestWorkspace>
    <div className="hls-content">
      {mpdRequest && plan && source && <>
        <hr className="hls-divider" />
        <div className="hls-overview">
          <section className="hls-basic" aria-labelledby={headingId}>
            <WorkspaceLabel as="h3" id={headingId}>{t('media.hls.basicInfo')}</WorkspaceLabel>
            <div className="hls-settings">
              <div className="hls-source">
                <div className="hls-source-info">
                  <h4 className="hls-source-title">{source.pageTitle?.trim() || sourceName}</h4>
                  <div className="hls-meta">
                    {origin && <span>{origin}</span>}
                    <span>{t(plan.isDynamic ? 'capture.hls.live' : 'capture.hls.vod')}</span>
                    {duration != null && duration > 0 && <span>{formatHlsDuration(duration)}</span>}
                    {videoRepresentationOptions.length > 0 && <span>{t('capture.manifest.videoTrackCount', { count: videoRepresentationOptions.length })}</span>}
                    {audioRepresentationOptions.length > 0 && <span>{t('capture.manifest.audioTrackCount', { count: audioRepresentationOptions.length })}</span>}
                  </div>
                </div>
                <div className="hls-track-fields">
                  {videoRepresentationOptions.length > 0 && <TrackSelect label={t('capture.card.videoTrack')}
                    options={videoRepresentationOptions} value={selectedVideoRepresentationId} disabled={savingMpd}
                    onChange={onSetSelectedVideoRepresentationId} />}
                  {audioRepresentationOptions.length > 0 && <TrackSelect label={t('capture.preview.audio')}
                    options={videoRepresentationOptions.length
                      ? [{ label: t('media.mpd.noSeparateAudio'), value: '' }, ...audioRepresentationOptions]
                      : audioRepresentationOptions}
                    value={selectedAudioRepresentationId} disabled={savingMpd} onChange={onSetSelectedAudioRepresentationId} />}
                </div>
              </div>
              {plan.hasDrm && <p className="hls-error">{t('media.mpd.drmDownloadUnavailable')}</p>}
              {!plan.hasDrm && unsupported && <p className="hls-error">{t('capture.manifest.unsupportedDownload')}</p>}
              {!plan.hasDrm && !unsupported && !selected && <p className="hls-note">
                {t(videoRepresentationOptions.length || audioRepresentationOptions.length ? 'media.mpd.selectTrack' : 'capture.manifest.noTracks')}
              </p>}
              <details key={mpdRequest.id}>
                <DisclosureSummary>{t('capture.manifest.details')}</DisclosureSummary>
                <dl className="hls-properties">
                  <dt>{t('media.hls.sourceFile')}</dt><dd>{sourceName}</dd>
                  <dt>{t('capture.manifest.address')}</dt><dd>{plan.manifestUrl}</dd>
                  <dt>{t('capture.manifest.contentProtection')}</dt><dd>{t(plan.hasDrm ? 'capture.manifest.drmOn' : 'capture.manifest.drmOff')}</dd>
                </dl>
              </details>
            </div>
          </section>
          <MpdTaskProgress status={mpdTaskStatus} />
        </div>
      </>}
      <MpdFragmentList key={mpdRequest?.id} plan={plan} videoId={selectedVideoRepresentationId} audioId={selectedAudioRepresentationId} />
    </div>
    <MediaActionBar className="hls-download-actions">
      {source && externalToolOptions.length > 0 && isHttpResource(source) && onDispatchExternalTool &&
        <CompactActionSelect label={t('capture.card.sendTo')} position="topRight"
          options={externalToolOptions.map(tool => ({ value: tool.key, label: tool.label }))}
          onChoose={key => { void onDispatchExternalTool(key).catch(() => toast.error(t('capture.card.externalFailed'))) }} />}
      <Button type="primary" theme="solid" loading={savingMpd} disabled={!canSave} onClick={onSaveMpd}>
        {saveActionLabel ?? t('media.tool.downloadSave')}
      </Button>
    </MediaActionBar>
  </ManifestWorkspace>
}
