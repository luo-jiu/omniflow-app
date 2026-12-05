import type { MessageKey } from '@/shared/i18n'

const stateLabels: Record<string, MessageKey | undefined> = {
  0: 'capture.downloads.waiting',
  1: 'capture.downloads.downloading',
  2: 'capture.downloads.done',
  3: 'capture.downloads.failed',
  4: 'capture.downloads.retrying',
}

export function hlsFragmentStateLabel(state: string | undefined, taskFailed: boolean) {
  if (!state) return undefined
  if (taskFailed && ['0', '1', '4'].includes(state)) return 'capture.downloads.skipped'
  return stateLabels[state]
}
