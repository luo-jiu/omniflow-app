import { lstat, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { runtimeLogger } from '../runtimeLogger'
import { downloadUrlToFile } from './fileTransfer'
import { publishNewOutput } from './publish-new-output'

function relativeSegments(relativePath: string) {
  const parts = relativePath.split(/[\\/]/).filter(Boolean)
  if (path.win32.isAbsolute(relativePath) || relativePath.includes('\0') || relativePath.includes(':')
    || parts.some(part => /^[. ]+$/.test(part))) {
    throw new Error('Invalid relative download path')
  }
  return parts
}

// The picker may return a volume root or an alias. Only the chosen root can
// follow links. Walk its children one at a time before creating anything below.
async function directoryUnderRoot(root: string, parts: string[]) {
  if (!path.isAbsolute(root) || !(await stat(root)).isDirectory()) throw new Error('Invalid download directory')
  let directory = root
  for (const part of parts) {
    directory = path.join(directory, part)
    try {
      await mkdir(directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await lstat(directory)).isDirectory()) throw error
    }
  }
  return directory
}

export async function ensureDownloadDirectory(root: string, relativePath: string) {
  return directoryUnderRoot(root, relativeSegments(relativePath))
}

export async function downloadToDesktopPath(url: string, root: string, relativePath: string, headers: Record<string, string> = {}) {
  const parts = relativeSegments(relativePath)
  const name = parts.pop()
  if (!name) throw new Error('Missing download file name')
  await directoryUnderRoot(root, parts)

  // The stream owns only its private payload, including on failure. Recheck
  // the destination after the network wait, then publish without replacing.
  const staging = await mkdtemp(path.join(root, '.omniflow-download-'))
  try {
    const payload = path.join(staging, 'payload')
    await downloadUrlToFile(url, payload, headers)
    const directory = await directoryUnderRoot(root, parts)
    return await publishNewOutput(payload, path.join(directory, name))
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(error => {
      runtimeLogger.warn('Download staging cleanup failed', (error as NodeJS.ErrnoException).code)
    })
  }
}
