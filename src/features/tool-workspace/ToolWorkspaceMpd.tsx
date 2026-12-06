import { useId } from 'react'
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select'
import { DisclosureSummary } from '@/components/ui/disclosure-summary'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback'
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import { formatResourceTitle, formatResourceOrigin } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import { formatHlsDuration } from '@/features/embedded-browser/resources/model/hls-duration'
import { isHttpResource } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request'
import { useI18n } from '@/shared/i18n/react'
import type { ToolWorkspaceMediaMpdRequest } from './types'
import type { MpdRepresentationOption, MpdTaskStatus } from './hooks/useMpdDownloadTask'
import { MpdFragmentList } from './MpdFragmentList'
import { HlsWorkspace as ManifestWorkspace } from './ToolWorkspaceHls.styles'
import { MediaActionBar, WorkspaceLabel } from './styles'

type ToolWorkspaceMpdProps = {
  audioRepresentationOptions: MpdRepresentationOption[]
  mpdRequest: ToolWorkspaceMediaMpdRequest
  mpdTaskStatus: MpdTaskStatus
  savingMpd: boolean
  selectedAudioRepresentationId: string
  selectedVideoRepresentationId: string
  videoRepresentationOptions: MpdRepresentationOption[]
  externalToolOptions?: EmbeddedBrowserExternalToolOption[]
  onDispatchExternalTool?: (toolKey: EmbeddedBrowserExternalToolOption['key']) => Promise<void>
  onSetSelectedAudioRepresentationId: (value: string) => void
  onSetSelectedVideoRepresentationId: (value: string) => void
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
  audioRepresentationOptions, mpdRequest, mpdTaskStatus, savingMpd,
  selectedAudioRepresentationId, selectedVideoRepresentationId, videoRepresentationOptions, externalToolOptions = [],
  onDispatchExternalTool, onSetSelectedAudioRepresentationId, onSetSelectedVideoRepresentationId,
}: ToolWorkspaceMpdProps) {
  const { t } = useI18n()
  const { toast } = useBrowserWindowFeedback()
  const headingId = useId()
  const { plan, resource: source } = mpdRequest
  const sourceName = formatResourceTitle(source)
  const origin = formatResourceOrigin(source)
  const duration = plan.durationSeconds
  const unsupported = Boolean(plan.unsupportedReasons?.length)
  const selected = Boolean(selectedAudioRepresentationId || selectedVideoRepresentationId)
  return <ManifestWorkspace>
    <div className="hls-content">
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
            {mpdTaskStatus.error && <p role="alert" className="hls-error">{mpdTaskStatus.error}</p>}
            {mpdTaskStatus.state !== 'idle' && <details>
              <DisclosureSummary>{t('media.hls.log')}</DisclosureSummary>
              <dl className="hls-properties">
                <dt>{t('media.hls.engine')}</dt><dd>{t('media.hls.segmentDownloader')}</dd>
                {mpdTaskStatus.lastOutputPath && <><dt>{t('media.hls.outputFile')}</dt><dd>{mpdTaskStatus.lastOutputPath}</dd></>}
              </dl>
            </details>}
          </div>
        </section>
      </div>
      <MpdFragmentList key={mpdRequest.id} plan={plan} videoId={selectedVideoRepresentationId} audioId={selectedAudioRepresentationId} />
    </div>
    {externalToolOptions.length > 0 && isHttpResource(source) && onDispatchExternalTool &&
      <MediaActionBar className="hls-download-actions">
        <CompactActionSelect label={t('capture.card.sendTo')} position="topRight"
          options={externalToolOptions.map(tool => ({ value: tool.key, label: tool.label }))}
          onChoose={key => { void onDispatchExternalTool(key).catch(() => toast.error(t('capture.card.externalFailed'))) }} />
      </MediaActionBar>}
  </ManifestWorkspace>
}
