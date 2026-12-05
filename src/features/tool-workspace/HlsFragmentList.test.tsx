import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/shared/i18n/react'
import { HlsFragmentList } from './HlsFragmentList'
import type { HlsFragmentList as FragmentList } from './hooks/useHlsDownloadTask'

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

const makeRows = (count: number, file = 'video.ts') => Array.from({ length: count }, (_, index) => ({
  index, sequence: 590 + index, duration: 9.751, name: 'url_' + (590 + index) + '/' + file,
}))

const viewport = () => view.root.find(node => node.type === 'div' && node.props.role === 'region')
const dataRows = () => view.root.findAll(node => node.type === 'tr' && node.props['aria-rowindex'] > 1)
const scrollTo = (top: number) => act(() => viewport().props.onScroll({ currentTarget: { scrollTop: top } }))
const rowAt = (index: number) => dataRows().find(node => node.props['aria-rowindex'] === index + 2)!
const stateAt = (index: number) => rowAt(index).findByProps({ className: 'fragment-state' }).children[0]
const nameHeading = () => view.root.findByType('thead').findAllByType('th')[1].children.join('')

it('scrolls directly through 2,000 segments, keeps exact task offsets, and resets on track changes', () => {
  const list: FragmentList = { state: 'ready', tracks: [
    { kind: 'primary', sourceId: 'primary-src', fragments: makeRows(2000) },
    { kind: 'audio', sourceId: 'audio-src', fragments: makeRows(3, 'audio.aac') },
  ] }
  const component = (failed: boolean, audio?: { firstIndex: number; states: string }) => <I18nProvider locale="en-US"><HlsFragmentList list={list}
    progress={{ firstIndex: 800, states: '24130', audio }} failed={failed} live={false} onRetry={vi.fn()} /></I18nProvider>
  act(() => { view = create(component(false)) })
  expect(view.root.findByType('table').props['aria-rowcount']).toBe(2001)
  expect(nameHeading()).toBe('File name (2000)')
  expect(dataRows().length).toBeLessThan(30)
  expect(view.root.findAllByType('button').some(node => /page/i.test(node.props['aria-label'] || ''))).toBe(false)
  expect(rowAt(0).findByType('th').props.title).toBe('Media sequence 590')
  expect(rowAt(0).findByProps({ className: 'fragment-filename-text' }).children).toEqual(['url_590/video.ts'])
  expect(rowAt(0).findByType('img').props.alt).toBe('video')
  expect(rowAt(0).findByProps({ className: 'fragment-duration' }).children).toEqual(['9.751s'])
  expect(stateAt(0)).toBe('—')

  scrollTo(802 * 28)
  expect(rowAt(0)).toBeUndefined()
  expect(dataRows().length).toBeLessThan(30)
  expect([800, 801, 802, 803, 804].map(stateAt)).toEqual(['Downloaded', 'Retrying', 'Downloading', 'Failed', 'Waiting'])
  act(() => view.update(component(true)))
  expect([800, 801, 802, 803, 804].map(stateAt)).toEqual(['Downloaded', 'Not downloaded', 'Not downloaded', 'Failed', 'Not downloaded'])
  scrollTo(2000 * 28)
  expect(nameHeading()).toBe('File name (2000)')
  expect(rowAt(1999).findByType('th').props.title).toBe('Media sequence 2,589')
  expect(dataRows().length).toBeLessThan(30)

  act(() => view.root.findAllByType('button').find(node => node.children.includes('Audio track'))!.props.onClick())
  expect(dataRows()).toHaveLength(3)
  expect(nameHeading()).toBe('File name (3)')
  expect(rowAt(0).findByProps({ className: 'fragment-filename-text' }).children).toEqual(['url_590/audio.aac'])
  expect(rowAt(0).findByType('img').props.alt).toBe('audio')
  act(() => view.update(component(false, { firstIndex: 1, states: '21' })))
  expect([0, 1, 2].map(stateAt)).toEqual(['—', 'Downloaded', 'Downloading'])
  act(() => view.root.findAllByType('button').find(node => node.children.includes('Main track'))!.props.onClick())
  expect(rowAt(0)).toBeDefined()
  expect(rowAt(1999)).toBeUndefined()
})

