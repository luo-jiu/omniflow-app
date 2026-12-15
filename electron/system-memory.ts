type MemorySample = Pick<Electron.SystemMemoryInfo, 'total' | 'free'> &
  Partial<Pick<Electron.SystemMemoryInfo, 'purgeable' | 'available'>>;

export function privateMemoryBytes(privateKiB: unknown): number | null {
  if (typeof privateKiB !== 'number' || !Number.isSafeInteger(privateKiB) || privateKiB <= 0) return null;
  const bytes = privateKiB * 1024;
  return Number.isSafeInteger(bytes) ? bytes : null;
}

// Electron reports KiB. A low free counter alone can just mean a healthy filesystem cache.
export function lowAvailableMemory(sample: MemorySample, platform: string): boolean {
  const { total, free, available, purgeable } = sample;
  if (!Number.isSafeInteger(total) || total <= 0) return false;
  const valid = (amount?: number): amount is number =>
    amount !== undefined && Number.isSafeInteger(amount) && amount >= 0 && amount <= total;
  let headroom: number;
  if (platform === 'linux' && valid(available)) headroom = available;
  else if (platform === 'darwin' && valid(free) && valid(purgeable)) headroom = free + purgeable;
  else if (platform === 'win32' && valid(free)) headroom = free;
  else return false;
  return headroom < Math.min(total * 0.05, 1024 * 1024);
}

export function isSystemMemoryLow() {
  try { return lowAvailableMemory(process.getSystemMemoryInfo(), process.platform); }
  catch { return false; }
}
