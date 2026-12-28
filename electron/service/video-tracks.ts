import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { WebContents } from 'electron';
import type { EmbeddedSubtitleTrack, SubtitleWindow, VideoTrackInfo } from '../../src/shared/video-tracks';
import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../platform/mediaExecutable';
import { openVideoTrackInput } from './video-track-input';

const maxStreams = 1_000;
const textCodecs = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);
const probeFields = 'stream=index,codec_type,codec_name,channels,avg_frame_rate:stream_tags=language,title:stream_disposition=default,forced,attached_pic';

interface ProbeStream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  avg_frame_rate?: string;
  channels?: number;
  tags?: Record<string, unknown>;
  disposition?: { default?: number; forced?: number; attached_pic?: number };
}

function validIndex(index: number) {
  return Number.isSafeInteger(index) && index >= 0 && index < maxStreams;
}

function label(value: unknown, limit: number) {
  return typeof value === 'string'
    ? value.slice(0, limit).replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim()
    : '';
}

function averageFrameRate(value: unknown): number | undefined {
  // ffprobe supplies a rational, including 0/0 when the average is unknown.
  if (typeof value !== 'string' || !/^\d{1,10}\/\d{1,10}$/.test(value)) return;
  const [frames, seconds] = value.split('/').map(Number);
  const rate = frames / seconds;
  return rate >= 0.001 && rate <= 1_000 ? Math.round(rate * 1_000) / 1_000 : undefined;
}

function parseTracks(stdout: string): VideoTrackInfo {
  const { streams } = JSON.parse(stdout) as { streams: ProbeStream[] };
  if (!Array.isArray(streams) || !streams.length || streams.length > maxStreams) throw new Error('Invalid streams');
  const subtitles: EmbeddedSubtitleTrack[] = [];
  let video: VideoTrackInfo['video'];
  let videoDefault = false;
  let audio: VideoTrackInfo['audio'] = null;
  let audioDefault = false;
  const seen = new Set<number>();
  // Count even bitmap tracks. The subtitle tool appends after all existing subtitle streams.
  for (const stream of streams.sort((a, b) => a.index - b.index)) {
    const { index, tags, disposition, channels } = stream;
    if (!validIndex(index) || seen.has(index)) throw new Error('Invalid stream index');
    seen.add(index);
    const codec = label(stream.codec_name, 64).toLowerCase();
    const isDefault = disposition?.default === 1;
    if (stream.codec_type === 'video' && disposition?.attached_pic !== 1 && (!video || (isDefault && !videoDefault))) {
      video = { codec, frameRate: averageFrameRate(stream.avg_frame_rate) };
      videoDefault = isDefault;
    }
    if (stream.codec_type === 'audio' && (!audio || (isDefault && !audioDefault))) {
      const validChannels = typeof channels === 'number' && Number.isInteger(channels) && channels > 0 && channels <= 512;
      audio = { index, codec, channels: validChannels ? channels : 0 };
      audioDefault = isDefault;
    }
    if (stream.codec_type === 'subtitle') {
      subtitles.push({
        index, codec, isDefault, forced: disposition?.forced === 1, supported: textCodecs.has(codec),
        language: label(tags?.language ?? tags?.LANGUAGE, 40),
        title: label(tags?.title ?? tags?.TITLE, 200),
      });
    }
  }
  return { subtitles, audio, video };
}

function subtitleArgs(index: number, input: string[], window?: SubtitleWindow) {
  const args = ['-nostdin'];
  if (window) {
    args.push('-nostats', '-stats_period', '0.05', '-progress', 'pipe:2');
    // Seeking to zero can skip the first mov_text cue in fragmented MP4s.
    if (window.start > 0) args.push('-ss', window.start.toFixed(3));
  }
  args.push(...input);
  // A subtitle-only -t keeps reading until the next subtitle packet, even across
  // very long gaps. Stream-copy video to the null muxer for a continuous clock.
  if (window) args.push('-map', '0:V:0', '-c:v', 'copy', '-f', 'null', '-');
  args.push('-map', `0:${index}`, '-an', '-vn', '-dn', '-map_metadata', '-1', '-c:s', 'srt');
  if (window) args.push('-t', window.duration.toFixed(3), '-output_ts_offset', window.start.toFixed(3), '-flush_packets', '1');
  return [...args, '-f', 'srt', 'pipe:1'];
}

