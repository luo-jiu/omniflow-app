import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent, type UIEvent } from 'react'
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control'
import OutlineIcon from '@/components/ui/outline-icon'
import { hlsFragmentStateLabel } from '@/features/embedded-browser/resources/model/hls-fragment-state'
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon'
import { getNumberFormatter } from '@/shared/i18n'
import { useI18n } from '@/shared/i18n/react'
import { resolvePreviewFileType } from '@/utils/preview-file-type'
import { WorkspaceLabel } from './styles'
import { FragmentFiller, FragmentTablePanel } from './HlsFragmentList.styles'

const OVERSCAN_ROWS = 4
export type TrackProgress = { firstIndex: number; states: string }

export interface FragmentListTrack {
  kind: 'audio' | 'primary'
  sourceId: string
  fragments: Array<{
    index: number
    name: string
    sequence?: number
    duration?: number
    initialization?: boolean
    byteRange?: string
  }>
}

interface HeadingProps {
  id: string
  live?: boolean
  tracks: FragmentListTrack[]
  activeTrack?: FragmentListTrack
  primaryLabel: string
  onChoose: (kind: FragmentListTrack['kind']) => void
}

export function FragmentHeading({ id, live, tracks, activeTrack, primaryLabel, onChoose }: HeadingProps) {
  const { t } = useI18n()
  return <div className="fragment-heading">
    <WorkspaceLabel as="h3" id={id}>{t('media.hls.fragmentList')}</WorkspaceLabel>
    {live && <span className="snapshot-label">{t('media.hls.playlistSnapshot')}</span>}
    {tracks.length > 1 && <SegmentedControl role="group" aria-label={t('media.hls.segmentTrack')}>
      {tracks.map(track => <TextSegmentButton key={track.kind} aria-pressed={track.kind === activeTrack?.kind}
        onClick={() => onChoose(track.kind)}>
        {track.kind === 'primary' ? primaryLabel : t('capture.preview.audio')}
      </TextSegmentButton>)}
    </SegmentedControl>}
  </div>
}

interface TableProps {
  headingId: string
  track?: FragmentListTrack
  listState: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error'
  withTaskColumns?: boolean
  failed?: boolean
  progress?: TrackProgress
  canRetry?: boolean
  onRetryAllFailed?: () => void
  onRetryFragment?: (kind: FragmentListTrack['kind'], index: number) => void
}

export function FragmentTable({ headingId, track, progress, failed = false, canRetry, withTaskColumns, listState, onRetryAllFailed, onRetryFragment }: TableProps) {
  const { t } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<number | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [geometry, setGeometry] = useState({ bodyHeight: 280, rowHeight: 28 })
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const measure = () => {
      const rowHeight = Number.parseFloat(getComputedStyle(panel).getPropertyValue('--striped-list-row-height'))
      const bodyHeight = panel.clientHeight - (panel.querySelector('thead')?.offsetHeight ?? 0)
      if (!rowHeight || bodyHeight <= 0) return
      setGeometry(previous => previous.rowHeight === rowHeight && previous.bodyHeight === bodyHeight
        ? previous : { rowHeight, bodyHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  const rows = track?.fragments ?? []
  const fileNameHeading = listState === 'ready' || listState === 'idle'
    ? t('media.capture.selectionList.name', { count: rows.length }) : t('capture.toolkit.fileName')
  const { rowHeight, bodyHeight } = geometry
  const offset = Math.min(scrollTop, Math.max(0, rows.length * rowHeight - bodyHeight))
  // Start on an even offset so the table's alternating row colors continue through each window.
  const start = Math.max(0, 2 * Math.floor((Math.floor(offset / rowHeight) - OVERSCAN_ROWS) / 2))
  const end = Math.min(rows.length, Math.ceil((offset + bodyHeight) / rowHeight) + OVERSCAN_ROWS)
  const retryAllLabel = t('media.hls.retryAllFragments')

  useLayoutEffect(() => {
    const index = pendingFocus.current
    if (index === null) return
    panelRef.current?.querySelector<HTMLButtonElement>(`button[data-retry-index="${index}"]`)?.focus({ preventScroll: true })
    pendingFocus.current = null
  }, [start, end])

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const panel = event.currentTarget
    const focused = panel.ownerDocument?.activeElement
    if (focused?.matches('.fragment-retry-one') && panel.contains(focused)) {
      const row = Number(focused.closest('tr')?.getAttribute('aria-rowindex')) - 2
      const visibleStart = Math.floor(panel.scrollTop / rowHeight)
      const visibleEnd = Math.ceil((panel.scrollTop + bodyHeight) / rowHeight)
      if (row < visibleStart - OVERSCAN_ROWS || row >= visibleEnd + OVERSCAN_ROWS) {
        panel.focus({ preventScroll: true })
      }
    }
    setScrollTop(panel.scrollTop)
  }

  function handleRetryTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || !canRetry || !onRetryFragment || !progress) return
    const target = event.target as HTMLElement
    const rowIndex = target.dataset.retryIndex
    const fromHeader = target.classList.contains('fragment-retry-all')
    if (rowIndex === undefined && !fromHeader) return
    const direction = event.shiftKey ? -1 : 1
    const current = rowIndex === undefined ? -1 : Number(rowIndex) - progress.firstIndex
    const next = direction > 0 ? progress.states.indexOf('3', current + 1)
      : current > 0 ? progress.states.lastIndexOf('3', current - 1) : -1
    if (next < 0) return
    const index = progress.firstIndex + next
    const position = rows.findIndex(row => row.index === index)
    if (position < 0 || (position >= start && position < end)) return
    event.preventDefault()
    pendingFocus.current = index
    const panel = event.currentTarget
    panel.scrollTop = position * rowHeight
    setScrollTop(panel.scrollTop)
  }

  return <FragmentTablePanel ref={panelRef} onKeyDown={handleRetryTab} onScroll={handleScroll}
    className="hls-fragment-scroll" tabIndex={0} role="region" aria-labelledby={headingId}>
    <table aria-labelledby={headingId} aria-rowcount={rows.length + 1} aria-busy={listState === 'loading' || undefined}>
      <thead><tr aria-rowindex={1}>
        <th scope="col" className="fragment-number">{t('media.hls.fragmentNumber')}</th>
        <th scope="col">{fileNameHeading}</th>
        <th scope="col" className="fragment-duration">{t('capture.preview.duration')}</th>
        {withTaskColumns && <>
          <th scope="col" className="fragment-state">{t('media.hls.fragmentStatus')}</th>
          <th scope="col" className="fragment-action">
            <button type="button" className="fragment-retry-all" disabled={!canRetry || !onRetryAllFailed}
              aria-label={retryAllLabel} title={retryAllLabel} onClick={onRetryAllFailed}>
              <OutlineIcon name="refresh" inheritColor /><span className="retry-label">{t('media.hls.retryAll')}</span>
            </button>
          </th>
        </>}
      </tr></thead>
      {start > 0 && <tbody aria-hidden="true"><tr style={{ height: start * rowHeight }}><td /></tr></tbody>}
      <tbody>{track && rows.slice(start, end).map((fragment, visibleIndex) => {
        const code = progress?.states[fragment.index - progress.firstIndex]
        return <FragmentRow key={fragment.index} fragment={fragment} trackKind={track.kind} rowIndex={start + visibleIndex + 2}
          withTaskColumns={withTaskColumns} code={code} failed={failed} onRetryFragment={canRetry && code === '3' ? onRetryFragment : undefined} />
      })}</tbody>
      {end < rows.length && <tbody aria-hidden="true">
        <tr style={{ height: (rows.length - end) * rowHeight }}><td /></tr>
      </tbody>}
    </table>
    <FragmentFiller aria-hidden="true" data-first-row={rows.length % 2 === 0 ? 'plain' : 'stripe'} />
  </FragmentTablePanel>
}

