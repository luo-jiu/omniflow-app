import { lstat, mkdtemp, readdir, rm } from 'node:fs/promises'
import path from 'node:path'

const releasedDirectories = new Set<string>()

/** The owner PID is recorded atomically in the name when mkdtemp creates the directory. */
export async function createOwnedTempDirectory(root: string, prefix: string) {
  const directory = await mkdtemp(path.join(root, `${prefix}${process.pid}-`))
  releasedDirectories.delete(path.resolve(directory))
  return directory
}

/** Called after the last consumer has released its files. A failed unlink can be retried in Settings. */
export async function releaseOwnedTempDirectory(directory: string) {
  const key = path.resolve(directory)
  try {
    await rm(key, { recursive: true, force: true, maxRetries: 3 })
    releasedDirectories.delete(key)
  } catch (error) {
    releasedDirectories.add(key)
    throw error
  }
}

function ownerHasExited(pid: number) {
  if (pid === process.pid || !Number.isSafeInteger(pid) || pid > 0x7fffffff) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    // A reused PID or permission error is ambiguous. Leave this owner's files alone.
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

export function isOrphanedTempDirectory(name: string, prefixes: readonly string[], root?: string) {
  const prefix = prefixes.find(value => name.startsWith(value))
  const match = prefix && /^([1-9]\d{0,9})-[a-zA-Z0-9]{6}$/.exec(name.slice(prefix.length))
  if (!match) return false
  const pid = Number(match[1])
  return pid === process.pid
    ? Boolean(root && releasedDirectories.has(path.resolve(root, name)))
    : ownerHasExited(pid)
}

export async function sweepOrphanedTempDirectories(root: string, prefixes: readonly string[]): Promise<number> {
  const inspect = (directory: string) => lstat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!(await inspect(root))?.isDirectory()) return 0
  const entries = await readdir(root, { withFileTypes: true })
  const uid = process.getuid?.()
  let removed = 0
  await Promise.all(entries.filter(entry => entry.isDirectory() && isOrphanedTempDirectory(entry.name, prefixes, root)).map(async entry => {
    const directory = path.join(root, entry.name)
    const metadata = await inspect(directory)
    if (!metadata?.isDirectory() || (uid !== undefined && uid !== metadata.uid)) return
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
    releasedDirectories.delete(path.resolve(directory))
    removed++
  }))
  return removed
}