it('reaches offscreen failures by keyboard and keeps individual and all-track retry actions distinct', () => {
  const retryList = vi.fn()
  const retryOne = vi.fn()
  const retryAll = vi.fn()
  const list: FragmentList = { state: 'ready', tracks: [
    { kind: 'primary', sourceId: 'video', fragments: makeRows(2000) },
    { kind: 'audio', sourceId: 'audio', fragments: makeRows(3, 'chunk.m4s') },
  ] }
  const component = (eligible: boolean, failed = true) => <I18nProvider locale="en-US"><HlsFragmentList
    list={list} live={false} failed={failed}
    progress={{ firstIndex: 16, states: '023' + '2'.repeat(1980) + '3', audio: { firstIndex: 1, states: '32' } }}
    onRetry={retryList} canRetryFailedFragments={eligible} onRetryFragment={retryOne} onRetryAllFailed={retryAll} />
  </I18nProvider>
  const all = () => view.root.findByType('thead').findByType('button')
  const actions = () => dataRows().flatMap(row => row.findAllByType('button'))
  const tab = (index?: number, shiftKey = false) => {
    const preventDefault = vi.fn()
    const target = { dataset: { retryIndex: index }, classList: { contains: () => index === undefined } }
    act(() => viewport().props.onKeyDown({ key: 'Tab', target, currentTarget: { scrollTop: 0 }, shiftKey, preventDefault }))
    expect(preventDefault).toHaveBeenCalledOnce()
  }
  act(() => { view = create(component(true)) })
  expect(all().props['aria-label']).toBe('Retry all failed segments')
  expect(all().props.disabled).toBe(false)
  expect(actions()).toHaveLength(0)
  act(() => all().props.onClick())
  expect(retryAll).toHaveBeenCalledTimes(1)
  expect(retryOne).not.toHaveBeenCalled()
  tab()
  expect(actions().map(node => node.props['aria-label'])).toEqual(['Retry segment 19'])
  act(() => actions()[0].props.onClick())
  expect(retryOne).toHaveBeenLastCalledWith('primary', 18)
  tab(18)
  expect(actions().map(node => node.props['aria-label'])).toEqual(['Retry segment 2,000'])
  act(() => actions()[0].props.onClick())
  expect(retryOne).toHaveBeenLastCalledWith('primary', 1999)
  tab(1999, true)
  expect(actions().map(node => node.props['aria-label'])).toEqual(['Retry segment 19'])
  act(() => view.root.findAllByType('button').find(node => node.children.includes('Audio track'))!.props.onClick())
  expect(actions().map(node => node.props['aria-label'])).toEqual(['Retry segment 2'])
  act(() => actions()[0].props.onClick())
  expect(retryOne).toHaveBeenLastCalledWith('audio', 1)
  expect(retryAll).toHaveBeenCalledTimes(1)
  expect(retryList).not.toHaveBeenCalled()
  for (const state of [component(false), component(true, false)]) {
    act(() => view.update(state))
    expect(actions()).toHaveLength(0)
    expect(all().props.disabled).toBe(true)
  }
})

