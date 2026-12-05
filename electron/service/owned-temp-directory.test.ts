import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { createOwnedTempDirectory, isOrphanedTempDirectory, releaseOwnedTempDirectory, sweepOrphanedTempDirectories } from './owned-temp-directory'

vi.mock('node:fs/promises', async load => {
  const real = await load<typeof import('node:fs/promises')>()
  return { ...real, rm: vi.fn(real.rm) }
})

it('reclaims the killed writer’s files on restart while preserving live, legacy and unrelated paths', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'omniflow-owned-temp-test-'))
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'], { stdio: 'ignore' })
  const exited = once(child, 'exit')
  try {
    await once(child, 'spawn')
    const prefix = 'omniflow-buffer-track-'
    const live = path.basename(await createOwnedTempDirectory(root, prefix))
    const interrupted = path.basename(await mkdtemp(path.join(root, `${prefix}${child.pid}-`)))
    const legacy = prefix + 'aBc123'
    const unrelated = `unrelated-${child.pid}-aBc123`
    const symlinkName = `${prefix}${child.pid}-abc456`
    await mkdir(path.join(root, legacy))
    await mkdir(path.join(root, unrelated))
    await writeFile(path.join(root, interrupted, 'track.bin'), 'video bytes')
    await symlink(path.join(root, unrelated), path.join(root, symlinkName), 'junction')
    expect(await sweepOrphanedTempDirectories(root, [prefix])).toBe(0)
    child.kill('SIGKILL')
    await exited
    expect(await sweepOrphanedTempDirectories(root, [prefix])).toBe(1)
    expect((await readdir(root)).sort()).toEqual([live, legacy, unrelated, symlinkName].sort())
    expect(await sweepOrphanedTempDirectories(root, [prefix])).toBe(0)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
    await rm(root, { recursive: true, force: true })
  }
})

it('treats malformed, unowned and current-PID directories as ineligible', () => {
  for (const name of ['job-0-abc123', 'job-9999999999-abc123', 'job-abc123', `job-${process.pid}-abc123`]) {
    expect(isOrphanedTempDirectory(name, ['job-'])).toBe(false)
  }
})

it('makes a failed removal retryable without exposing another live directory of the same PID', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'omniflow-owned-temp-test-'))
  const prefixes = ['job-']
  try {
    const live = await createOwnedTempDirectory(root, prefixes[0])
    const released = await createOwnedTempDirectory(root, prefixes[0])
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }))
    await expect(releaseOwnedTempDirectory(released)).rejects.toMatchObject({ code: 'EBUSY' })
    expect(isOrphanedTempDirectory(path.basename(released), prefixes, root)).toBe(true)
    expect(isOrphanedTempDirectory(path.basename(live), prefixes, root)).toBe(false)
    expect(await sweepOrphanedTempDirectories(root, prefixes)).toBe(1)
    expect(await readdir(root)).toEqual([path.basename(live)])
    expect(isOrphanedTempDirectory(path.basename(released), prefixes, root)).toBe(false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
