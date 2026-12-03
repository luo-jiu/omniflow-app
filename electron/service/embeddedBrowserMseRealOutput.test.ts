import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { installMsePageAdapter, type InstallMsePageAdapterInput } from './embedded-browser/capture/adapters/mse-page'
import { writeMseSpoolSnapshot } from './embedded-browser/processing/mse-spool'
import { installMseRuntime } from './embedded-browser/cat-catch-port/mse/runtime'

import {
  resolveDesktopFfmpegPath,
  resolveDesktopFfprobePath,
} from '../platform/mediaExecutable'
import { mergeEmbeddedBrowserResourceTracks } from './embeddedBrowserResourceMergeService'

const ffmpegPath = await resolveDesktopFfmpegPath()
const ffprobePath = await resolveDesktopFfprobePath()

async function expectMseOutput(outputPath: string) {
  const output = await stat(outputPath)
  expect(output.isFile()).toBe(true)
  expect(output.size).toBeGreaterThan(0)

  const probeResult = spawnSync(ffprobePath!, [
    '-v',
    'error',
    '-show_entries',
    'format=format_name,duration:stream=codec_name,codec_type',
    '-of',
    'json',
    outputPath,
  ], {
    encoding: 'utf8',
    timeout: 10_000,
  })
  expect(probeResult.status, probeResult.stderr).toBe(0)
  const probe = JSON.parse(probeResult.stdout) as {
    format?: {
      duration?: string
      format_name?: string
    }
    streams?: Array<{
      codec_name?: string
      codec_type?: string
    }>
  }
  expect(probe.format?.format_name).toContain('mp4')
  expect(Number(probe.format?.duration || 0)).toBeGreaterThan(0)
  expect(probe.streams).toEqual(expect.arrayContaining([
    expect.objectContaining({ codec_name: 'h264', codec_type: 'video' }),
    expect.objectContaining({ codec_name: 'aac', codec_type: 'audio' }),
  ]))
}

