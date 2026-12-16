import { totalmem } from 'node:os'
import { automaticTransferBufferMiB, isTransferBufferMiB } from '../../../../src/shared/browser-transfer-buffer'

export const recommendedTransferBufferMiB = automaticTransferBufferMiB(totalmem())
let limitMiB = recommendedTransferBufferMiB
const listeners = new Set<() => void>()

export function getBrowserTransferBufferBytes() {
  return limitMiB * 1024 ** 2
}

export function onBrowserTransferBufferChange(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// All library windows share the current account's device-local preference.
export function setBrowserTransferBufferMiB(value: unknown) {
  if (value !== null && !isTransferBufferMiB(value)) throw new RangeError('INVALID_TRANSFER_BUFFER_LIMIT')
  const next = value ?? recommendedTransferBufferMiB
  if (next === limitMiB) return
  limitMiB = next
  for (const listener of listeners) listener()
}