interface RowProps extends Pick<TableProps, 'withTaskColumns' | 'failed' | 'onRetryFragment'> {
  fragment: FragmentListTrack['fragments'][number]
  rowIndex: number
  trackKind: FragmentListTrack['kind']
  code?: string
}

const FragmentRow = memo(function FragmentRow({ fragment, rowIndex, trackKind, withTaskColumns, code, failed = false, onRetryFragment }: RowProps) {
  const { t, locale } = useI18n()
  const number = getNumberFormatter(locale)
  const seconds = getNumberFormatter(locale, { style: 'unit', unit: 'second', unitDisplay: 'narrow', maximumFractionDigits: 3 })
  const state = hlsFragmentStateLabel(code, failed)
  const duration = fragment.duration !== undefined && fragment.duration > 0 ? seconds.format(fragment.duration) : '—'
  let name = fragment.name || '—'
  if (fragment.byteRange) name = t('media.mpd.fragmentRange', { name, range: fragment.byteRange })
  if (fragment.initialization) name = t('media.mpd.initializationFile', { name })
  const shortNumber = fragment.index + 1
  const retryLabel = t('media.hls.retryFragment', { number: shortNumber })
  const audio = trackKind === 'audio' || resolvePreviewFileType(undefined, fragment.name.split('.').pop()) === 'audio'
  return <tr aria-rowindex={rowIndex}>
    <th scope="row" title={fragment.sequence === undefined ? undefined : t('media.hls.mediaSequence', { number: fragment.sequence })}>{number.format(shortNumber)}</th>
    <td><div className="fragment-filename">
      <span aria-hidden="true">{getFileNodeIcon(undefined, fragment.name, { previewKind: audio ? 'audio' : 'video' })}</span>
      <span><span className="fragment-filename-text" title={name}>{name}</span>
        <span className="fragment-compact-duration">{duration}</span></span>
    </div></td>
    <td className="fragment-duration">{duration}</td>
    {withTaskColumns && <>
      <td className="fragment-state" data-state={code} title={state ? t(state) : undefined}>{state ? t(state) : '—'}</td>
      <td className="fragment-action">{onRetryFragment &&
        <button type="button" className="fragment-icon-button fragment-retry-one" data-retry-index={fragment.index} aria-label={retryLabel} title={retryLabel}
          onClick={() => onRetryFragment(trackKind, fragment.index)}><OutlineIcon name="refresh" inheritColor /></button>}
      </td>
    </>}
  </tr>
})
