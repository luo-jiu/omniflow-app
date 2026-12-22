import { useCallback, useEffect, useState } from 'react';
import type { ListGridMode } from './list-grid-switch';

function readMode(key: string, fallback: ListGridMode) {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'grid' || saved === 'list') return saved;
  } catch {
    // The preference is optional in storage-restricted hosts.
  }
  return fallback;
}

export function useListGridMode(storageKey: string, fallback: ListGridMode) {
  const [mode, setMode] = useState(() => readMode(storageKey, fallback));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const applyMode = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setMode(readMode(storageKey, fallback));
    };
    window.addEventListener('storage', applyMode);
    return () => window.removeEventListener('storage', applyMode);
  }, [storageKey, fallback]);
  const changeView = useCallback((next: ListGridMode) => {
    setMode(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Optional display preference. */ }
  }, [storageKey]);
  return { mode, changeView };
}
