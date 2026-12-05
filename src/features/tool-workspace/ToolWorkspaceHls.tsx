import { useId } from 'react'
import { Button, InputNumber } from '@douyinfe/semi-ui'
import { CompactActionSelect, CompactSelect } from '@/components/ui/compact-select'
import { DisclosureSummary } from '@/components/ui/disclosure-summary'
import { ThemeInput } from '@/components/ui/theme-foundation'
import { useI18n } from '@/shared/i18n/react'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback'
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import { describeEmbeddedBrowserHlsKeyVerificationResult } from '@/features/embedded-browser/resources/model/embedded-browser-hls-key-verifier'
import { formatResourceOrigin, formatResourceTitle } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import { formatHlsDuration } from '@/features/embedded-browser/resources/model/hls-duration'
import { isHttpResource } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request'
import type { useHlsDownloadTask } from './hooks/useHlsDownloadTask'
import { HlsTaskProgress } from './HlsTaskProgress'
import { HlsFragmentList } from './HlsFragmentList'
import { HlsWorkspace } from './ToolWorkspaceHls.styles'
import { MediaActionBar, WorkspaceLabel } from './styles'

type HlsTask = ReturnType<typeof useHlsDownloadTask>
type ExternalTool = EmbeddedBrowserExternalToolOption

function AdvancedOptions({ task, locked }: { task: HlsTask; locked: boolean }) {
  const { t, locale } = useI18n()
  const queryId = useId()
  const keyId = useId()
  const keyErrorId = useId()
  const { hlsRequest: request, handlers } = task
  if (!request) return null
  const { plan } = request
  const maxFragment = Math.max(1, plan.fragmentCount)
  const result = task.hlsKeyVerificationResult
  const methods = [...new Set(plan.keys.map(key => key.method).filter(Boolean))].join(', ')
  return <details className="hls-section hls-advanced">
    <DisclosureSummary>{t('media.hls.advanced')}</DisclosureSummary>
    <div className="hls-advanced-body">
      {task.canTuneLocalDownloader && <div className="hls-fields">
        {([
          ['media.hls.threads', task.hlsThreadCount, 32, handlers.onSetHlsThreadCount],
          ['media.hls.first', task.hlsRangeStart, maxFragment, handlers.onSetHlsRangeStart],
          ['media.hls.last', task.hlsRangeEnd, maxFragment, handlers.onSetHlsRangeEnd],
        ] as const).filter(([label]) => !task.isLive || label === 'media.hls.threads').map(([label, value, max, change]) => <label className="hls-field" key={label}>
          <span>{t(label)}</span><InputNumber disabled={locked} aria-label={t(label)} min={1} max={max} step={1} value={value} onNumberChange={next => change(Number(next || 1))} />
        </label>)}
      </div>}
      <label htmlFor={queryId}>{t('media.hls.replaceQuery')}</label>
      <ThemeInput id={queryId} disabled={locked} spellCheck={false} placeholder={t('media.hls.queryExample')}
        value={task.hlsSegmentQueryDraft} onChange={event => handlers.onSetHlsSegmentQueryDraft(event.target.value)} />
      <label htmlFor={keyId}>{t('media.hls.key')}</label>
      <div className="hls-key-field">
        <ThemeInput id={keyId} disabled={locked} spellCheck={false} placeholder={t('media.hls.keyFormat')}
          value={task.hlsManualKeyDraft} onChange={event => handlers.onSetHlsManualKeyDraft(event.target.value)}
          aria-invalid={task.hlsManualKeyInvalid} aria-describedby={task.hlsManualKeyInvalid ? keyErrorId : undefined} />
        {task.hlsManualKeyInvalid && <p className="hls-error" id={keyErrorId}>{t('capture.hls.invalidRecordingKey')}</p>}
        {task.normalizedHlsManualKey && <p className="hls-note">{t('media.hls.keyRecognized', { format: task.hlsManualKeyInputMode })}</p>}
        {(task.hlsAes128KeyCount > 0 || task.hlsManualKeyDraft) && <div className="hls-actions">
          {task.hlsAes128KeyCount > 0 && <Button loading={task.verifyingHlsKey} onClick={handlers.onVerifyHlsKey}>{t('capture.manifest.verify')}</Button>}
          {task.hlsManualKeyDraft && <Button disabled={locked} onClick={() => handlers.onSetHlsManualKeyDraft('')}>{t('media.hls.clearKey')}</Button>}
        </div>}
        {result && <p className={result.ok ? 'hls-note' : 'hls-error'} role="status">
          {describeEmbeddedBrowserHlsKeyVerificationResult(result, locale)}
          {(result.testedCandidateCount != null || result.testedSegmentCount != null) && t('capture.manifest.keyStats', {
            candidates: result.testedCandidateCount ?? 0, segments: result.testedSegmentCount ?? 0,
          })}
        </p>}
      </div>
      <dl className="hls-properties">
        <dt>{t('media.hls.sourceFile')}</dt><dd>{formatResourceTitle(request.resource)}</dd>
        <dt>{t('capture.card.label.manifest')}</dt><dd>{t(plan.isMaster ? 'capture.manifest.master' : 'capture.manifest.media')}</dd>
        <dt>{t('media.hls.encryption')}</dt><dd>{methods || t('media.hls.none')}{methods && ' (' + plan.keys.length + ')'}</dd>
        <dt>{t('media.hls.initSegments')}</dt><dd>{plan.maps.length}</dd>
        <dt>{t('media.hls.partialSegments')}</dt><dd>{plan.partCount}</dd>
        {task.hlsSelectedVariant?.codecs && <><dt>{t('media.hls.codecs')}</dt><dd>{task.hlsSelectedVariant.codecs}</dd></>}
        {plan.renditions.length > 0 && <><dt>{t('media.hls.renditions')}</dt><dd>{plan.renditions.map((track, index) =>
          [track.name || track.type || String(index + 1), track.language, track.groupId].filter(Boolean).join(' · ')).join(' / ')}</dd></>}
      </dl>
    </div>
  </details>
}

