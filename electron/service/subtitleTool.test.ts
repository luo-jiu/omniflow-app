import { EventEmitter } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import type { SubtitleToolRequest } from '../../src/shared/subtitle-tool'
import type { EmbeddedSubtitleTrack } from '../../src/shared/video-tracks'
import { registerSubtitleToolIpc } from '../ipc/subtitleTool'
import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../platform/mediaExecutable'
import { defaultProcessingTaskRegistry } from './embedded-browser/processing/task-registry'
import { subtitleToolArgs, validSubtitleToolRequest } from './subtitleTool'

const { save, openInput, probe, userData } = vi.hoisted(() => ({
  save: vi.fn(), openInput: vi.fn(), probe: vi.fn(), userData: vi.fn(),
}))
vi.mock('electron', () => ({ app: { getPath: userData }, dialog: { showSaveDialog: save } }))
vi.mock('./video-track-input', () => ({ openVideoTrackInput: openInput }))
vi.mock('./video-tracks', () => ({ probeVideoTracks: probe }))
afterEach(() => { vi.resetAllMocks() })

const source = { url: 'omniflow-local-file://preview/example.mkv', libraryId: 12, fileName: 'sample.mkv', taskId: 't1' }
const extract = { ...source, operation: 'extract', streamIndex: 2 } as const
const add = {
  ...source, operation: 'add', language: 'zho', format: 'srt',
  text: '1\n00:00:00,050 --> 00:00:00,850\n测试字幕\n\n',
} as const
const track: EmbeddedSubtitleTrack = {
  index: 2, codec: 'subrip', title: '', language: 'eng', supported: true, forced: false, isDefault: false,
}

function workspace() {
  type Handler = (event: IpcMainInvokeEvent, data: unknown) => Promise<unknown> | void
  const handlers = new Map<string, Handler>()
  const mainFrame = { url: 'file:///index.html#/libraries/12' }
  const contents = Object.assign(new EventEmitter(), {
    mainFrame, id: 3, isDestroyed: () => false, getURL: () => mainFrame.url,
    ipc: { handle: (key: string, handler: Handler) => handlers.set(key, handler) },
  })
  const owner = { webContents: contents, isDestroyed: () => false } as unknown as BrowserWindow
  const event = { sender: contents, senderFrame: mainFrame } as unknown as IpcMainInvokeEvent
  registerSubtitleToolIpc(owner, e => e === event)
  return {
    run: (data: SubtitleToolRequest, trusted = true) =>
      handlers.get('media-tool:save-video-subtitle')!(trusted ? event : { ...event }, data),
    cancel: (id: string) => handlers.get('media-tool:cancel-video-subtitle')!(event, id),
    leave: () => contents.emit('did-start-navigation', { url: 'file:///index.html#/libraries/8', isMainFrame: true, isSameDocument: true }),
  }
}

it('accepts only bounded subtitle inputs, integral track IDs and the owning workspace', async () => {
  const { run } = workspace()
  expect(validSubtitleToolRequest(add)).toBe(true)
  expect(validSubtitleToolRequest(extract)).toBe(true)
  for (const invalid of [
    { ...add, format: 'concat' }, { ...add, text: '\0' }, { ...add, text: 'not a subtitle' },
    { ...add, text: add.text + '字'.repeat(3 * 1024 * 1024) },
    { ...add, language: 'chn -y' }, { ...extract, streamIndex: -1 }, { ...extract, streamIndex: 1.5 },
    { ...extract, fileName: '../item.mkv' }, { ...extract, operation: 'run' },
  ]) expect(validSubtitleToolRequest(invalid)).toBe(false)
  expect(await run(add, false)).toEqual({ status: 'failed' })
  expect(await run({ ...extract, libraryId: 24 })).toEqual({ status: 'failed' })
  expect(save).not.toHaveBeenCalled()
})

