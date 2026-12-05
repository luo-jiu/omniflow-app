import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/shared/i18n/react'
import { HlsTaskProgress } from './HlsTaskProgress'
import type { HlsTaskStatus } from './hooks/useHlsDownloadTask'

vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }))
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button' }))

const idle: HlsTaskStatus = { state: 'idle', completedFragments: 0, totalFragments: 0, logs: [] }
let view: ReactTestRenderer
afterEach(() => act(() => view?.unmount()))

function renderStatus(status: Partial<HlsTaskStatus>, locale: 'zh-CN' | 'en-US' = 'en-US') {
  const retry = vi.fn()
  const copy = vi.fn()
  const element = <I18nProvider locale={locale}>
    <HlsTaskProgress status={{ ...idle, ...status }} busy={false} isLive={false} onRetry={retry} onCopyFailed={copy} />
  </I18nProvider>
  act(() => { view = create(element) })
  return { retry, copy }
}

it('shows the task only while there is one and leaves unknown fragment totals unquantified', () => {
  renderStatus(idle)
  expect(view.root.findAllByType('section')).toHaveLength(0)
  act(() => view.unmount())

  renderStatus({ state: 'running', stage: 'preparing' })
  const section = view.root.findByType('section')
  const title = section.findByType('h3')
  expect(title.children).toEqual(['Task progress'])
  expect(section.props['aria-labelledby']).toBe(title.props.id)
  expect(view.root.findByProps({ className: 'hls-title-row' }).findByProps({ role: 'status' }).children).toEqual(['Preparing'])
  expect(view.root.findByProps({ className: 'hls-task-body' }).findAllByType('h3')).toHaveLength(0)
  expect(view.root.findAllByType('progress')).toHaveLength(0)
  expect(view.root.findAllByProps({ className: 'hls-fragment-progress' })).toHaveLength(0)
})

it.each([
  { state: 'running', stage: 'downloading-fragments', done: 17, title: '下载中' },
  { state: 'success', stage: 'completed', done: 64, title: '已保存' },
] as const)('keeps one determinate segment bar at $done/64 while $state', ({ state, stage, done, title }) => {
  renderStatus({ state, stage, completedFragments: done, totalFragments: 64 }, 'zh-CN')
  const row = view.root.findByProps({ className: 'hls-fragment-progress' })
  const count = done + ' / 64 个分片'
  expect(row.findByType('span').children).toEqual([count])
  expect(row.findByType('progress').props).toMatchObject({
    value: done, max: 64, 'aria-label': '分片下载', 'aria-valuetext': count,
  })
  expect(view.root.findAllByType('progress')).toHaveLength(1)
  expect(view.root.findByProps({ role: 'status' }).children).toEqual([title])
})

it('keeps partial progress, failed IDs, retry and execution details after a failure', () => {
  const { retry, copy } = renderStatus({
    state: 'error', stage: 'error', completedFragments: 63, totalFragments: 64, failedFragments: [4], mode: 'local-plan',
    error: 'HTTP 503', logs: [{ id: 'request', createdAt: 0, level: 'error', text: 'segment 4' }],
  })
  expect(view.root.findByType('progress').props).toMatchObject({
    value: 63, max: 64, 'aria-label': 'Segment download', 'aria-valuetext': '63 / 64 segments',
  })
  expect(view.root.findByType('summary').children).toContain('Execution details')
  expect(view.root.findByType('details').findByType('li').children).toContain('segment 4')
  const [retryButton, copyButton] = view.root.findAllByType('button')
  act(() => {
    retryButton.props.onClick()
    copyButton.props.onClick()
  })
  expect(retry).toHaveBeenCalledOnce()
  expect(copy).toHaveBeenCalledOnce()
})

it('reports FFmpeg time independently of the completed fragment count', () => {
  renderStatus({
    state: 'running', stage: 'ffmpeg', completedFragments: 64, totalFragments: 64,
    processedSeconds: 15, durationSeconds: 60, ffmpegSpeedText: '1.4x',
  })
  const fragmentBar = view.root.findByProps({ className: 'hls-fragment-progress' }).findByType('progress')
  const stageBar = view.root.findByProps({ className: 'hls-stage-progress' }).findByType('progress')
  expect(fragmentBar.props).toMatchObject({ value: 64, max: 64, 'aria-label': 'Segment download' })
  expect(stageBar.props).toMatchObject({ value: 15, max: 60, 'aria-label': 'Merging' })
  const meta = view.root.findByProps({ className: 'hls-meta' }).findAllByType('span').map(span => span.children.join(''))
  expect(meta).toEqual(['15 seconds processed', '1.4x'])
})
