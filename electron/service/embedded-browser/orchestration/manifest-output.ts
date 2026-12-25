import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import type { StagedOutputLeaseStore } from '../processing/staged-output-lease'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'

// Read the active capture at the point of authority checks, including later preview reads.
export type ManifestHost = {
  capture: () => Pick<EmbeddedBrowserCaptureRuntime, 'access' | 'getSnapshot' | 'resolvePageResourceKey' | 'resolveResourceIdByUrl'> | null
  capturedFetch: (tabId: string, resourceId?: string, preview?: boolean) => EmbeddedBrowserFragmentFetch
  getStore: () => StagedOutputLeaseStore
  resolvePath: (tabId: string, payload: {
    defaultFileName: string
    filters?: Array<{ extensions: string[]; name: string }>
    outputDirectoryPath?: string
    useSystemSaveDialog?: boolean
  }) => Promise<string | null>
  sendTaskEvent: (tabId: string, channel: string, payload: { requestId?: string; tabId: string }) => void
}

export function resolveManifestPath(
  host: ManifestHost,
  tabId: string,
  payload: { outputDirectoryPath?: string; useSystemSaveDialog?: boolean },
  defaultFileName: string,
  filter: { extensions: string[]; name: string },
) {
  return host.resolvePath(tabId, {
    defaultFileName,
    filters: [filter],
    outputDirectoryPath: payload.outputDirectoryPath,
    useSystemSaveDialog: payload.useSystemSaveDialog,
  })
}

const purpose = {
  'hls-plan': 'hls-plan-download',
  'hls-plan-retry': 'hls-plan-retry',
  'hls-live': 'hls-live-recording',
  'dash-plan': 'mpd-plan-download',
  'dash-live': 'mpd-live-recording',
} as const

export function publishManifestOutput(
  host: ManifestHost,
  task: keyof typeof purpose,
  targetPath: string,
  uniqueName: boolean | undefined,
  write: (stagedPath: string) => Promise<void>,
) {
  return publishStagedOutput({
    fileName: path.basename(targetPath),
    mimeType: 'video/mp4',
    ownerTaskId: `${task}-output-${randomUUID()}`,
    purpose: purpose[task],
    ...(uniqueName === undefined ? {} : { uniqueName }),
    store: host.getStore(),
    targetPath,
    write,
  })
}
