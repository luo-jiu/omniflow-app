import React from 'react'
import { Button, Empty, Input, InputNumber, Popover } from '@douyinfe/semi-ui'
import { CompactSelect } from '@/components/ui/compact-select'
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu'
import { useI18n } from '@/shared/i18n/react'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback'
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import { describeEmbeddedBrowserHlsKeyVerificationResult } from '@/features/embedded-browser/resources/model/embedded-browser-hls-key-verifier'
import { formatResourceOrigin, formatResourceTitle } from '@/features/embedded-browser/resources/model/embedded-browser-resource-display'
import { formatHlsDuration } from '@/features/embedded-browser/resources/model/hls-duration'
import { isHttpResource } from '@/features/embedded-browser/resources/services/embedded-browser-resource-request'
import type { useHlsDownloadTask } from './hooks/useHlsDownloadTask'
import { HlsTaskProgress } from './HlsTaskProgress'
import { HlsWorkspace } from './ToolWorkspaceHls.styles'

type HlsTask = ReturnType<typeof useHlsDownloadTask>
type ExternalTool = EmbeddedBrowserExternalToolOption

function AdvancedOptions({ task, locked, onCopyPlan }: { task: HlsTask; locked: boolean; onCopyPlan: () => void }) {
  const { t, locale } = useI18n()
  const { hlsRequest: request, handlers } = task
  if (!request) return null
  const { plan } = request
  const maxFragment = Math.max(1, plan.fragmentCount)
  const result = task.hlsKeyVerificationResult
  const methods = [...new Set(plan.keys.map(key => key.method).filter(Boolean))].join(', ')
  return <details className="hls-section hls-advanced">
    <summary>{t('media.hls.advanced')}</summary>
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
      <div className="hls-stacked">
        <label className="hls-check"><input type="checkbox" disabled={locked} checked={task.hlsSegmentQueryEnabled}
          onChange={event => handlers.onSetHlsSegmentQueryEnabled(event.target.checked)} />{t('media.hls.replaceQuery')}</label>
        {task.hlsSegmentQueryEnabled && <Input disabled={locked} aria-label={t('media.hls.replaceQuery')} placeholder={t('media.hls.queryExample')}
          value={task.hlsSegmentQueryDraft} onChange={handlers.onSetHlsSegmentQueryDraft} />}
      </div>
      <div className="hls-stacked">
        <label className="hls-field"><span>{t('media.hls.key')}</span><Input disabled={locked} aria-label={t('media.hls.key')}
          placeholder={t('media.hls.keyFormat')} value={task.hlsManualKeyDraft} onChange={handlers.onSetHlsManualKeyDraft}
          validateStatus={task.hlsManualKeyInvalid ? 'error' : 'default'} /></label>
        {task.hlsManualKeyInvalid && <p className="hls-error">{t('capture.hls.invalidRecordingKey')}</p>}
        {task.normalizedHlsManualKey && <p className="hls-note">{t('media.hls.keyRecognized', { format: task.hlsManualKeyInputMode })}</p>}
        <div className="hls-actions">
          {task.hlsAes128KeyCount > 0 && <Button loading={task.verifyingHlsKey} onClick={handlers.onVerifyHlsKey}>{t('capture.manifest.verify')}</Button>}
          {task.hlsManualKeyDraft && <Button disabled={locked} onClick={() => handlers.onSetHlsManualKeyDraft('')}>{t('media.hls.clearKey')}</Button>}
        </div>
        {result && <p className={result.ok ? 'hls-note' : 'hls-error'} role="status">
          {describeEmbeddedBrowserHlsKeyVerificationResult(result, locale)}
          {(result.testedCandidateCount != null || result.testedSegmentCount != null) && t('capture.manifest.keyStats', {
            candidates: result.testedCandidateCount ?? 0, segments: result.testedSegmentCount ?? 0,
          })}
        </p>}
      </div>
      <details><summary>{t('media.hls.playlistInfo')}</summary>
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
        <Button style={{ marginTop: 8 }} onClick={onCopyPlan}>{t('capture.manifest.copyPlan')}</Button>
      </details>
    </div>
  </details>
}

function HlsSelect({ label, auto, value, options, disabled, onChange }: {
  label: string; auto: string; value: string; options: { label: string; value: string }[]; disabled: boolean
  onChange: (value: string) => void
}) {
  return <label className="hls-field"><span>{label}</span>
    <CompactSelect aria-label={label} disabled={disabled} value={value} placeholder={auto}
      optionList={[{ label: auto, value: '' }, ...options]} onChange={next => onChange(String(next || ''))} />
  </label>
}

