import { spawnSync } from 'node:child_process'
import { createCipheriv } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  resolveDesktopFfmpegPath,
  resolveDesktopFfprobePath,
} from '../platform/mediaExecutable'
import {
  parseHlsManifest,
} from './embedded-browser/cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from './embedded-browser/cat-catch-port/hls/plan'
import { defaultHlsTaskExecutor } from './embedded-browser/processing/hls-task'
import { HlsLiveCapture } from './embedded-browser/processing/hls-live-capture'
import { alignHlsLiveTracks, probeHlsLiveTrack } from './embedded-browser/processing/hls-live-alignment'
import { downloadEmbeddedBrowserManifestResource, downloadEmbeddedBrowserManifestTracks } from './embeddedBrowserResourceManifestDownloadService'
import { downloadEmbeddedBrowserHlsLocalTracks } from './embedded-browser/processing/hls-local-track-merge'

const ffmpegPath = await resolveDesktopFfmpegPath()
const ffprobePath = await resolveDesktopFfprobePath()
const aes256FixtureRoot = fileURLToPath(new URL('../../tools/cat-catch-lab/fixtures/hls-aes256-full-segment-output', import.meta.url))
const aes256Fixture = JSON.parse(await readFile(`${aes256FixtureRoot}/fixture.json`, 'utf8')) as {
  expected: string
  input: string
}
const aes256Cases = JSON.parse(await readFile(`${aes256FixtureRoot}/${aes256Fixture.input}`, 'utf8')) as {
  cases: Array<{
    cipher: 'aes-256-cbc' | 'aes-256-ctr'
    ivHex: string
    method: 'AES-256' | 'AES-256-CTR'
  }>
}
const aes256Expected = JSON.parse(await readFile(`${aes256FixtureRoot}/${aes256Fixture.expected}`, 'utf8')) as {
  clearPlaylistMethods: string[]
  keyByteLength: number
}

async function expectMp4Output(
  outputPath: string,
  expectedStreams: Array<{ codecName: string; codecType: 'audio' | 'video' }>,
) {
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
  for (const stream of expectedStreams) {
    expect(probe.streams).toEqual(expect.arrayContaining([
      expect.objectContaining({
        codec_name: stream.codecName,
        codec_type: stream.codecType,
      }),
    ]))
  }
}

function encryptHlsAes128Bytes(
  input: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
) {
  const cipher = createCipheriv('aes-128-cbc', key, iv)
  return Buffer.concat([cipher.update(input), cipher.final()])
}

