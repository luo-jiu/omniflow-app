import { execFile, spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { getDesktopFfmpegCandidates, getDesktopFfprobeCandidates } from '../platform/mediaExecutable'
import { promisify } from 'node:util'
import type { FfmpegRuntimeStatus } from '../../src/shared/media-ffmpeg'

export async function probeMediaExecutable(executable: string, binary: 'ffmpeg' | 'ffprobe') {
  try {
    await access(executable, constants.X_OK)
    const { stdout } = await promisify(execFile)(executable, ['-version'], { timeout: 4000, maxBuffer: 128 * 1024, windowsHide: true })
    const banner = /^(ffmpeg|ffprobe) version\s+(\S+)/im.exec(stdout)
    return banner?.[1].toLowerCase() === binary ? { path: executable, version: banner[2] } : null
  } catch {
    return null
  }
}

async function discoverBinary(candidates: string[], binary: 'ffmpeg' | 'ffprobe') {
  for (const candidate of candidates) {
    const result = await probeMediaExecutable(candidate, binary)
    if (result) return result
  }
  return null
}

export function discoverFfmpeg() {
  return discoverBinary(getDesktopFfmpegCandidates(), 'ffmpeg')
}

export function discoverFfprobe(options?: Parameters<typeof getDesktopFfprobeCandidates>[0]) {
  return discoverBinary(getDesktopFfprobeCandidates(options), 'ffprobe')
}

async function findHomebrew() {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return null
  for (const executable of ['/opt/homebrew/bin/brew', '/usr/local/bin/brew', '/home/linuxbrew/.linuxbrew/bin/brew']) {
    try {
      await access(executable, constants.X_OK)
      return executable
    } catch { /* Try the next standard prefix. */ }
  }
  return null
}

export function createFfmpegRuntime({
  discover = discoverFfmpeg,
  discoverProbe = discoverFfprobe,
  findManager = findHomebrew,
  installPackage = (brew: string) => new Promise<void>((resolve, reject) => {
    const child = spawn(brew, ['install', 'ffmpeg'], {
      stdio: 'ignore', timeout: 20 * 60_000,
      env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_INSTALL_UPGRADE: '1' },
    })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve() : reject(new Error('Homebrew installation failed')))
  }),
} = {}) {
  let installation: Promise<FfmpegRuntimeStatus> | null = null
  async function status(): Promise<FfmpegRuntimeStatus> {
    const [executable, ffprobe, manager] = await Promise.all([discover(), discoverProbe(), findManager()])
    return { executable, ffprobe, installer: manager ? 'homebrew' : 'download', installing: Boolean(installation) }
  }
  function install() {
    if (installation) return installation
    installation = (async () => {
      const current = await status()
      if (!current.executable || !current.ffprobe) {
        const manager = await findManager()
        if (!manager) throw new Error('Homebrew is unavailable')
        await installPackage(manager)
        const updated = await status()
        if (!updated.executable || !updated.ffprobe) throw new Error('FFmpeg tools not found after installation')
        return { ...updated, installing: false }
      }
      return { ...current, installing: false }
    })().finally(() => { installation = null })
    return installation
  }
  return { status, install }
}
