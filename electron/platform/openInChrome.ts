import { execFile, spawn } from 'node:child_process'
import { win32 } from 'node:path'

export type ChromeOpenResult = 'opened' | 'invalid-url' | 'chrome-unavailable' | 'launch-failed'

function openMacChrome(url: string): Promise<ChromeOpenResult> {
  return new Promise(resolve => {
    execFile('/usr/bin/open', ['-b', 'com.google.Chrome', url], { timeout: 5000 }, (error, _stdout, stderr) => {
      if (!error) return resolve('opened')
      const missing = /LSCopyApplicationURLsForBundleIdentifier|kLSApplicationNotFoundErr|-10814/.test(stderr)
      resolve(missing ? 'chrome-unavailable' : 'launch-failed')
    })
  })
}

function chromeExecutables(platform: NodeJS.Platform): string[] {
  if (platform === 'linux') {
    return ['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/opt/google/chrome/google-chrome']
  }
  if (platform !== 'win32') return []
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
  return [...new Set(roots.flatMap(root =>
    root && /^[A-Za-z]:[\\/]/.test(root) ? [win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')] : [],
  ))]
}

function launchChrome(executable: string, url: string): Promise<ChromeOpenResult> {
  return new Promise(resolve => {
    const child = spawn(executable, [url], { shell: false, detached: true, stdio: 'ignore' })
    child.once('error', (error: NodeJS.ErrnoException) => {
      resolve(error.code === 'ENOENT' ? 'chrome-unavailable' : 'launch-failed')
    })
    child.once('spawn', () => {
      child.unref()
      resolve('opened')
    })
  })
}

/** Called by the main process only after the user confirms the initiating site's URL. */
export async function openEmbeddedBrowserSiteInChrome(
  sourceUrl: string, platform: NodeJS.Platform = process.platform,
): Promise<ChromeOpenResult> {
  let url: URL
  try {
    url = new URL(sourceUrl)
  } catch {
    return 'invalid-url'
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return 'invalid-url'

  try {
    if (platform === 'darwin') return await openMacChrome(url.href)
    for (const executable of chromeExecutables(platform)) {
      const result = await launchChrome(executable, url.href)
      if (result !== 'chrome-unavailable') return result
    }
    return 'chrome-unavailable'
  } catch {
    return 'launch-failed'
  }
}
