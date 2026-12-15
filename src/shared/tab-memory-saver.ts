export const MEMORY_SAVER_MODES = ['off', 'moderate', 'balanced', 'maximum'] as const;
export type MemorySaverMode = typeof MEMORY_SAVER_MODES[number];
export type MemorySaverLevel = Exclude<MemorySaverMode, 'off'>;
export const DEFAULT_MEMORY_SAVER_MODE: MemorySaverLevel = 'balanced';

export function isMemorySaverMode(value: unknown): value is MemorySaverMode {
  return MEMORY_SAVER_MODES.some(mode => mode === value);
}

// File viewers rebuild from local snapshots. A web page may need a network request.
const IDLE_MINUTES = {
  files: { moderate: 30, balanced: 10, maximum: 2 },
  browser: { moderate: 120, balanced: 45, maximum: 10 },
} as const;

export const MEMORY_CHECK_INTERVAL_MS = 30_000;

export function idleDelayMs(scope: keyof typeof IDLE_MINUTES, level: MemorySaverLevel, lowMemory: boolean) {
  const normal = IDLE_MINUTES[scope][level] * 60_000;
  return lowMemory ? Math.max(MEMORY_CHECK_INTERVAL_MS, normal / 10) : normal;
}

export interface BrowserMemorySaverSettings {
  mode: MemorySaverMode;
  keepActiveSites: readonly string[];
}

export const MAX_ACTIVE_SITES = 100;

// Use canonical hostnames only. Paths, credentials and search terms never enter preferences.
export function resolveSiteHost(value: string): string | null {
  const input = value.trim();
  if (!input || input.length > 2048 || /[\s\\*]/.test(input)
    || input.startsWith('/') || (/^https?:/i.test(input) && !/^https?:\/\/[^/]/i.test(input))) return null;
  try {
    const url = new URL(input.includes('://') ? input : 'https://' + input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.replace(/\.$/, '');
    if (host[0] === '[') return host; // URL has validated the IPv6 literal.
    if (!host || host.length > 253 || host.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return null;
    return host;
  } catch { return null; }
}

export function isKeptActiveHost(host: string, sites: readonly string[]): boolean {
  return sites.some(site => host === site || host.endsWith('.' + site));
}

export function parseBrowserMemorySaverSettings(raw: unknown): BrowserMemorySaverSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const { mode, keepActiveSites } = raw as Partial<BrowserMemorySaverSettings>;
  if (!isMemorySaverMode(mode) || !Array.isArray(keepActiveSites) || keepActiveSites.length > MAX_ACTIVE_SITES
    || !keepActiveSites.every(site => typeof site === 'string' && resolveSiteHost(site) === site)) return null;
  return { mode, keepActiveSites: [...new Set<string>(keepActiveSites)] };
}
