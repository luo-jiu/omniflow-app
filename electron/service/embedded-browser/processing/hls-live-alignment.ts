import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { HlsLiveTaskStopResult } from './hls-live-task'

// Allow a few frames of encoder lead-in or AAC priming. A different live window must never be silently shifted.
const EDGE_TOLERANCE = 0.25
type MediaWindow = { start: number; end: number }
type TimedRecording = Pick<HlsLiveTaskStopResult, 'durationSeconds' | 'continuousTimeline' | 'programStartSeconds'>

export function alignHlsLiveTracks(video: TimedRecording, audio: TimedRecording, videoWindow: MediaWindow, audioWindow: MediaWindow) {
  if (!video.continuousTimeline || !audio.continuousTimeline) throw new Error('HLS_LIVE_ALIGNMENT')
  const offset = audioWindow.start - videoWindow.start
  const errorsInSeconds = [
    offset,
    audioWindow.end - videoWindow.end,
    videoWindow.end - videoWindow.start - video.durationSeconds,
    audioWindow.end - audioWindow.start - audio.durationSeconds,
  ]
  if (errorsInSeconds.some(delta => !Number.isFinite(delta) || Math.abs(delta) > EDGE_TOLERANCE)) {
    throw new Error('HLS_LIVE_ALIGNMENT')
  }
  if (video.programStartSeconds !== undefined && audio.programStartSeconds !== undefined) {
    const clockOffset = audio.programStartSeconds - video.programStartSeconds
    if (Math.abs(clockOffset - offset) > EDGE_TOLERANCE || Math.abs(clockOffset) > EDGE_TOLERANCE) throw new Error('HLS_LIVE_ALIGNMENT')
  }
  return { audioOffset: Math.max(0, offset), videoOffset: Math.max(0, -offset) }
}

/** Read packet times incrementally so long recordings never accumulate a packet list in memory. */
export async function probeHlsLiveTrack(ffprobePath: string, file: string, stream: 'v' | 'a', signal: AbortSignal): Promise<MediaWindow> {
  signal.throwIfAborted()
  const child = spawn(ffprobePath, [
    '-v', 'error', '-protocol_whitelist', 'file,crypto,data', '-allowed_extensions', 'ALL', '-select_streams', stream + ':0',
    '-show_entries', 'packet=pts_time,dts_time,duration_time', '-of', 'compact=p=0:nk=0', file,
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, signal })
  let malformed = false
  let start = Infinity
  let end = -Infinity
  let previousDts = NaN
  let frameStep = 0
  let latestPts = -Infinity
  let latestDuration = 0
  child.stderr.on('data', chunk => { if (String(chunk).trim()) malformed = true })
  const lines = createInterface({ input: child.stdout })
  lines.on('line', line => {
    if (!line.startsWith('pts_time=')) return
    const fields = line.split('|')
    const pts = Number(fields[0].slice('pts_time='.length))
    const dts = Number(fields[1]?.slice('dts_time='.length))
    const duration = Number.parseFloat(fields[2]?.slice('duration_time='.length) || '')
    if (!Number.isFinite(pts)) {
      malformed = true
      return
    }
    const step = dts - previousDts
    if (Number.isFinite(step) && (step < -0.001 || (frameStep > 0 && step > Math.max(EDGE_TOLERANCE, frameStep * 3)))) malformed = true
    if (step > 0 && !frameStep) frameStep = step
    previousDts = dts
    start = Math.min(start, pts)
    end = Math.max(end, pts + (duration > 0 ? duration : 0))
    if (pts > latestPts) {
      latestPts = pts
      latestDuration = duration
    }
  })
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })
  signal.throwIfAborted()
  if (code !== 0 || malformed || !Number.isFinite(start)) throw new Error('HLS_LIVE_ALIGNMENT')
  return { start, end: Math.max(end, latestPts + (latestDuration > 0 ? latestDuration : frameStep)) }
}