export default function ToolWorkspaceHls({ task, destination, isLocal, externalTools, onExternalTool, onCopyPlan, onCopyFailed }: {
  task: HlsTask; destination: React.ReactNode; isLocal: boolean; externalTools: ExternalTool[]
  onExternalTool: (key: ExternalTool['key']) => Promise<void>; onCopyPlan: () => void; onCopyFailed: () => void
}) {
  const { t } = useI18n()
  const { toast } = useBrowserWindowFeedback()
  const { hlsRequest: request, hlsLiveRecordingState: recording, hlsTaskStatus: status, isLive, handlers } = task
  if (!request) return <Empty title={t('media.hls.empty')} description={t('media.hls.openHint')} />
  const { plan, resource } = request
  const title = resource.pageTitle?.trim() || formatResourceTitle(resource)
  const origin = formatResourceOrigin(resource)
  const variant = task.hlsSelectedVariant
  const automaticQuality = !task.selectedHlsVariantUrl && variant?.resolution
    ? t('media.hls.autoQualityValue', { value: variant.resolution }) : t('capture.hls.autoQuality')
  const audioName = task.hlsSelectedAudioRendition?.name || task.hlsSelectedAudioRendition?.language
  const defaultAudio = !task.selectedHlsAudioRenditionUrl && audioName
    ? t('media.hls.defaultAudioValue', { value: audioName }) : t('media.hls.defaultAudio')
  const pendingSelection = task.checkingSelection
  const retryExport = Boolean(status.canRetryLiveExport)
  const locked = recording !== 'idle' || retryExport || task.savingHls || status.state === 'running'
  const separateAudio = task.hlsSelectedAudioRendition?.url && task.hlsSelectedAudioRendition.url !== (variant?.url || task.selectedHlsVariantUrl)
  const liveAction = retryExport ? 'capture.hls.recordingRetry' : recording === 'recording' ? 'capture.hls.stopRecording'
    : recording === 'starting' ? 'capture.hls.startingRecording' : recording === 'stopping' ? 'capture.hls.exportingRecording'
    : separateAudio ? 'capture.hls.recordBoth' : 'capture.hls.startRecording'
  const liveLabel = retryExport ? t('capture.hls.exportPending') : recording === 'recording' ? t('capture.hls.recordingActive')
    : recording === 'idle' ? undefined : t(liveAction)
  const menuItems: ContextMenuItem[] = externalTools.map(tool => ({ key: tool.key, label: tool.label,
    onClick: () => { void onExternalTool(tool.key).catch(() => toast.error(t('capture.card.externalFailed'))) },
  }))
  return <HlsWorkspace>
    <section className="hls-section">
      <h3 className="hls-source-title">{title}</h3>
      <div className="hls-meta">
        {origin && <span>{origin}</span>}
        {typeof isLive === 'boolean' && <span>{t(isLive ? 'capture.hls.live' : 'capture.hls.vod')}</span>}
        {!isLive && task.durationSeconds > 0 && <span>{formatHlsDuration(task.durationSeconds)}</span>}
        {plan.isMaster ? <span>{t('capture.manifest.variantCount', { count: plan.variants.length })}</span>
          : <span>{t('media.hls.segments', { count: plan.fragmentCount })}</span>}
        {task.hlsUsingFragmentRange && <span>{t('media.hls.rangeSummary', { start: task.hlsRangeStart, end: task.hlsRangeEnd })}</span>}
      </div>
      {(task.canSelectVariant || task.hlsAudioRenditionOptions.length > 0 || task.hlsSubtitleRenditionOptions.length > 0) && <div className="hls-fields">
        {task.canSelectVariant && <HlsSelect label={t('capture.preview.quality')} auto={automaticQuality}
          value={task.selectedHlsVariantUrl} options={task.hlsVariantOptions} disabled={locked} onChange={handlers.onSetSelectedHlsVariantUrl} />}
        {task.hlsAudioRenditionOptions.length > 0 && <HlsSelect label={t('capture.preview.audio')} auto={defaultAudio}
          value={task.selectedHlsAudioRenditionUrl} options={task.hlsAudioRenditionOptions} disabled={locked} onChange={handlers.onSetSelectedHlsAudioRenditionUrl} />}
        {task.hlsSubtitleRenditionOptions.length > 0 && <div className="hls-stacked">
          <HlsSelect label={t('capture.card.label.subtitle')} auto={t('media.hls.none')} value={task.selectedHlsSubtitleRenditionUrl}
            options={task.hlsSubtitleRenditionOptions} disabled={locked} onChange={handlers.onSetSelectedHlsSubtitleRenditionUrl} />
          {task.hlsSelectedSubtitleRendition && <div className="hls-actions"><Button disabled={!isLocal} title={isLocal ? undefined : t('media.hls.localSubtitle')}
            onClick={handlers.onDownloadSelectedSubtitle}>{t('media.hls.saveSubtitle')}</Button></div>}
        </div>}
      </div>}
    </section>
    <section className="hls-section hls-destination">
      <fieldset className="hls-target" disabled={locked}>{destination}</fieldset>
      <div className="hls-actions">
        {isLive ? <Button type={recording === 'recording' ? 'danger' : 'primary'} theme="solid"
          loading={recording === 'starting' || recording === 'stopping'}
          onClick={recording === 'recording' || retryExport ? handlers.onStopLiveRecording : () => handlers.onStartLiveRecording()}>{t(liveAction)}</Button>
          : <Button type="primary" theme="solid" disabled={pendingSelection || locked} loading={task.savingHls}
            onClick={handlers.onSaveHls}>{t(pendingSelection ? 'media.hls.checking' : isLocal ? 'media.tool.downloadSave' : 'media.tool.downloadImport')}</Button>}
        {isLive && separateAudio && !locked && <>
          <Button onClick={() => handlers.onStartLiveRecording('video')}>{t('capture.hls.recordVideoOnly')}</Button>
          <Button onClick={() => handlers.onStartLiveRecording('audio')}>{t('capture.hls.recordAudioOnly')}</Button>
        </>}
        {retryExport && <Button onClick={handlers.onDiscardLiveRecording}>{t('capture.hls.discardRecording')}</Button>}
        {menuItems.length > 0 && isHttpResource(resource) && <Popover trigger="click" position="bottomLeft"
          content={<ContextMenu items={menuItems} className="directory-context-menu" />}>
          <Button>{t('capture.card.sendTo')}</Button>
        </Popover>}
      </div>
    </section>
    <HlsTaskProgress status={status} isLive={Boolean(isLive)} liveLabel={liveLabel} busy={task.savingHls}
      onRetry={handlers.onRetryFailed} onCopyFailed={onCopyFailed} />
    <AdvancedOptions key={request.id} task={task} locked={locked} onCopyPlan={onCopyPlan} />
  </HlsWorkspace>
}