async function readTracks(
  owner: WebContents, url: string, libraryId: number | null, signal: AbortSignal,
  index?: number, window?: SubtitleWindow,
) {
  signal.throwIfAborted();
  const executable = await (index === undefined ? resolveDesktopFfprobePath() : resolveDesktopFfmpegPath());
  if (!executable) throw new Error('Missing media executable');
  const input = await openVideoTrackInput(owner, url, libraryId, signal);
  try {
    input.signal.throwIfAborted();
    const args = [
      '-v', 'quiet', '-max_alloc', '67108864', '-max_streams', String(maxStreams),
      '-probesize', '1048576', '-analyzeduration', '2000000',
      ...(index === undefined
        ? ['-show_entries', probeFields, '-of', 'json', ...input.args]
        : subtitleArgs(index, input.args, window)),
    ];
    return await new Promise<string>((resolve, reject) => {
      let windowComplete = false;
      const child = execFile(executable, args, {
        env: { ...process.env, no_proxy: '127.0.0.1', NO_PROXY: '127.0.0.1' },
        signal: input.signal, killSignal: 'SIGKILL', windowsHide: true,
        timeout: index === undefined ? 30_000 : window ? 120_000 : 1_200_000,
        maxBuffer: index === undefined ? 1024 * 1024 : 8 * 1024 * 1024,
      }, (error, stdout) => {
        // Never forward execFile errors: they include command lines and private input URLs.
        if (input.signal.aborted || (error && !(windowComplete && error.signal === 'SIGKILL'))) {
          reject(new Error('Video track process failed'));
        } else resolve(stdout);
      });
      if (window && child.stderr) {
        // Allow packet reordering near a cut. The SRT output itself is trimmed by -t.
        const stopAt = (window.duration + 2) * 1_000_000;
        const progress = createInterface({ input: child.stderr });
        progress.once('error', () => {
          if (!child.killed) child.kill('SIGKILL');
        });
        progress.on('line', line => {
          if (line.startsWith('out_time_us=') && Number(line.slice(12)) >= stopAt && !child.killed) {
            windowComplete = child.kill('SIGKILL');
          }
        });
      }
    });
  } finally {
    input.release();
  }
}

export async function probeVideoTracks(
  owner: WebContents, url: string, libraryId: number | null, signal: AbortSignal,
): Promise<VideoTrackInfo> {
  try {
    return parseTracks(await readTracks(owner, url, libraryId, signal));
  } catch {
    signal.throwIfAborted();
    throw new Error('VIDEO_TRACK_PROBE_FAILED');
  }
}

export async function extractVideoSubtitle(
  owner: WebContents, url: string, libraryId: number | null, signal: AbortSignal, index: number, window?: SubtitleWindow,
): Promise<string> {
  if (!validIndex(index) || (window !== undefined && (!window || !Number.isFinite(window.start)
    || !Number.isFinite(window.duration) || window.start < 0 || window.start > 7 * 86_400
    || window.duration < 0.001 || window.duration > 600))) throw new Error('INVALID_SUBTITLE_REQUEST');
  try {
    const text = await readTracks(owner, url, libraryId, signal, index, window);
    // The viewer paints plain text. Strip common formatting emitted by the ASS-to-SRT encoder.
    return text.replace(/<\/?(?:b|i|u|s|font(?:\s[^<>\r\n]{0,512})?)>|\{\\[^{}\r\n]{0,512}\}/giu, '');
  } catch {
    signal.throwIfAborted();
    throw new Error('VIDEO_SUBTITLE_EXTRACTION_FAILED');
  }
}
