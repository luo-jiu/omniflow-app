import { constants } from 'node:fs'
import { copyFile, link, mkdir } from 'node:fs/promises'
import path from 'node:path'

/** A folder selection permits a new file only. EEXIST wins even when another
 * task or application publishes between candidate selection and the write. */
export async function publishNewOutput(sourcePath: string, targetPath: string) {
  const { dir, name, ext } = path.parse(targetPath)
  await mkdir(dir, { recursive: true })
  let useCopy = false
  for (let index = 0; ; index++) {
    const candidate = index ? path.join(dir, name + ' (' + index + ')' + ext) : targetPath
    try {
      if (!useCopy) {
        try {
          await link(sourcePath, candidate)
          return candidate
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (!code || !['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EMLINK', 'ENOSYS'].includes(code)) throw error
          useCopy = true
        }
      }
      await copyFile(sourcePath, candidate, constants.COPYFILE_EXCL)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}
