import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { onWorkspaceDocumentRelease, workspaceLibraryId } from '../../workspaceLibraryRoute'
import { defaultProcessingTaskRegistry } from './task-registry'
import type { WorkspaceMediaStart } from '../contracts/media-selection'

type MediaStart = { owner: WebContents; libraryId: number; key: string; release: () => void }
const pendingStarts = new Map<string, MediaStart>()

function startKey(operation: string, inputs: string[]) {
  if (typeof operation !== 'string' || operation.length > 32 || !Array.isArray(inputs) || !inputs.length
    || inputs.length > 2 || inputs.some(id => typeof id !== 'string' || !id || id.length > 4096)) throw new Error('INVALID_MEDIA_SELECTION')
  return JSON.stringify([operation, [...inputs].sort()])
}

/** Capture permission at the click, before checking the bucket or fetching a signed source URL. */
export function reserveWorkspaceMediaStart(owner: WebContents, intent: WorkspaceMediaStart) {
  if (!intent || workspaceLibraryId(owner.mainFrame.url) !== intent.libraryId || !intent.libraryId) throw new Error('INVALID_MEDIA_OWNER')
  const key = startKey(intent.operation, intent.inputs)
  const id = randomUUID()
  const release = () => { pendingStarts.delete(id); unsubscribe() }
  const unsubscribe = onWorkspaceDocumentRelease(owner, release, true)
  pendingStarts.set(id, { owner, libraryId: intent.libraryId, key, release })
  return id
}

export function releaseWorkspaceMediaStart(owner: WebContents, id: string) {
  const pending = pendingStarts.get(id)
  if (pending?.owner === owner) pending.release()
}

export function consumeWorkspaceMediaStart(owner: WebContents, id: string | undefined, operation: string, inputs: string[]) {
  if (id === undefined) return undefined
  const pending = pendingStarts.get(id)
  if (pending?.owner !== owner || pending.key !== startKey(operation, inputs)) throw new Error('INVALID_MEDIA_OWNER')
  pending.release()
  return pending.libraryId
}

/** The foreground route authorizes starting a job. Its original owner retains the job until release. */
export async function runWorkspaceMediaTask<Result>(
  owner: WebContents,
  operation: (signal: AbortSignal, taskId: string) => Promise<Result>,
  tabId?: string,
  libraryId = workspaceLibraryId(owner.mainFrame.url),
) {
  if (!libraryId) throw new Error('INVALID_MEDIA_OWNER')
  const requestId = randomUUID()
  const unsubscribe = onWorkspaceDocumentRelease(owner, () => {
    void defaultProcessingTaskRegistry.cancel({ requestId })
  }, true)
  try {
    return await defaultProcessingTaskRegistry.run({
      kind: 'workspace-media', requestId, workspaceId: owner.id, libraryId, tabId,
    }, operation)
  } finally {
    unsubscribe()
  }
}

export function cancelWorkspaceMediaTasks(scope: { owner?: WebContents; libraryId?: number }) {
  for (const pending of pendingStarts.values()) {
    if ((!scope.owner || pending.owner === scope.owner) && (!scope.libraryId || pending.libraryId === scope.libraryId)) pending.release()
  }
  return defaultProcessingTaskRegistry.cancel({ kind: 'workspace-media', workspaceId: scope.owner?.id, libraryId: scope.libraryId })
}
