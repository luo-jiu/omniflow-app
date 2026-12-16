import { spawn } from 'node:child_process'
import type { Writable } from 'node:stream'

import { terminateDesktopProcessTree } from '../../../platform/processTree'
import { HlsStagingRequired } from './hls-stream-fallback'
import type { HlsInputFormat } from './hls-stream-input'

export type HlsPipeInput = {
  format: HlsInputFormat
  pump: (write: (bytes: Buffer) => Promise<void>, heartbeat: () => void) => Promise<void>
}

function command(inputs: HlsPipeInput[]) {
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', '-abort_on', 'empty_output_stream']
  inputs.forEach(({ format }, index) => {
    args.push(
      '-protocol_whitelist', 'pipe', '-f', format,
      '-probesize', '1048576', '-analyzeduration', '2000000', '-i', index ? 'pipe:3' : 'pipe:0',
    )
  })
  if (inputs.length === 2) args.push('-map', '0:v:0', '-map', '1:a:0')
  else args.push('-map', '0:v:0?', '-map', '0:a:0?')
  args.push('-map_metadata', '-1', '-map_chapters', '-1', '-c', 'copy')
  if (inputs[inputs.length - 1].format !== 'mov') args.push('-bsf:a', 'aac_adtstoasc')
  args.push(
    '-movflags', '+frag_keyframe+delay_moov+default_base_moof', '-frag_duration', '2000000',
    '-frag_size', '4194304', '-max_interleave_delta', '1000000', '-f', 'mp4', 'pipe:1',
  )
  return args
}

function ffmpegFailure() { return new HlsStagingRequired('HLS_STREAM_FFMPEG_FAILED') }

/** Only validated binary bytes enter this process. Its arguments contain no URLs, credentials or keys. */
export async function remuxHlsPipes(
  ffmpegPath: string,
  inputs: HlsPipeInput[],
  emit: (bytes: Uint8Array) => Promise<void>,
  signal: AbortSignal,
  stop: (error: Error) => void,
) {
  signal.throwIfAborted()
  const child = spawn(ffmpegPath, command(inputs), {
    detached: process.platform !== 'win32',
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe', inputs.length === 2 ? 'pipe' : 'ignore'],
    windowsHide: true,
  })
  const pipes: Writable[] = [child.stdin!]
  if (inputs.length === 2) pipes.push(child.stdio[3] as Writable)
  let killTimer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let blocked = false
  let received = false
  let exited = false
  function touch() {
    if (blocked || signal.aborted) return
    if (idleTimer) {
      idleTimer.refresh()
      return
    }
    idleTimer = setTimeout(() => stop(new Error('HLS_STREAM_TIMEOUT')), 90_000)
    idleTimer.unref()
  }
  function abort() {
    for (const pipe of pipes) pipe.destroy()
    child.stdout?.destroy()
    if (exited || !child.pid) return
    terminateDesktopProcessTree(child, { environment: process.env, force: false })
    killTimer = setTimeout(() => {
      if (!exited) terminateDesktopProcessTree(child, { environment: process.env, force: true })
    }, 1_500)
    killTimer.unref()
  }
  const closed = new Promise<void>(resolve => {
    // The binary can finish writing a valid-looking MP4 before detecting a packetless stream.
    // Retain only enough text to match the diagnostic across stderr chunks.
    const diagnostic = 'empty output stream'
    let tail = ''
    let emptyStream = false
    child.stderr!.on('data', (chunk: Buffer) => {
      const message = tail + chunk.toString()
      if (message.toLowerCase().includes(diagnostic)) emptyStream = true
      tail = message.slice(1 - diagnostic.length)
    })
    child.on('error', () => stop(new Error('HLS_STREAM_FFMPEG_FAILED')))
    child.once('exit', () => { exited = true })
    child.once('close', code => {
      if (code !== 0) stop(emptyStream ? new Error('HLS_INCOMPLETE') : ffmpegFailure())
      resolve()
    })
  })
  signal.addEventListener('abort', abort, { once: true })
  touch()

  async function feed(input: HlsPipeInput, i: number) {
    const pipe = pipes[i]
    pipe.on('error', () => stop(ffmpegFailure()))
    await input.pump(async bytes => {
      signal.throwIfAborted()
      // A write callback, not just the drain threshold, releases the reusable fragment slot.
      await new Promise<void>((resolve, reject) => {
        pipe.write(bytes, error => error ? reject(ffmpegFailure()) : resolve())
      })
      touch()
    }, touch)
    pipe.end()
  }
  async function output() {
    for await (const bytes of child.stdout!) {
      signal.throwIfAborted()
      received = true
      // No process timeout while the uploader explicitly holds back the next read.
      blocked = true
      clearTimeout(idleTimer)
      idleTimer = undefined
      await emit(bytes)
      blocked = false
      touch()
    }
  }
  const jobs = [...inputs.map(feed), output(), closed]
  try {
    await Promise.all(jobs)
    signal.throwIfAborted()
    if (!received) throw ffmpegFailure()
  } catch (error) {
    stop(error instanceof Error ? error : ffmpegFailure())
    await Promise.allSettled(jobs)
    signal.throwIfAborted()
    throw error
  } finally {
    clearTimeout(idleTimer)
    clearTimeout(killTimer)
    signal.removeEventListener('abort', abort)
  }
}