function HlsSelect({ label, auto, value, options, disabled, onChange }: {
  label: string; auto: string; value: string; options: { label: string; value: string }[]; disabled: boolean
  onChange: (value: string) => void
}) {
  const labelId = useId()
  return <label className="hls-track-field"><span id={labelId}>{label}</span>
    <CompactSelect aria-labelledby={labelId} position="bottomRight" disabled={disabled} value={value} placeholder={auto}
      optionList={[{ label: auto, value: '' }, ...options]} onChange={next => onChange(String(next || ''))} />
  </label>
}

export default function ToolWorkspaceHls({ task, isLocal, loadingDestination = false, externalTools, onExternalTool, onCopyFailed }: {
  task: HlsTask; isLocal: boolean; loadingDestination?: boolean; externalTools: ExternalTool[]
  onExternalTool: (key: ExternalTool['key']) => Promise<void>; onCopyFailed: () => void
}) {
  const { t } = useI18n()
  const { toast } = useBrowserWindowFeedback()
  const basicHeadingId = useId()
  const { hlsRequest: request, hlsLiveRecordingState: recording, hlsTaskStatus: status, isLive, handlers } = task
  const origin = request && formatResourceOrigin(request.resource)
  const variant = task.hlsSelectedVariant
  const automaticQuality = !task.selectedHlsVariantUrl && variant?.resolution
    ? t('media.hls.autoQualityValue', { value: variant.resolution }) : t('capture.hls.autoQuality')
  const audioName = task.hlsSelectedAudioRendition?.name || task.hlsSelectedAudioRendition?.language
  const defaultAudio = !task.selectedHlsAudioRenditionUrl && audioName
    ? t('media.hls.defaultAudioValue', { value: audioName }) : t('media.hls.defaultAudio')
  const pendingSelection = task.checkingSelection
  const retryExport = Boolean(request && status.canRetryLiveExport)
  const locked = task.configurationLocked
  const separateAudio = task.hlsSelectedAudioRendition?.url && task.hlsSelectedAudioRendition.url !== (variant?.url || task.selectedHlsVariantUrl)
  const liveAction = retryExport ? 'capture.hls.recordingRetry' : recording === 'recording' ? 'capture.hls.stopRecording'
    : recording === 'starting' ? 'capture.hls.startingRecording' : recording === 'stopping' ? 'capture.hls.exportingRecording'
    : separateAudio ? 'capture.hls.recordBoth' : 'capture.hls.startRecording'
  const liveLabel = retryExport ? t('capture.hls.exportPending') : recording === 'recording' ? t('capture.hls.recordingActive')
    : recording === 'idle' ? undefined : t(liveAction)
  return <HlsWorkspace>
    <div className="hls-content">
      {request && <>
        <hr className="hls-divider" />
        <div className="hls-overview">
          <section className="hls-basic" aria-labelledby={basicHeadingId}>
            <WorkspaceLabel as="h3" id={basicHeadingId}>{t('media.hls.basicInfo')}</WorkspaceLabel>
            <div className="hls-settings">
              <div className="hls-source">
                <div className="hls-source-info">
                  <h4 className="hls-source-title">{request.resource.pageTitle?.trim() || formatResourceTitle(request.resource)}</h4>
                  <div className="hls-meta">
                    {origin && <span>{origin}</span>}
                    {typeof isLive === 'boolean' && <span>{t(isLive ? 'capture.hls.live' : 'capture.hls.vod')}</span>}
                    {!isLive && task.durationSeconds > 0 && <span>{formatHlsDuration(task.durationSeconds)}</span>}
                    {request.plan.isMaster && <span>{t('capture.manifest.variantCount', { count: request.plan.variants.length })}</span>}
                    {task.hlsUsingFragmentRange && <span>{t('media.hls.rangeSummary', { start: task.hlsRangeStart, end: task.hlsRangeEnd })}</span>}
                  </div>
                </div>
                {(task.canSelectVariant || task.hlsAudioRenditionOptions.length > 0 || task.hlsSubtitleRenditionOptions.length > 0) &&
                  <div className="hls-track-fields">
                    {task.canSelectVariant && <HlsSelect label={t('capture.preview.quality')} auto={automaticQuality}
                      value={task.selectedHlsVariantUrl} options={task.hlsVariantOptions} disabled={locked} onChange={handlers.onSetSelectedHlsVariantUrl} />}
                    {task.hlsAudioRenditionOptions.length > 0 && <HlsSelect label={t('capture.preview.audio')} auto={defaultAudio}
                      value={task.selectedHlsAudioRenditionUrl} options={task.hlsAudioRenditionOptions} disabled={locked} onChange={handlers.onSetSelectedHlsAudioRenditionUrl} />}
                    {task.hlsSubtitleRenditionOptions.length > 0 && <HlsSelect label={t('capture.card.label.subtitle')} auto={t('media.hls.none')}
                      value={task.selectedHlsSubtitleRenditionUrl} options={task.hlsSubtitleRenditionOptions} disabled={locked} onChange={handlers.onSetSelectedHlsSubtitleRenditionUrl} />}
                  </div>}
              </div>
              <AdvancedOptions key={request.id} task={task} locked={locked} />
            </div>
          </section>
          <HlsTaskProgress status={status} isLive={Boolean(isLive)} liveLabel={liveLabel} busy={task.savingHls}
            onRetry={status.mode === 'local-plan' && status.failedFragments?.length && task.fragmentList.state === 'ready'
              ? undefined : handlers.onRetryFailed} onCopyFailed={onCopyFailed} />
        </div>
      </>}
      <HlsFragmentList key={JSON.stringify([request?.id, variant?.url, task.hlsSelectedAudioRendition?.url])}
        list={task.fragmentList} progress={task.fragmentProgress} failed={status.state === 'error'} live={Boolean(isLive)}
        onRetry={handlers.onRefreshFragmentList} canRetryFailedFragments={task.canRetryFailedFragments}
        onRetryFragment={handlers.onRetryFragment} onRetryAllFailed={handlers.onRetryAllFailed} />
    </div>
    <MediaActionBar className="hls-download-actions">
      {request && externalTools.length > 0 && isHttpResource(request.resource) && <CompactActionSelect
        label={t('capture.card.sendTo')} position="topRight"
        options={externalTools.map(tool => ({ value: tool.key, label: tool.label }))}
        onChoose={key => { void onExternalTool(key).catch(() => toast.error(t('capture.card.externalFailed'))) }} />}
      {task.hlsSelectedSubtitleRendition && <Button disabled={!isLocal} title={isLocal ? undefined : t('media.hls.localSubtitle')}
        onClick={handlers.onDownloadSelectedSubtitle}>{t('media.hls.saveSubtitle')}</Button>}
      {isLive && separateAudio && !locked && <>
        <Button disabled={loadingDestination} onClick={() => handlers.onStartLiveRecording('video')}>{t('capture.hls.recordVideoOnly')}</Button>
        <Button disabled={loadingDestination} onClick={() => handlers.onStartLiveRecording('audio')}>{t('capture.hls.recordAudioOnly')}</Button>
      </>}
      {retryExport && <Button onClick={handlers.onDiscardLiveRecording}>{t('capture.hls.discardRecording')}</Button>}
      {request && isLive ? <Button type={recording === 'recording' ? 'danger' : 'primary'} theme="solid"
        disabled={loadingDestination && recording === 'idle' && !retryExport}
        loading={recording === 'starting' || recording === 'stopping'}
        onClick={recording === 'recording' || retryExport ? handlers.onStopLiveRecording : () => handlers.onStartLiveRecording()}>{t(liveAction)}</Button>
        : <Button type="primary" theme="solid" disabled={!request || loadingDestination || pendingSelection || locked} loading={task.savingHls}
          onClick={handlers.onSaveHls}>{t(pendingSelection ? 'media.hls.checking' : isLocal ? 'media.tool.downloadSave' : 'media.tool.downloadImport')}</Button>}
    </MediaActionBar>
  </HlsWorkspace>
}
