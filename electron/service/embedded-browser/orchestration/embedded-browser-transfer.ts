import { defaultProcessingTaskRegistry } from '../processing/task-registry'

export function createEmbeddedBrowserAbortError() {
  const error = new Error('embedded browser output delivery aborted')
  error.name = 'AbortError'
  return error
}

export function isEmbeddedBrowserAbortError(error: unknown) {
  return error instanceof Error && error.name === 'AbortError'
}

export function runRegisteredEmbeddedBrowserTransfer<Result>(
  tabId: string,
  operation: (signal: AbortSignal, taskId: string) => Promise<Result>,
  kind = 'streaming-transfer',
  requestId?: string,
) {
  return defaultProcessingTaskRegistry.run({ kind, tabId, requestId }, operation)
}
