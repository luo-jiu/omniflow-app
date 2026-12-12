import { useSyncExternalStore } from 'react';

/** A device-local setting shared by mounted views and same-origin app windows. */
export function createLocalChoicePreference<T extends string>(
  key: string,
  defaultValue: T,
  choices: readonly T[],
) {
  const listeners = new Set<() => void>();
  let unsavedValue: T | undefined;

  function getSnapshot(): T {
    if (unsavedValue !== undefined) return unsavedValue;
    try {
      const stored = localStorage.getItem(key);
      return choices.find(choice => choice === stored) ?? defaultValue;
    } catch {
      return defaultValue;
    }
  }

  function notify() {
    listeners.forEach(listener => listener());
  }

  function onStorage(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    unsavedValue = undefined;
    notify();
  }

  function subscribe(listener: () => void) {
    if (listeners.size === 0) globalThis.window?.addEventListener?.('storage', onStorage);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) globalThis.window?.removeEventListener?.('storage', onStorage);
    };
  }

  function setValue(value: T) {
    try {
      localStorage.setItem(key, value);
      unsavedValue = undefined;
    } catch {
      unsavedValue = value;
    }
    notify();
  }

  function useValue(): T {
    return useSyncExternalStore(subscribe, getSnapshot, () => defaultValue);
  }

  return { useValue, setValue, getSnapshot, subscribe };
}