describe.skipIf(!ffmpegPath || !ffprobePath)('EmbeddedBrowser real HLS output', () => {
  it('removes the local output when a mapped AAC stream contains no packets', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-empty-track-'))
    const manifestUrl = path.join(root, 'source.m3u8')
    const outputPath = path.join(root, 'output.mp4')
    try {
      const source = spawnSync(ffmpegPath!, [
        '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=96x54:rate=25:duration=1',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo:d=1', '-af', 'atrim=end=0',
        '-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+empty_moov+frag_keyframe+default_base_moof',
        '-f', 'mp4', 'pipe:1',
      ], { timeout: 10_000 })
      expect(source.status, source.stderr.toString()).toBe(0)
      const offset = source.stdout.indexOf('moof') - 4
      expect(offset).toBeGreaterThan(0)
      await writeFile(path.join(root, 'init.mp4'), source.stdout.subarray(0, offset))
      await writeFile(path.join(root, 'part.m4s'), source.stdout.subarray(offset))
      await writeFile(manifestUrl, [
        '#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:1', '#EXT-X-MAP:URI="init.mp4"',
        '#EXTINF:1,', 'part.m4s', '#EXT-X-ENDLIST', '',
      ].join('\n'))
      const input = { ffmpegPath: ffmpegPath!, outputPath }
      await expect(downloadEmbeddedBrowserManifestResource({ ...input, kind: 'hls', manifestUrl }))
        .rejects.toThrow('HLS_INCOMPLETE')
      await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(downloadEmbeddedBrowserManifestTracks({
        ...input, videoManifestUrl: manifestUrl, audioManifestUrl: manifestUrl,
      })).rejects.toThrow('HLS_INCOMPLETE')
      await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' })
    } finally {
      await rm(root, { force: true, recursive: true })
    }
  })

  it('records a live video playlist and its changing audio playlist into one MP4 with the original timing', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'omniflow-real-dual-live-'))
    const { signal } = new AbortController()
    let initial = true
    const primary = path.join(root, 'video.m3u8')
    const secondary = path.join(root, 'audio.m3u8')
    const fetch = async (url: string) => {
      const name = path.basename(new URL(url).pathname)
      const content = await readFile(path.join(root, name))
      if (!name.endsWith('.m3u8')) return new Response(Uint8Array.from(content))
      const lines = content.toString('utf8').split('#EXTINF:')
      const snapshot = initial ? lines.slice(0, 3).join('#EXTINF:') : lines.join('#EXTINF:')
      return new Response(snapshot.replace('#EXT-X-ENDLIST', ''))
    }
    const capture = new HlsLiveCapture(path.join(root, 'capture'),
      { fetch, manifestUrl: 'https://fixture.invalid/video.m3u8' },
      { fetch, manifestUrl: 'https://fixture.invalid/audio.m3u8' })
    try {
      const sources = [
        ['-i', 'color=size=160x96:rate=12:duration=4', '-c:v', 'libx264', '-g', '12', '-f', 'hls', '-hls_time', '1', primary],
        ['-i', 'sine=frequency=440:sample_rate=44100:duration=4', '-c:a', 'aac', '-f', 'hls', '-hls_time', '1', secondary],
      ]
      for (const args of sources) {
        const process = spawnSync(ffmpegPath!, ['-v', 'error', '-f', 'lavfi', ...args], { encoding: 'utf8' })
        expect(process.status, process.stderr).toBe(0)
      }
      await capture.start()
      initial = false
      const video = await capture.stop(signal)
      const audio = video.audio!
      const [videoTime, audioTime] = await Promise.all([
        probeHlsLiveTrack(ffprobePath!, video.playlistPath, 'v', signal),
        probeHlsLiveTrack(ffprobePath!, audio.playlistPath, 'a', signal),
      ])
      const outputPath = path.join(root, 'result.mp4')
      await downloadEmbeddedBrowserManifestTracks({
        ...alignHlsLiveTracks(video, audio, videoTime, audioTime), ffmpegPath: ffmpegPath!, outputPath,
        videoManifestUrl: video.playlistPath, audioManifestUrl: audio.playlistPath, signal,
      })
      await expectMp4Output(outputPath, [{ codecName: 'h264', codecType: 'video' }, { codecName: 'aac', codecType: 'audio' }])
      const probe = spawnSync(ffprobePath!, ['-v', 'error', '-count_frames', '-show_entries', 'stream=start_time,duration,nb_read_frames', '-of', 'json', outputPath], { encoding: 'utf8' })
      expect(probe.status, probe.stderr).toBe(0)
      const [outputVideo, outputAudio] = JSON.parse(probe.stdout).streams
      expect(Number(outputVideo.nb_read_frames)).toBe(48)
      expect(Number(outputAudio.nb_read_frames)).toBeGreaterThanOrEqual(173)
      expect(Number(outputVideo.start_time) - Number(outputAudio.start_time)).toBeCloseTo(videoTime.start - audioTime.start, 2)
      expect(Number(outputVideo.duration)).toBeCloseTo(videoTime.end - videoTime.start, 2)
      expect(Number(outputAudio.duration)).toBeCloseTo(audioTime.end - audioTime.start, 2)
    } finally {
      await capture.discard()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('hls.real-ffmpeg-ffprobe-output', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-real-output-test-'))
    const playlistPath = path.join(directory, 'source.m3u8')
    const outputPath = path.join(directory, 'output.mp4')

    try {
      const generateResult = spawnSync(ffmpegPath!, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=44100:duration=0.5',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-f',
        'hls',
        '-hls_list_size',
        '0',
        '-hls_segment_filename',
        path.join(directory, 'segment-%03d.ts'),
        playlistPath,
      ], {
        encoding: 'utf8',
        timeout: 10_000,
      })
      expect(generateResult.status, generateResult.stderr).toBe(0)

      const result = await downloadEmbeddedBrowserManifestResource({
        ffmpegPath: ffmpegPath!,
        kind: 'hls',
        manifestUrl: playlistPath,
        outputPath,
      })
      await expectMp4Output(result.outputPath, [{
        codecName: 'aac',
        codecType: 'audio',
      }])
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })

  it('hls.real-aes128-local-output', async () => {
    const keyBytes = Uint8Array.from({ length: 16 }, (_, index) => index + 1)
    const cases = [
      {
        expectedIv: '0x0000000000000000000000000000002a',
        keyInfoIv: '0000000000000000000000000000002a',
        name: 'explicit',
        startNumber: 0,
      },
      {
        expectedIv: '0x00000000000000000000000000000007',
        name: 'implicit-sequence',
        startNumber: 7,
      },
    ]

    for (const testCase of cases) {
      const directory = await mkdtemp(path.join(os.tmpdir(), `omniflow-hls-real-aes-${testCase.name}-test-`))
      const sourceDirectory = path.join(directory, 'source')
      const workDirectory = path.join(directory, 'work')
      const sourcePlaylistPath = path.join(sourceDirectory, 'source.m3u8')
      const sourceKeyPath = path.join(sourceDirectory, 'source.key')
      const keyInfoPath = path.join(sourceDirectory, 'key-info.txt')
      const outputPath = path.join(directory, 'output.mp4')
      const manifestUrl = `https://media.example/encrypted/${testCase.name}/source.m3u8`

      try {
        await Promise.all([
          mkdir(sourceDirectory, { recursive: true }),
          mkdir(workDirectory, { recursive: true }),
        ])
        await writeFile(sourceKeyPath, keyBytes)
        await writeFile(keyInfoPath, [
          `https://media.example/encrypted/${testCase.name}/key.bin`,
          sourceKeyPath,
          ...(testCase.keyInfoIv ? [testCase.keyInfoIv] : []),
          '',
        ].join('\n'))

        const generateResult = spawnSync(ffmpegPath!, [
          '-y',
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=1200:sample_rate=44100:duration=0.5',
          '-c:a',
          'aac',
          '-b:a',
          '64k',
          '-f',
          'hls',
          '-hls_list_size',
          '0',
          '-hls_key_info_file',
          keyInfoPath,
          '-start_number',
          String(testCase.startNumber),
          '-hls_segment_filename',
          'segment-%03d.ts',
          'source.m3u8',
        ], {
          cwd: sourceDirectory,
          encoding: 'utf8',
          timeout: 10_000,
        })
        expect(generateResult.status, generateResult.stderr).toBe(0)

        const sourcePlaylist = await readFile(sourcePlaylistPath, 'utf8')
        const manifest = parseHlsManifest({
          baseUrl: manifestUrl,
          text: sourcePlaylist,
        })
        const plan = createHlsDownloadPlan({
          manifest,
          manifestUrl,
        })
        const localResult = await defaultHlsTaskExecutor.downloadToLocalWorkDirectory({
          fetch: async (url: string) => {
            const sourcePath = url.endsWith('/key.bin')
              ? sourceKeyPath
              : path.join(sourceDirectory, path.basename(new URL(url).pathname))
            const bytes = await readFile(sourcePath)
            return new Response(new Uint8Array(bytes).buffer)
          },
          plan,
          preprocessFragments: true,
          workDirectoryPath: workDirectory,
        })
        const localPlaylist = await readFile(localResult.playlistPath, 'utf8')
        expect(localPlaylist).toContain('#EXT-X-KEY:METHOD=AES-128')
        expect(localPlaylist).toContain('URI="keys/key-001.key"')
        expect(localPlaylist).toContain(`IV=${testCase.expectedIv}`)

        const result = await downloadEmbeddedBrowserManifestResource({
          ffmpegPath: ffmpegPath!,
          kind: 'hls',
          manifestUrl: localResult.playlistPath,
          outputPath,
        })
        await expectMp4Output(result.outputPath, [{
          codecName: 'aac',
          codecType: 'audio',
        }])
      } finally {
        await rm(directory, { force: true, recursive: true })
      }
    }
  })

  it('hls.real-aes256-local-output', async () => {
    for (const testCase of aes256Cases.cases) {
      const directory = await mkdtemp(path.join(os.tmpdir(), `omniflow-hls-real-${testCase.method.toLowerCase()}-test-`))
      const clearDirectory = path.join(directory, 'clear')
      const sourceDirectory = path.join(directory, 'source')
      const workDirectory = path.join(directory, 'work')
      const outputPath = path.join(directory, 'output.mp4')
      const manifestUrl = `https://media.example/${testCase.method.toLowerCase()}/source.m3u8`
      const keyBytes = Uint8Array.from(
        { length: aes256Expected.keyByteLength },
        (_, index) => index + 1,
      )
      const ivBytes = Uint8Array.from(Buffer.from(testCase.ivHex, 'hex'))

      try {
        await Promise.all([
          mkdir(clearDirectory, { recursive: true }),
          mkdir(sourceDirectory, { recursive: true }),
          mkdir(workDirectory, { recursive: true }),
        ])
        const clearPlaylistPath = path.join(clearDirectory, 'source.m3u8')
        const generateResult = spawnSync(ffmpegPath!, [
          '-y',
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=1500:sample_rate=44100:duration=0.5',
          '-c:a',
          'aac',
          '-b:a',
          '64k',
          '-f',
          'hls',
          '-hls_list_size',
          '0',
          '-hls_segment_filename',
          'segment-%03d.ts',
          'source.m3u8',
        ], {
          cwd: clearDirectory,
          encoding: 'utf8',
          timeout: 10_000,
        })
        expect(generateResult.status, generateResult.stderr).toBe(0)

        const clearPlaylist = await readFile(clearPlaylistPath, 'utf8')
        const segmentNames = clearPlaylist
          .split(/\r?\n/)
          .filter(line => line && !line.startsWith('#'))
        expect(segmentNames.length).toBeGreaterThan(0)
        await writeFile(path.join(sourceDirectory, 'key.bin'), keyBytes)
        await Promise.all(segmentNames.map(async (segmentName) => {
          const cipher = createCipheriv(testCase.cipher, keyBytes, ivBytes)
          const clearBytes = await readFile(path.join(clearDirectory, segmentName))
          await writeFile(
            path.join(sourceDirectory, segmentName),
            Buffer.concat([cipher.update(clearBytes), cipher.final()]),
          )
        }))
        const sourcePlaylist = clearPlaylist.replace(
          '#EXTINF:',
          `#EXT-X-KEY:METHOD=${testCase.method},URI="key.bin",IV=0x${testCase.ivHex}\n#EXTINF:`,
        )
        await writeFile(path.join(sourceDirectory, 'source.m3u8'), sourcePlaylist)

        const manifest = parseHlsManifest({
          baseUrl: manifestUrl,
          text: sourcePlaylist,
        })
        const plan = createHlsDownloadPlan({ manifest, manifestUrl })
        const localResult = await defaultHlsTaskExecutor.downloadToLocalWorkDirectory({
          fetch: async (url: string) => {
            const bytes = await readFile(path.join(
              sourceDirectory,
              path.basename(new URL(url).pathname),
            ))
            return new Response(new Uint8Array(bytes).buffer)
          },
          plan,
          preprocessFragments: true,
          workDirectoryPath: workDirectory,
        })
        const localPlaylist = await readFile(localResult.playlistPath, 'utf8')
        expect(localResult.keyCount).toBe(1)
        for (const method of aes256Expected.clearPlaylistMethods) {
          expect(localPlaylist).toContain(`METHOD=${method}`)
        }
        expect(localPlaylist).not.toContain('METHOD=AES-256')

        const result = await downloadEmbeddedBrowserManifestResource({
          ffmpegPath: ffmpegPath!,
          kind: 'hls',
          manifestUrl: localResult.playlistPath,
          outputPath,
        })
        await expectMp4Output(result.outputPath, [{
          codecName: 'aac',
          codecType: 'audio',
        }])
      } finally {
        await rm(directory, { force: true, recursive: true })
      }
    }
  })

  it.each([
    { name: 'hls.real-encrypted-fmp4-track-merge-output', selective: false },
    { name: 'repairs an individual audio segment before completing a dual-track output', selective: true },
  ])('$name', async ({ selective }) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-real-encrypted-tracks-test-'))
    const videoClearDirectory = path.join(directory, 'video-clear')
    const videoSourceDirectory = path.join(directory, 'video-source')
    const audioSourceDirectory = path.join(directory, 'audio-source')
    const workDirectory = path.join(directory, 'work')
    const outputPath = path.join(directory, 'output.mp4')
    const videoManifestUrl = 'https://media.example/encrypted-tracks/video/index.m3u8'
    const audioManifestUrl = 'https://media.example/encrypted-tracks/audio/index.m3u8'
    const videoKeyBytes = Uint8Array.from({ length: 16 }, (_, index) => index + 1)
    const audioKeyBytes = Uint8Array.from({ length: 16 }, (_, index) => 0x20 + index)
    const videoIvHex = '0000000000000000000000000000002a'
    const audioIvHex = '0000000000000000000000000000003b'
    const videoIvBytes = Uint8Array.from(Buffer.from(videoIvHex, 'hex'))

    try {
      await Promise.all([
        mkdir(videoClearDirectory, { recursive: true }),
        mkdir(videoSourceDirectory, { recursive: true }),
        mkdir(audioSourceDirectory, { recursive: true }),
        mkdir(workDirectory, { recursive: true }),
      ])

      const videoClearPlaylistPath = path.join(videoClearDirectory, 'index.m3u8')
      const generateVideoResult = spawnSync(ffmpegPath!, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=160x90:rate=10:duration=1',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-f',
        'hls',
        '-hls_segment_type',
        'fmp4',
        '-hls_time',
        '0.5',
        '-hls_list_size',
        '0',
        '-hls_fmp4_init_filename',
        'init.mp4',
        '-hls_segment_filename',
        'segment-%03d.m4s',
        'index.m3u8',
      ], {
        cwd: videoClearDirectory,
        encoding: 'utf8',
        timeout: 10_000,
      })
      expect(generateVideoResult.status, generateVideoResult.stderr).toBe(0)

      const videoClearPlaylist = await readFile(videoClearPlaylistPath, 'utf8')
      const videoMapName = /#EXT-X-MAP:URI="([^"]+)"/.exec(videoClearPlaylist)?.[1]
      const videoSegmentNames = videoClearPlaylist
        .split(/\r?\n/)
        .filter(line => line && !line.startsWith('#'))
      expect(videoMapName).toBeTruthy()
      expect(videoSegmentNames.length).toBeGreaterThan(0)

      await writeFile(path.join(videoSourceDirectory, 'video.key'), videoKeyBytes)
      await writeFile(
        path.join(videoSourceDirectory, videoMapName!),
        encryptHlsAes128Bytes(
          await readFile(path.join(videoClearDirectory, videoMapName!)),
          videoKeyBytes,
          videoIvBytes,
        ),
      )
      await Promise.all(videoSegmentNames.map(async segmentName => writeFile(
        path.join(videoSourceDirectory, segmentName),
        encryptHlsAes128Bytes(
          await readFile(path.join(videoClearDirectory, segmentName)),
          videoKeyBytes,
          videoIvBytes,
        ),
      )))
      const videoPlaylist = videoClearPlaylist.replace(
        '#EXT-X-MAP:',
        `#EXT-X-KEY:METHOD=AES-128,URI="video.key",IV=0x${videoIvHex}\n#EXT-X-MAP:`,
      )

      const audioKeyPath = path.join(audioSourceDirectory, 'audio.key')
      const audioKeyInfoPath = path.join(audioSourceDirectory, 'key-info.txt')
      const audioPlaylistPath = path.join(audioSourceDirectory, 'index.m3u8')
      await writeFile(audioKeyPath, audioKeyBytes)
      await writeFile(audioKeyInfoPath, [
        'https://media.example/encrypted-tracks/audio/audio.key',
        audioKeyPath,
        audioIvHex,
        '',
      ].join('\n'))
      const generateAudioResult = spawnSync(ffmpegPath!, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1200:sample_rate=44100:duration=1',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-f',
        'hls',
        '-hls_list_size',
        '0',
        '-hls_key_info_file',
        audioKeyInfoPath,
        '-hls_segment_filename',
        'segment-%03d.ts',
        'index.m3u8',
      ], {
        cwd: audioSourceDirectory,
        encoding: 'utf8',
        timeout: 10_000,
      })
      expect(generateAudioResult.status, generateAudioResult.stderr).toBe(0)
      const audioPlaylist = await readFile(audioPlaylistPath, 'utf8')

      const videoManifest = parseHlsManifest({
        baseUrl: videoManifestUrl,
        text: videoPlaylist,
      })
      const audioManifest = parseHlsManifest({
        baseUrl: audioManifestUrl,
        text: audioPlaylist,
      })
      const videoPlan = createHlsDownloadPlan({
        manifest: videoManifest,
        manifestUrl: videoManifestUrl,
        segmentQuery: selective ? 'ticket=retry%2F1' : undefined,
      })
      const audioPlan = createHlsDownloadPlan({
        manifest: audioManifest,
        manifestUrl: audioManifestUrl,
        segmentQuery: selective ? 'ticket=retry%2F1' : undefined,
      })
      const blocked = new Set(selective ? [videoPlan.fragments[0].url, audioPlan.fragments[0].url] : [])
      const fragmentRequests: string[] = []
      const fetchFromDirectory = (sourceDirectory: string) => async (url: string) => {
        const parsed = new URL(url)
        if (parsed.pathname.endsWith('.m4s') || parsed.pathname.endsWith('.ts')) {
          fragmentRequests.push(url)
          if (selective && parsed.search !== '?ticket=retry%2F1') return new Response(null, { status: 403 })
        }
        if (blocked.has(url)) return new Response(null, { status: 404 })
        const bytes = await readFile(path.join(
          sourceDirectory,
          path.basename(parsed.pathname),
        ))
        return new Response(new Uint8Array(bytes).buffer)
      }

      const request = {
        audio: {
          fetch: fetchFromDirectory(audioSourceDirectory),
          plan: audioPlan,
        },
        ffmpegPath: ffmpegPath!,
        outputPath,
        signal: new AbortController().signal,
        video: {
          fetch: fetchFromDirectory(videoSourceDirectory),
          plan: videoPlan,
        },
        workDirectoryPath: workDirectory,
      }
      if (selective) {
        await expect(downloadEmbeddedBrowserHlsLocalTracks(request)).rejects.toThrow('HTTP 404')
        await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' })
        blocked.clear()
        fragmentRequests.length = 0
        await expect(downloadEmbeddedBrowserHlsLocalTracks({
          ...request, fragmentIndexes: [videoPlan.fragmentCount], onlyRequestedFragments: true,
        })).rejects.toThrow('HLS_INCOMPLETE')
        expect(fragmentRequests).toEqual([audioPlan.fragments[0].url])
        await expect(stat(outputPath)).rejects.toMatchObject({ code: 'ENOENT' })
        fragmentRequests.length = 0
      }
      const result = await downloadEmbeddedBrowserHlsLocalTracks({
        ...request,
        ...(selective && { fragmentIndexes: [0], onlyRequestedFragments: true }),
      })
      if (selective) expect(fragmentRequests).toEqual([videoPlan.fragments[0].url])
      await expectMp4Output(result.outputPath, [
        { codecName: 'h264', codecType: 'video' },
        { codecName: 'aac', codecType: 'audio' },
      ])
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })
})
