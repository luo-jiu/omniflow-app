import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { getTranslator } from '@/shared/i18n'
import { I18nProvider } from '@/shared/i18n/react'
import { HlsExecutionDetails } from './HlsExecutionDetails'
import { describeHlsPlaylistProgress } from './hls-playlist-presentation'
import type { HlsTaskStatus } from './hooks/useHlsDownloadTask'

vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }))
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button' }))

const idle: HlsTaskStatus = { state: 'idle', completedFragments: 0, totalFragments: 0, logs: [] }
let view: ReactTestRenderer | undefined
afterEach(() => { act(() => view?.unmount()); view = undefined })

function renderStatus(status: Partial<HlsTaskStatus>) {
  const copy = vi.fn()
  act(() => { view = create(<I18nProvider locale="en-US">
    <HlsExecutionDetails status={{ ...idle, ...status }} onCopyFailed={copy} />
  </I18nProvider>) })
  return { root: view!.root, copy }
}

const row = (status: Partial<HlsTaskStatus>, overrides: Partial<Parameters<typeof describeHlsPlaylistProgress>[0]> = {}) =>
  describeHlsPlaylistProgress({
    hlsTaskStatus: { ...idle, ...status }, hlsLiveRecordingState: 'idle', checkingSelection: false, savingHls: false, ...overrides,
  }, getTranslator('en-US'))

it('distinguishes idle rows, running tasks with no known total, recording and final delivery', () => {
  expect(row(idle)).toEqual({ label: 'Not started', value: 0, max: 1 })
  expect(row({ state: 'running', stage: 'preparing' })).toMatchObject({ label: 'Preparing', value: undefined })
  expect(row({ state: 'running' }, { hlsLiveRecordingState: 'recording' })).toEqual({ label: 'Recording live stream', max: 1 })
  expect(row({ state: 'success' }, { savingHls: true }).label).toBe(getTranslator('en-US')('media.hls.saving'))
  expect(row({ state: 'success' })).toMatchObject({ label: 'Saved', value: 1, max: 1 })
  renderStatus(idle)
  expect(view?.toJSON()).toBeNull()
})

it('projects counts and incomplete failures in the row and switches units for FFmpeg', () => {
  expect(row({ state: 'running', stage: 'downloading-fragments', completedFragments: 17, totalFragments: 64 })).toEqual({
    label: 'Downloading', count: '17 / 64 segments', value: 17, max: 64,
  })
  expect(row({ state: 'error', completedFragments: 63, totalFragments: 64 })).toEqual({
    label: 'Failed', count: '63 / 64 segments', value: 63, max: 64,
  })
  const merging = { state: 'running', stage: 'ffmpeg', completedFragments: 64, totalFragments: 64 } as const
  expect(row({ ...merging, processedSeconds: 15, durationSeconds: 60 })).toEqual({
    label: 'Merging', count: '64 / 64 segments', value: 15, max: 60,
  })
  expect(row(merging).value).toBeUndefined()
})

it('keeps failure diagnostics, copying and execution details without repeating a progress bar', () => {
  const { root, copy } = renderStatus({
    state: 'error', stage: 'error', completedFragments: 63, totalFragments: 64, failedFragments: [4], mode: 'local-plan',
    error: 'HTTP 503', logs: [{ id: 'request', createdAt: 0, level: 'error', text: 'segment 4' }],
  })
  expect(root.findAllByType('progress')).toHaveLength(0)
  expect(root.findByProps({ role: 'status' }).children).toEqual(['HTTP 503'])
  expect(root.findByType('summary').children).toContain('Execution details')
  expect(root.findByType('details').findByType('li').children).toContain('segment 4')
  act(() => root.findByType('button').props.onClick())
  expect(copy).toHaveBeenCalledOnce()
})

it('preserves processing and speed telemetry under execution details', () => {
  const { root } = renderStatus({ state: 'running', stage: 'ffmpeg', completedFragments: 64, totalFragments: 64,
    processedSeconds: 15, durationSeconds: 60, ffmpegSpeedText: '1.4x' })
  const meta = root.findByProps({ className: 'hls-meta' }).findAllByType('span').map(span => span.children.join(''))
  expect(meta).toEqual(['15 seconds processed', '1.4x'])
})
