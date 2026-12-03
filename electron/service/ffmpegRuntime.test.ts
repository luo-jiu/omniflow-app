import { describe, expect, it, vi } from 'vitest'
import { createFfmpegRuntime, probeMediaExecutable } from './ffmpegRuntime'

const executable = { path: '/opt/homebrew/bin/ffmpeg', version: '7.1' }
const findManager = async () => '/opt/homebrew/bin/brew'

describe('FFmpeg discovery and installation', () => {
  it('does not accept a different executable as FFmpeg', async () => {
    expect(await probeMediaExecutable(process.execPath, 'ffmpeg')).toBeNull()
  })

  it('shares an installation across windows and verifies the newly installed executable', async () => {
    let ready = false
    let resolveInstall!: () => void
    const installPackage = vi.fn(async () => {
      await new Promise<void>(resolve => { resolveInstall = resolve })
      ready = true
    })
    const discover = async () => ready ? executable : null
    const runtime = createFfmpegRuntime({ discover, discoverProbe: discover, findManager, installPackage })
    const first = runtime.install()
    expect(runtime.install()).toBe(first)
    await vi.waitFor(() => expect(installPackage).toHaveBeenCalledWith('/opt/homebrew/bin/brew'))
    expect((await runtime.status()).installing).toBe(true)
    resolveInstall()
    expect(await first).toEqual({ executable, ffprobe: executable, installer: 'homebrew', installing: false })
    await runtime.install()
    expect(installPackage).toHaveBeenCalledTimes(1)
  })

  it('retains retry and download choices when an installation fails verification', async () => {
    const runtime = createFfmpegRuntime({ discover: async () => null, discoverProbe: async () => null, findManager, installPackage: async () => {} })
    await expect(runtime.install()).rejects.toThrow('not found')
    expect((await runtime.status()).installing).toBe(false)
    expect((await createFfmpegRuntime({ discover: async () => null, discoverProbe: async () => null, findManager: async () => null }).status()).installer).toBe('download')
  })

  it('offers installation when a standalone FFmpeg binary is missing its companion probe', async () => {
    const probe = { path: '/opt/homebrew/bin/ffprobe', version: '7.1' }
    let installed = false
    const runtime = createFfmpegRuntime({ discover: async () => executable, discoverProbe: async () => installed ? probe : null,
      findManager, installPackage: async () => { installed = true } })
    expect((await runtime.status()).ffprobe).toBeNull()
    expect((await runtime.install()).ffprobe).toEqual(probe)
  })
})
