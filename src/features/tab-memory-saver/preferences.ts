import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '@/hooks/useAuth';
import {
  DEFAULT_MEMORY_SAVER_MODE, isMemorySaverMode, parseBrowserMemorySaverSettings,
  type BrowserMemorySaverSettings, type MemorySaverMode,
} from '@/shared/tab-memory-saver';

const changeEvent = 'omniflow:tab-memory-saver-changed';

function useDevicePreference(scope: 'files' | 'browser') {
  const { user } = useAuth();
  const id = Number(user?.id);
  const key = Number.isSafeInteger(id) && id > 0 ? `omniflow:memory-saver:v1:${scope}:user:${id}` : null;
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
  }, [key]);
  const raw = useSyncExternalStore(subscribe, read, read);
  const save = useCallback((value: string) => {
    if (!key) return false;
    try {
      localStorage.setItem(key, value);
      window.dispatchEvent(new Event(changeEvent));
      return true;
    } catch { return false; }
  }, [key]);
  return { raw, read, save };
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
