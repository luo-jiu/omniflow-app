export const TRANSFER_BUFFER_MIN_MIB = 64;
export const TRANSFER_BUFFER_MAX_MIB = 512;
export const TRANSFER_BUFFER_STEP_MIB = 16;

export function isTransferBufferMiB(value: unknown): value is number {
  return typeof value === 'number' && value >= TRANSFER_BUFFER_MIN_MIB && value <= TRANSFER_BUFFER_MAX_MIB
    && value % TRANSFER_BUFFER_STEP_MIB === 0;
}

// Physical memory sets a stable ceiling. The scheduler can lend less under pressure.
export function automaticTransferBufferMiB(totalBytes: number): number {
  if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) return TRANSFER_BUFFER_MIN_MIB;
  const steps = Math.round(totalBytes / 128 / 1024 ** 2 / TRANSFER_BUFFER_STEP_MIB);
  return Math.min(TRANSFER_BUFFER_MAX_MIB, Math.max(TRANSFER_BUFFER_MIN_MIB, steps * TRANSFER_BUFFER_STEP_MIB));
}

export const HLS_SAVE_MODES = ['auto', 'stream', 'compatible'] as const;
export type HlsSaveMode = typeof HLS_SAVE_MODES[number];

export function isHlsSaveMode(value: unknown): value is HlsSaveMode {
  return HLS_SAVE_MODES.some(option => value === option);
}
