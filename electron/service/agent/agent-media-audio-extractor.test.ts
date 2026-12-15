import { describe, expect, it, vi } from 'vitest';

import {
  buildAgentExtractAudioArgs,
  extractAgentMediaAudio,
} from './agent-media-audio-extractor';

const OWNER = {
  executionId: 'execution-1',
  ownerScope: {
    accountScope: 'user:7',
    backendScope: 'https://api.example.test/v1',
  },
  ownerWebContentsId: 77,
  runId: 'run-1',
  sessionId: 'session-1',
};

function input() {
  return {
    ...OWNER,
    nodeId: 8,
    fileName: 'movie.mp4',
    mimeType: 'video/mp4',
    outputFileName: 'movie-audio.m4a',
    outputFormat: 'm4a' as const,
    sourceUrl: 'https://storage.example/signed?secret=value',
  };
}

describe('Agent media audio extractor', () => {
  it.each([
    { ok: false, message: '[source_unreachable] unavailable' },
    { ok: true, message: 'video only', data: { streams: [{ type: 'video' }] } },
  ])('does not create output or launch ffmpeg before readable audio is established', async inspection => {
    const create = vi.fn(); const runProcess = vi.fn();
    await expect(extractAgentMediaAudio(input(), new AbortController().signal, vi.fn(), {
      resolveFfmpegPath: async () => '/fixture/ffmpeg', inspectSource: async () => inspection,
      artifactStore: { create, finalize: vi.fn(), release: vi.fn() }, runProcess,
    })).rejects.toThrow(inspection.ok ? 'no_audio' : 'source_unreachable');
    expect(create).not.toHaveBeenCalled();
    expect(runProcess).not.toHaveBeenCalled();
  });
  it('builds fixed ffmpeg arguments without invoking a shell', () => {
    const args = buildAgentExtractAudioArgs({
      outputFormat: 'mp3',
      outputPath: '/tmp/output.mp3',
      sourceUrl: 'http://127.0.0.1:3210/source-token',
    });

    expect(args).toEqual(expect.arrayContaining([
      '-nostdin',
      '-map',
      '0:a:0',
      '-vn',
      '-stats_period',
      '5',
      '-c:a',
      'libmp3lame',
      '-progress',
      'pipe:1',
    ]));
    expect(args.at(-1)).toBe('/tmp/output.mp3');
  });

  it.each([
    ['m4a', 'aac', 'audio/mp4'],
    ['mp3', 'libmp3lame', 'audio/mpeg'],
    ['wav', 'pcm_s16le', 'audio/wav'],
  ] as const)('uses a loopback source, finalizes %s and reports bounded progress', async (outputFormat, codec, mimeType) => {
    const outputFileName = `movie-audio.${outputFormat}`;
    const artifact = {
      artifactId: 'artifact-1',
      directoryPath: '/tmp/agent-media-test',
      fileName: outputFileName,
      filePath: `/tmp/agent-media-test/${outputFileName}`,
    };
    const releaseProxy = vi.fn();
    const releaseArtifact = vi.fn(async () => true);
    const onProgress = vi.fn();
    const runProcess = vi.fn(async (request: {
      args: string[];
      onOutput: (output: { stream: 'stderr' | 'stdout'; text: string }) => void;
    }) => {
      request.onOutput({ stream: 'stdout', text: 'out_time_us=2000000\nprogress=continue\n' });
      return {
        durationMs: 10,
        exitCode: 0,
        stderr: '',
        stdout: '',
        terminationSignal: null,
      };
    });
    const result = await extractAgentMediaAudio(
      { ...input(), outputFormat, outputFileName },
      new AbortController().signal,
      onProgress,
      {
        inspectSource: async () => ({ ok: true, message: 'Audio available', data: { streams: [{ type: 'audio' }] } }),
        checkSource: async () => undefined,
        artifactStore: {
          create: vi.fn(async () => ({ ...artifact, sizeBytes: 0 })),
          finalize: vi.fn(async () => ({ ...artifact, sizeBytes: 512 })),
          release: releaseArtifact,
        },
        createProxySource: vi.fn(() => ({
          release: releaseProxy,
          url: 'http://127.0.0.1:3210/source-token',
        })),
        resolveFfmpegPath: async () => '/usr/local/bin/ffmpeg',
        runProcess,
      },
    );

    expect(runProcess).toHaveBeenCalledWith(expect.objectContaining({
      args: expect.arrayContaining(['http://127.0.0.1:3210/source-token', codec, artifact.filePath]),
      executablePath: '/usr/local/bin/ffmpeg',
      signal: expect.any(AbortSignal),
    }));
    expect(JSON.stringify(runProcess.mock.calls[0]?.[0].args)).not.toContain('secret=value');
    expect(onProgress).toHaveBeenCalledWith({ message: '正在提取音频（已处理 2 秒）' });
    expect(releaseProxy).toHaveBeenCalledOnce();
    expect(releaseArtifact).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      artifactId: 'artifact-1',
      fileName: outputFileName,
      mimeType,
      sizeBytes: 512,
    });
  });

  it('releases the proxy and artifact on process failure without exposing stderr', async () => {
    const releaseProxy = vi.fn();
    const releaseArtifact = vi.fn(async () => true);
    const running = extractAgentMediaAudio(
      input(),
      new AbortController().signal,
      vi.fn(),
      {
        inspectSource: async () => ({ ok: true, message: 'Audio available', data: { streams: [{ type: 'audio' }] } }),
        checkSource: async () => undefined,
        artifactStore: {
          create: vi.fn(async () => ({
            artifactId: 'artifact-failed',
            directoryPath: '/tmp/agent-media-test',
            fileName: 'movie-audio.m4a',
            filePath: '/tmp/agent-media-test/movie-audio.m4a',
            sizeBytes: 0,
          })),
          finalize: vi.fn(),
          release: releaseArtifact,
        },
        createProxySource: () => ({ release: releaseProxy, url: 'http://127.0.0.1/source' }),
        resolveFfmpegPath: async () => '/usr/bin/ffmpeg',
        runProcess: async () => ({
          durationMs: 1,
          exitCode: 1,
          stderr: 'https://storage.example/signed?secret=value failed',
          stdout: '',
          terminationSignal: null,
        }),
      },
    );

    await expect(running).rejects.not.toThrow('secret=value');
    expect(releaseProxy).toHaveBeenCalledOnce();
    expect(releaseArtifact).toHaveBeenCalledWith('artifact-failed');
  });
});