describe.skipIf(!ffmpegPath || !ffprobePath)('EmbeddedBrowser real MSE output', () => {
  it('mse.independent-fragments-and-multitrack-checkpoints', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'omniflow-mse-checkpoint-'))
    const generate = async (name: string, flags: string[]) => {
      const file = path.join(dir, name + '.mp4')
      const result = spawnSync(ffmpegPath!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', ...flags,
        '-movflags', 'empty_moov+default_base_moof+frag_keyframe', '-frag_duration', '1000000', file], { encoding: 'utf8', timeout: 15000 })
      expect(result.status, result.stderr).toBe(0)
      const media = await readFile(file)
      const chunks: Buffer[] = []
      let start = 0
      for (let i = 0; i + 8 <= media.length;) {
        const size = media.readUInt32BE(i)
        const type = media.toString('ascii', i + 4, i + 8)
        expect(size).toBeGreaterThanOrEqual(8)
        i += size
        if (type === 'moov' || type === 'mdat') {
          chunks.push(media.subarray(start, i))
          start = i
        }
      }
      return chunks
    }
    class BufferTarget { appendBuffer(data: ArrayBuffer) { void data } }
    class Source {
      addSourceBuffer(mime: string) { void mime; return new BufferTarget() }
      endOfStream() {}
    }
    const create = (threshold: number) => {
      const spooled = new Map<string, Buffer[]>()
      const outputs: { files: Buffer[]; checkpoint?: number }[] = []
      const adapter = installMsePageAdapter({
        arrayBufferToBase64: buffer => Buffer.from(buffer).toString('base64'),
        combineArrayBuffers: buffers => Uint8Array.from(Buffer.concat(buffers.map(buf => Buffer.from(buf)))).buffer,
        emitCapture: () => undefined,
        emitControl(event) {
          const key = String(event.resourceKey)
          if (event.event === 'mse-flush') {
            const data = spooled.get(key) || []
            data.push(Buffer.from(String(event.base64), 'base64'))
            spooled.set(key, data)
          }
          if (event.event !== 'mse-save') return
          const streams = adapter.runtime.getSnapshot().streams
          const group = streams.find(track => 'mse-stream:' + track.streamId === key)?.mseGroupId
          const files = streams.filter(track => track.mseGroupId === group).map(track => Buffer.concat(spooled.get('mse-stream:' + track.streamId) || []))
          outputs.push({ files, checkpoint: event.checkpoint as number | undefined })
        },
        guessExtension: () => 'mp4', hostProbe: {},
        installRuntime: input => installMseRuntime({ ...input, flushThresholdBytes: 1 }), largeOutputThresholdBytes: threshold,
        preferences: { autoDownloadOnComplete: false, autoSeekToBufferedEnd: false, clearCacheOnComplete: true, manualFileName: '',
          regexRule: '', regexWarning: '', restartAlwaysFromBeginning: false, saveEveryGigabyte: true, selectorRule: '', selectorWarning: '', trimExtraMediaHeaders: true },
        resolveFileName: () => 'test', scope: { ArrayBuffer, Uint8Array, MediaSource: Source } as unknown as InstallMsePageAdapterInput['scope'],
      })
      return { adapter, outputs }
    }
    try {
      const video = await generate('video', ['-i', 'testsrc=size=128x72:rate=10:duration=3', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '10', '-bf', '0'])
      const audio = await generate('audio', ['-i', 'sine=frequency=440:sample_rate=44100:duration=3', '-vn', '-c:a', 'aac'])
      expect(video).toHaveLength(4)
      const threshold = video[0].length + video[1].length
      const single = create(threshold)
      try {
        const player = new Source()
        const track = player.addSourceBuffer('video/mp4')
        for (const fragment of video) track.appendBuffer(Uint8Array.from(fragment).buffer)
        player.endOfStream()
        expect(single.outputs.length).toBeGreaterThan(1)
        expect(single.outputs.every(output => output.checkpoint === undefined)).toBe(true)
        let frames = 0
        for (const [index, output] of single.outputs.entries()) {
          const file = path.join(dir, `part-${index}.mp4`)
          await writeFile(file, output.files[0])
          const probe = spawnSync(ffprobePath!, ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' })
          expect(probe.status, probe.stderr).toBe(0)
          expect(probe.stderr).toBe('')
          expect(Number(probe.stdout)).toBeGreaterThan(0)
          frames += Number(probe.stdout)
        }
        expect(frames).toBe(30)
      } finally { single.adapter.dispose() }

      const dependent = await generate('long-gop', ['-i', 'testsrc=size=128x72:rate=10:duration=3', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '100', '-bf', '0'])
      const nonKeyframe = create(dependent[0].length + dependent[1].length)
      try {
        const player = new Source()
        const track = player.addSourceBuffer('video/mp4')
        for (const fragment of dependent) track.appendBuffer(Uint8Array.from(fragment).buffer)
        player.endOfStream()
        expect(nonKeyframe.outputs.length).toBeGreaterThan(1)
        expect(nonKeyframe.outputs.slice(0, -1).every(output => output.checkpoint)).toBe(true)
        expect(nonKeyframe.outputs[nonKeyframe.outputs.length - 1].files[0]).toEqual(Buffer.concat(dependent))
      } finally { nonKeyframe.adapter.dispose() }

      const multi = create(threshold)
      try {
        const player = new Source()
        const v = player.addSourceBuffer('video/mp4')
        const a = player.addSourceBuffer('audio/mp4')
        // Separate tracks often buffer ahead at different rates.
        for (let index = 0; index < Math.max(video.length, audio.length); index++) {
          if (video[index]) v.appendBuffer(Uint8Array.from(video[index]).buffer)
          if (audio[index]) a.appendBuffer(Uint8Array.from(audio[index]).buffer)
        }
        player.endOfStream()
        expect(multi.outputs.slice(0, -1).every(output => output.checkpoint)).toBe(true)
        expect(multi.outputs.length).toBeGreaterThan(1)
        const last = multi.outputs[multi.outputs.length - 1]
        expect(last.checkpoint).toBeUndefined()
        expect(last.files).toEqual([Buffer.concat(video), Buffer.concat(audio)])
        const vPath = path.join(dir, 'last-video.mp4')
        const aPath = path.join(dir, 'last-audio.mp4')
        await Promise.all([writeFile(vPath, last.files[0]), writeFile(aPath, last.files[1])])
        const outputPath = path.join(dir, 'final.mp4')
        await mergeEmbeddedBrowserResourceTracks({ ffmpegPath: ffmpegPath!, outputPath,
          video: { fileName: 'video.mp4', filePath: vPath }, audio: { fileName: 'audio.mp4', filePath: aPath } })
        await expectMseOutput(outputPath)

        // A new period can supply another init for each track. Even with
        // last-segment export enabled, automatic backups retain both periods.
        for (let index = 0; index < Math.max(video.length, audio.length); index++) {
          if (video[index]) v.appendBuffer(Uint8Array.from(video[index]).buffer)
          if (audio[index]) a.appendBuffer(Uint8Array.from(audio[index]).buffer)
        }
        player.endOfStream()
        const full = multi.outputs[multi.outputs.length - 1]
        const saved = []
        for (const [index, track] of multi.adapter.runtime.getSnapshot().streams.entries()) {
          const onePeriod = Buffer.concat(index ? audio : video)
          expect(full.files[index]).toEqual(Buffer.concat([onePeriod, onePeriod]))
          const key = 'mse-stream:' + track.streamId
          const selection = await multi.adapter.readResource(key)
          expect(selection).toMatchObject({ mseExportOffset: onePeriod.length, spoolBytes: onePeriod.length * 2 })
          const source = path.join(dir, index + '-full.mp4')
          const output = path.join(dir, index + '-last.mp4')
          await writeFile(source, full.files[index])
          await writeMseSpoolSnapshot(source, output, full.files[index].length, Buffer.alloc(0), Number(selection!.mseExportOffset))
          expect(await readFile(output)).toEqual(onePeriod)
          expect(await readFile(source)).toEqual(full.files[index])
          saved.push({ fileName: track.streamId + '.mp4', filePath: output, mseReinitialized: true, mseExportOffset: onePeriod.length })
        }
        const selectedOutput = path.join(dir, 'selected-period.mp4')
        await mergeEmbeddedBrowserResourceTracks({ ffmpegPath: ffmpegPath!, outputPath: selectedOutput, video: saved[0], audio: saved[1] })
        await expectMseOutput(selectedOutput)
      } finally { multi.adapter.dispose() }
    } finally { await rm(dir, { recursive: true, force: true }) }
  })

  it('mse.real-ffmpeg-ffprobe-output', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-mse-real-output-test-'))
    const videoPath = path.join(directory, 'video-track.mp4')
    const audioPath = path.join(directory, 'audio-track.mp4')
    const outputPath = path.join(directory, 'merged-output.mp4')

    try {
      const videoResult = spawnSync(ffmpegPath!, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=128x72:rate=25:duration=1',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        'empty_moov+default_base_moof',
        '-f',
        'mp4',
        videoPath,
      ], {
        encoding: 'utf8',
        timeout: 10_000,
      })
      expect(videoResult.status, videoResult.stderr).toBe(0)

      const audioResult = spawnSync(ffmpegPath!, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=44100:duration=1',
        '-vn',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-movflags',
        'empty_moov+default_base_moof',
        '-f',
        'mp4',
        audioPath,
      ], {
        encoding: 'utf8',
        timeout: 10_000,
      })
      expect(audioResult.status, audioResult.stderr).toBe(0)

      const result = await mergeEmbeddedBrowserResourceTracks({
        audio: {
          fileName: 'fixture-audio.mp4',
          filePath: audioPath,
          mimeType: 'audio/mp4',
          resourceKey: 'mse-stream:audio',
          streamType: 'audio',
        },
        ffmpegPath: ffmpegPath!,
        outputPath,
        video: {
          fileName: 'fixture-video.mp4',
          filePath: videoPath,
          mimeType: 'video/mp4',
          resourceKey: 'mse-stream:video',
          streamType: 'video',
        },
      })

      expect(result.outputPath).toBe(outputPath)
      await expectMseOutput(outputPath)
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })
})
