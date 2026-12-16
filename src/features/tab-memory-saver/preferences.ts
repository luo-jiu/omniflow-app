import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { isTransferBufferMiB, isHlsSaveMode, type HlsSaveMode } from '@/shared/browser-transfer-buffer';
import {
  DEFAULT_MEMORY_SAVER_MODE, isMemorySaverMode, parseBrowserMemorySaverSettings,
  type BrowserMemorySaverSettings, type MemorySaverMode,
} from '@/shared/tab-memory-saver';

type PreferenceScope = 'files' | 'browser' | 'browser-transfer' | 'browser-hls';

function useDevicePreferenceStore(scope: PreferenceScope) {
  const { user } = useAuth();
  const id = Number(user?.id);
  const key = Number.isSafeInteger(id) && id > 0 ? `omniflow:memory-saver:v1:${scope}:user:${id}` : null;
  const changeEvent = `omniflow:tab-memory-saver-changed:${scope}`;
  const read = useCallback(() => {
    if (!key) return '';
    try { return localStorage.getItem(key); } catch { return ''; }
  }, [key]);
  const subscribe = useCallback((listener: () => void) => {
    if (!key || typeof window === 'undefined') return () => {};
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === key) listener();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(changeEvent, listener);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(changeEvent, listener);
    };
  }, [key, changeEvent]);
  const save = useCallback((value: string) => {
    if (!key) return false;
    try {
      localStorage.setItem(key, value);
      window.dispatchEvent(new Event(changeEvent));
      return true;
    } catch { return false; }
  }, [key, changeEvent]);
  return { subscribe, read, save };
}

function useDevicePreference(scope: PreferenceScope) {
  const { subscribe, read, save } = useDevicePreferenceStore(scope);
  const raw = useSyncExternalStore(subscribe, read, read);
  return { raw, read, save };
}

export function useHlsSaveMode() {
  const { raw, save } = useDevicePreference('browser-hls');
  return {
    mode: isHlsSaveMode(raw) ? raw : 'auto' as const,
    setMode: (mode: HlsSaveMode) => isHlsSaveMode(mode) && save(mode),
  };
}

export function useBrowserTransferBufferStore() {
  const { read, subscribe, save } = useDevicePreferenceStore('browser-transfer');
  const readLimitMiB = useCallback(() => {
    const raw = read();
    const value = Number(raw);
    return isTransferBufferMiB(value) && String(value) === raw ? value : null;
  }, [read]);
  return {
    readLimitMiB, subscribe,
    setLimitMiB: (value: number | null) => (value === null || isTransferBufferMiB(value)) && save(String(value ?? 'auto')),
  };
}

export function useFileMemorySaver() {
  const { raw, save } = useDevicePreference('files');
  return {
    mode: isMemorySaverMode(raw) ? raw : DEFAULT_MEMORY_SAVER_MODE,
    setMode: (mode: MemorySaverMode) => save(mode),
  };
}

function parseStoredBrowserSettings(raw: string | null): BrowserMemorySaverSettings {
  if (raw === null) return { mode: DEFAULT_MEMORY_SAVER_MODE, keepActiveSites: [] };
  try {
    const settings = parseBrowserMemorySaverSettings(JSON.parse(raw));
    if (settings) return settings;
  } catch { /* A damaged site list cannot safely enable automatic page reloads. */ }
  return { mode: 'off', keepActiveSites: [] };
}

export function useBrowserMemorySaver() {
  const { raw, read, save } = useDevicePreference('browser');
  const settings = useMemo(() => parseStoredBrowserSettings(raw), [raw]);
  const update = useCallback((change: (current: BrowserMemorySaverSettings) => BrowserMemorySaverSettings) => {
    const next = parseBrowserMemorySaverSettings(change(parseStoredBrowserSettings(read())));
    return next !== null && save(JSON.stringify(next));
  }, [read, save]);
  return { settings, update };
}
