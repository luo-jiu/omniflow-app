import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import type { EmbeddedBrowserMpdDownloadPlan } from '@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest'
import { I18nProvider } from '@/shared/i18n/react'
import { MpdFragmentList } from './MpdFragmentList'

const plan: EmbeddedBrowserMpdDownloadPlan = {
  manifestUrl: 'https://stream.test/demo.mpd', hasDrm: false, headers: {}, protections: [],
  representations: [
    { contentType: 'video', id: 'main', segmentCount: 2,
      initializationUrl: 'https://stream.test/video/init.mp4?signature=test',
      segments: [
        { index: 0, number: 47, time: 9000, duration: 2.75, url: 'https://stream.test/video/47.m4s?signature=test' },
        { index: 1, number: 48, url: 'https://stream.test/video/48.m4s' },
      ] },
    { contentType: 'video', id: 'sd', segmentCount: 1,
      segments: [{ index: 0, url: 'https://stream.test/sd/movie.mp4', byteRange: { raw: '8-15', offset: 8, length: 8 } }] },
    { contentType: 'audio', id: 'main', segmentCount: 1, segments: [{ index: 0, url: 'https://stream.test/audio/1.m4s' }] },
    { contentType: 'video', id: 'sidx', segmentCount: 0, segments: [],
      initializationUrl: 'https://stream.test/indexed/media.mp4', initializationRange: { raw: '0-15', offset: 0, length: 16 },
      segmentBase: { indexRange: { raw: '16-31', offset: 16, length: 16 } } },
  ],
}

let view: ReactTestRenderer
afterEach(() => act(() => view?.unmount()))
const header = () => view.root.findByType('thead').findAllByType('th').map(th => th.children.join(''))
const names = () => view.root.findAllByProps({ className: 'fragment-filename-text' }).map(node => node.children.join(''))
const render = (videoId: string, audioId: string, locale: 'zh-CN' | 'en-US' = 'en-US', details?: EmbeddedBrowserMpdDownloadPlan) =>
  <I18nProvider locale={locale}><MpdFragmentList plan={details} videoId={videoId} audioId={audioId} /></I18nProvider>

it('displays only the selected representations and their known initialization, timing and range information', () => {
  act(() => { view = create(render('main', 'main', 'en-US', plan)) })
  expect(header()).toEqual(['No.', 'File name (3)', 'Duration'])
  expect(names()).toEqual(['video/init.mp4 (initialization)', 'video/47.m4s', 'video/48.m4s'])
  const video = view.root.findAllByType('tr').find(node => node.props['aria-rowindex'] === 3)!
  expect(video.findByType('th').props.title).toBe('Media sequence 47')
  expect(video.findByProps({ className: 'fragment-duration' }).children[0]).toBe('2.75s')
  expect(view.root.findByType('table').findAllByType('button')).toHaveLength(0)
  act(() => view.root.findAllByType('button').find(node => node.children.includes('Audio track'))!.props.onClick())
  expect(names()).toEqual(['audio/1.m4s'])
  expect(view.root.findByType('table').findByType('img').props.alt).toBe('audio')
  act(() => view.update(render('sd', '', 'en-US', plan)))
  expect(names()).toEqual(['sd/movie.mp4 (bytes 8-15)'])
  expect(header()).toEqual(['No.', 'File name (1)', 'Duration'])
})

it('keeps the empty table and never substitutes an index range for a known media segment', () => {
  act(() => { view = create(render('', '', 'zh-CN')) })
  expect(header()).toContain('文件名（0）')
  act(() => view.update(render('sidx', '', 'zh-CN', plan)))
  expect(names()).toEqual(['indexed/media.mp4（字节 0-15）（初始化）'])
  expect(view.root.findByType('p').children[0]).toMatch(/从索引读取/)
})