it('cancels only the right export and releases a pending chooser on library switch', async () => {
  const { run, cancel, leave } = workspace()
  const initial = defaultProcessingTaskRegistry.size
  let done!: (value: unknown) => void
  save.mockImplementation(() => new Promise(resolve => { done = resolve }))
  const one = run(add)
  await cancel('another-task')
  expect(defaultProcessingTaskRegistry.size).toBe(initial + 1)
  expect(await run(add)).toEqual({ status: 'failed' })
  await cancel(add.taskId)
  expect(await one).toEqual({ status: 'cancelled' })
  const two = run(extract)
  leave()
  expect(await two).toEqual({ status: 'cancelled' })
  done({ filePath: 'late.srt' })
  expect(defaultProcessingTaskRegistry.size).toBe(initial)
  expect(probe).not.toHaveBeenCalled()
  expect(openInput).not.toHaveBeenCalled()
})

it('maps a probed text stream by absolute index and appends one soft track without transcoding video', () => {
  const args = subtitleToolArgs(extract, [], [track], 'output.srt')
  expect(args.slice(-7)).toEqual(['-map', '0:2', '-c:s', 'srt', '-f', 'srt', 'output.srt'])
  expect(() => subtitleToolArgs(extract, [], [{ ...track, supported: false }], '')).toThrow()
  expect(() => subtitleToolArgs(extract, [], [], '')).toThrow()
  const remux = subtitleToolArgs(add, [], [{ ...track, codec: 'mov_text' }], 'output.mkv')
  expect(remux.join(' ')).toContain('-map 0:v -map 0:a? -map 0:s? -map 0:t? -map 1:s:0')
  expect(remux.join(' ')).toContain('-c copy -c:s:0 srt -metadata:s:s:1 language=zho')
  expect(remux).toContain('pipe:0')
  expect(remux).not.toContain(add.text)
  expect(remux).not.toContain(add.url)
  expect(remux).not.toContain('-y')
})

const ffmpeg = await resolveDesktopFfmpegPath()
const ffprobe = await resolveDesktopFfprobePath()
it.skipIf(!ffmpeg || !ffprobe)('round trips a new SRT while preserving original video, audio and subtitle streams', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'of-subtitle-tool-'))
  const original = path.join(dir, 'sample.mkv')
  const merged = path.join(dir, 'sample.sub.mkv')
  const srt = path.join(dir, 'sample.srt')
  const { run } = workspace()
  const release = vi.fn()
  try {
    execFileSync(ffmpeg!, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=black:size=32x32:rate=2:duration=1',
      '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono:d=1', '-f', 'srt', '-i', 'pipe:0',
      '-map', '0:v', '-map', '1:a', '-map', '2:s', '-c:v', 'ffv1', '-c:a', 'pcm_s16le', '-c:s', 'copy', original,
    ], { input: add.text.replace('测试字幕', 'original') })
    const before = await readFile(original)
    userData.mockReturnValue(dir)
    probe.mockResolvedValueOnce({ subtitles: [track] }).mockResolvedValueOnce({ subtitles: [track, { ...track, index: 3 }] })
    for (const file of [original, merged]) {
      openInput.mockResolvedValueOnce({ args: ['-i', file], signal: new AbortController().signal, release })
    }
    save.mockResolvedValueOnce({ filePath: original }).mockResolvedValueOnce({ filePath: merged }).mockResolvedValueOnce({ filePath: srt })
    expect(await run(add)).toEqual({ status: 'exists' })
    expect(await run(add)).toEqual({ status: 'saved', fileName: 'sample.sub.mkv' })
    const info = JSON.parse(execFileSync(ffprobe!, ['-v', 'error', '-show_entries', 'stream=codec_name:stream_tags=language', '-of', 'json', merged], { encoding: 'utf8' }))
    expect(info.streams).toMatchObject([
      { codec_name: 'ffv1' }, { codec_name: 'pcm_s16le' }, { codec_name: 'subrip' }, { codec_name: 'subrip', tags: { language: 'zho' } },
    ])
    expect(await run({ ...extract, streamIndex: 3 })).toEqual({ status: 'saved', fileName: 'sample.srt' })
    expect(await readFile(srt, 'utf8')).toContain('测试字幕')
    expect(await readFile(original)).toEqual(before)
    expect(release).toHaveBeenCalledTimes(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 15_000)