it('uses the resized viewport and compact row height for spacers and returns focus to the table when a row leaves it', () => {
  const disconnect = vi.fn()
  let resize!: () => void
  let rowHeight = 28
  const activeElement = { matches: () => true, closest: () => ({ getAttribute: () => '3' }) }
  const panel = {
    scrollTop: 0, clientHeight: 308, querySelector: () => ({ offsetHeight: 28 }),
    ownerDocument: { activeElement }, contains: () => true, focus: vi.fn(),
  }
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => String(rowHeight) + 'px' }))
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect = disconnect
  })
  const list: FragmentList = { state: 'ready', tracks: [{ kind: 'primary', sourceId: 'v', fragments: makeRows(2000) }] }
  act(() => {
    view = create(<I18nProvider locale="en-US"><HlsFragmentList list={list} failed={false} live={false} onRetry={vi.fn()} /></I18nProvider>,
      { createNodeMock: element => (element.props as { role?: string }).role === 'region' ? panel : null })
  })
  rowHeight = 36
  panel.clientHeight = 100
  act(() => resize())
  panel.scrollTop = 1000 * rowHeight
  act(() => viewport().props.onScroll({ currentTarget: panel }))
  expect(panel.focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(rowAt(1000)).toBeDefined()
  expect(dataRows().length).toBeLessThan(14)
  const spacers = view.root.findAllByType('tbody').filter(node => node.props['aria-hidden'] === 'true')
  for (const spacer of spacers) {
    // A spacer spanning all desktop columns creates a phantom column when Duration is hidden.
    expect(spacer.findByType('td').props.colSpan ?? 1).toBe(1)
  }
  const spacerHeight = spacers.reduce((height, node) => height + node.findByType('tr').props.style.height, 0)
  expect(spacerHeight + dataRows().length * rowHeight).toBe(2000 * rowHeight)
  act(() => view.unmount())
  expect(disconnect).toHaveBeenCalledOnce()
})

it('keeps column headers and empty stripes while a source is absent, loading, failed, unavailable or empty', () => {
  const reload = vi.fn()
  const retryFailed = vi.fn()
  const track: FragmentList['tracks'][number] = { kind: 'primary', sourceId: 'video', fragments: makeRows(2) }
  const component = (state: FragmentList['state'], tracks: FragmentList['tracks'] = []) => (
    <I18nProvider locale="zh-CN"><HlsFragmentList list={{ state, tracks }} live={false}
      failed canRetryFailedFragments progress={{ firstIndex: 0, states: '33' }}
      onRetry={reload} onRetryAllFailed={retryFailed} onRetryFragment={vi.fn()} /></I18nProvider>
  )
  const checkEmptyTable = () => {
    expect(view.root.findByType('thead').findAllByType('th')).toHaveLength(5)
    expect(view.root.findByType('table').props['aria-rowcount']).toBe(1)
    expect(dataRows()).toHaveLength(0)
    expect(view.root.find(node => node.type === 'div' && node.props['data-first-row'] === 'plain').props['aria-hidden']).toBe('true')
    expect(view.root.findByType('thead').findByType('button').props.disabled).toBe(true)
    expect(view.root.findByType('tbody').findAllByType('button')).toHaveLength(0)
  }

  act(() => { view = create(component('idle')) })
  checkEmptyTable()
  expect(nameHeading()).toBe('文件名（0）')
  expect(view.root.findAllByType('p')).toHaveLength(0)
  for (const state of ['loading', 'error', 'unavailable'] as const) {
    act(() => view.update(component(state)))
    checkEmptyTable()
    expect(nameHeading()).toBe('文件名')
    if (state === 'loading') {
      expect(view.root.findByType('table').props['aria-busy']).toBe(true)
      expect(view.root.findByProps({ role: 'status' }).children).toEqual(['正在读取清单…'])
    } else if (state === 'error') {
      expect(view.root.findByProps({ role: 'alert' }).children).toEqual(['分片清单读取失败。'])
      act(() => view.root.findAllByType('button').find(button => button.children.includes('重试'))!.props.onClick())
      expect(reload).toHaveBeenCalledOnce()
      expect(retryFailed).not.toHaveBeenCalled()
    } else {
      expect(view.root.findByType('p').children).toEqual(['无法查看此清单的分片。'])
    }
  }

  act(() => view.update(component('ready', [track])))
  expect(dataRows()).toHaveLength(2)
  expect(nameHeading()).toBe('文件名（2）')
  expect(view.root.findByType('table').props['aria-busy']).toBeUndefined()
  expect(view.root.findByType('thead').findByType('button').props.disabled).toBe(false)
  act(() => view.update(component('loading', [track])))
  checkEmptyTable()
  act(() => view.update(component('ready', [{ ...track, fragments: [] }])))
  checkEmptyTable()
  expect(nameHeading()).toBe('文件名（0）')
  expect(view.root.findByType('p').children).toEqual(['当前清单中没有完整分片。'])
  act(() => view.update(component('idle')))
  checkEmptyTable()
  expect(view.root.findAllByType('p')).toHaveLength(0)
})
