import React from 'react'
import styled from 'styled-components'
import { CompactSelect } from '@/components/ui/compact-select'
import { useI18n } from '@/shared/i18n/react'
import { getNumberFormatter } from '@/shared/i18n'
import type { EmbeddedBrowserHlsManifest } from '../../../../../electron/service/embedded-browser/contracts/hls'
import { pickDefaultHlsVariant, selectHlsAudioRendition, type HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection'
import { inspectEmbeddedBrowserHlsSelection } from '../services/embedded-browser-resource.api'
import { formatBytes } from '../model/embedded-browser-resource-display'
import type { PreviewMetadata } from '../services/hls-preview-player'
import type { EmbeddedBrowserCapturedResource } from '../types'

const Details = styled.div`
  display: grid;
  gap: 8px;
  min-width: 0;
  margin-block: 8px;
  dl { display: grid; grid-template-columns: auto minmax(0,1fr); gap: 3px 12px; margin: 0; }
  dt { color: var(--app-text-secondary); }
  dd { margin: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  label { display: grid; grid-template-columns: minmax(52px, auto) minmax(0,1fr); align-items: center; gap: 10px; }
  video { display: block; width: 100%; aspect-ratio: 16/9; background-color: black; border-radius: var(--app-radius-medium); }
  video[hidden] { display: none; }
`

function durationText(seconds: number) {
  const total = Math.round(seconds)
  const hour = Math.floor(total / 3600)
  const min = Math.floor(total / 60) % 60
  const sec = String(total % 60).padStart(2, '0')
  return hour ? hour + ':' + String(min).padStart(2, '0') + ':' + sec : min + ':' + sec
}

export function HlsResourceDetails({ manifest, resource, active, selection, setSelection }: {
  manifest?: EmbeddedBrowserHlsManifest; resource: EmbeddedBrowserCapturedResource
  active: boolean; selection: HlsMediaSelection; setSelection: (selection: HlsMediaSelection) => void
}) {
  const { t, locale } = useI18n()
  const variant = manifest?.variants.find(item => item.url === selection.variantUrl) || pickDefaultHlsVariant(manifest?.variants || [])
  const audio = variant && manifest ? selectHlsAudioRendition(variant, manifest.renditions, selection.audioRenditionUrl) : undefined
  const audioGroup = variant?.audioGroupIds || [variant?.audioGroupId]
  const tracks = manifest?.renditions.filter(item => item.type === 'AUDIO' && item.groupId && audioGroup.includes(item.groupId) && item.url) || []
  const variantUrl = variant?.url
  const audioRenditionUrl = audio?.url
  const video = React.useRef<HTMLVideoElement>(null)
  const [metadata, setMetadata] = React.useState<PreviewMetadata>({})
  const [failed, setFailed] = React.useState(false)
  const [ready, setReady] = React.useState(false)
  const [mediaInfo, setMediaInfo] = React.useState<{ durationSeconds?: number; isLive?: boolean }>()
  const { tabId, id: resourceId } = resource
  // Opening a master reads the selected child playlist for duration. No segment is loaded until Preview.
  React.useEffect(() => {
    let current = true
    setMediaInfo(undefined)
    if (variantUrl && /^https?:\/\//i.test(resource.url)) {
      void inspectEmbeddedBrowserHlsSelection(tabId, { resourceId, variantUrl, audioRenditionUrl })
        .then(info => { if (current && !info.error) setMediaInfo(info) }).catch(() => {})
    }
    return () => { current = false }
  }, [resource.url, tabId, resourceId, variantUrl, audioRenditionUrl])

  React.useEffect(() => {
    setMetadata({})
    setFailed(false)
    setReady(false)
    // Wait for the root playlist first, so the default preview level matches the download selection.
    if (!active || !manifest || !video.current) return
    const element = video.current
    let disposed = false
    let close: (() => void) | undefined
    void import('../services/hls-preview-player').then(({ mountPreview }) => {
      if (disposed) return
      close = mountPreview({
        api: window.electronEmbeddedBrowser, tabId, resourceId, video: element, selection: { variantUrl, audioRenditionUrl },
        onError: () => { if (!disposed) setFailed(true) },
        onMetadata: next => { if (!disposed) setMetadata(previous => ({ ...previous, ...next })) },
      })
    }).catch(() => { if (!disposed) setFailed(true) })
    return () => { disposed = true; close?.() }
  }, [active, manifest, tabId, resourceId, variantUrl, audioRenditionUrl])

  const live = metadata.live ?? mediaInfo?.isLive ?? (manifest && !manifest.isMaster ? manifest.isLive : undefined)
  const duration = metadata.duration ?? mediaInfo?.durationSeconds ?? (manifest && !manifest.isMaster ? manifest.durationSeconds : undefined)
  const declared = variant?.averageBandwidth || variant?.bandwidth
  const bitrate = declared || metadata.sampledBitrate
  const resolution = metadata.resolution || variant?.resolution?.replace(/x/i, ' × ')
  const rateText = (bps: number) => getNumberFormatter(locale, { maximumFractionDigits: 2 }).format(bps / 1000) + ' kbps'
  const size = !live && duration && bitrate ? duration * bitrate / 8 : undefined
  return <Details>
    {manifest?.isMaster && variant && <label>
      {t('capture.preview.quality')}
      <CompactSelect aria-label={t('capture.preview.quality')} value={variantUrl} optionList={manifest.variants.map(item => ({
        value: item.url, label: [item.resolution, item.bandwidth ? rateText(item.bandwidth) : undefined].filter(Boolean).join(' · ') || item.uri,
      }))} onChange={url => setSelection({ variantUrl: String(url) })} />
    </label>}
    {tracks.length > 1 && <label>
      {t('capture.preview.audio')}
      <CompactSelect aria-label={t('capture.preview.audio')} value={audioRenditionUrl} optionList={tracks.map(track => ({
        value: track.url!, label: [track.name, track.language].filter(Boolean).join(' · ') || track.uri!,
      }))} onChange={url => setSelection({ variantUrl, audioRenditionUrl: String(url) })} />
    </label>}
    <dl>
      {resource.pageTitle && <><dt>{t('capture.preview.title')}</dt><dd>{resource.pageTitle}</dd></>}
      {resource.mimeType && <><dt>{t('capture.preview.mime')}</dt><dd>{resource.mimeType}</dd></>}
      {(live || Boolean(duration)) && <><dt>{t('capture.preview.duration')}</dt><dd>{live ? t('capture.preview.live') : durationText(duration!)}</dd></>}
      {resolution && <><dt>{t('capture.preview.resolution')}</dt><dd>{resolution}</dd></>}
      {Boolean(bitrate) && <><dt>{t(declared ? 'capture.preview.bitrateDeclared' : 'capture.preview.bitrateEstimated')}</dt><dd>{rateText(bitrate!)}</dd></>}
      {Boolean(size) && <><dt>{t(!declared && audio ? 'capture.preview.sizeMain' : 'capture.preview.sizeEstimated')}</dt><dd>{formatBytes(size, locale)}</dd></>}
    </dl>
    {!active && manifest && (!resolution || !bitrate) && <small>{t('capture.preview.probeHint')}</small>}
    {active && manifest && !failed && !ready && <small role="status">{t('capture.preview.loading')}</small>}
    {active && manifest && <video ref={video} controls playsInline preload="none" hidden={failed} onLoadedData={() => setReady(true)} onLoadedMetadata={event => {
      const media = event.currentTarget
      if (media.videoWidth && media.videoHeight) setMetadata(previous => ({ ...previous, resolution: media.videoWidth + ' × ' + media.videoHeight }))
    }} />}
    {active && failed && <span role="status">{t('capture.preview.unavailable')}</span>}
  </Details>
}
